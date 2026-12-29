'use strict';
const { app, BrowserWindow, protocol, net, ipcMain, Menu, nativeTheme, screen, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { execFileSync, spawn } = require('child_process');
const crypto = require('crypto');
const { scan } = require('./scanner');
const { extractFace } = require('./fontfile');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }
]);

// --- app identity + one-time migration from the old data folder ---
app.setName('Fonat');
(() => {
  try {
    const base = app.getPath('appData');
    const legacy = path.join(base, 'Gopniya');
    const current = path.join(base, 'Fonat');
    const oldState = path.join(legacy, 'state.json');
    const newState = path.join(current, 'state.json');
    if (fs.existsSync(oldState) && !fs.existsSync(newState)) {
      fs.mkdirSync(current, { recursive: true });
      fs.copyFileSync(oldState, newState);
    }
    app.setPath('userData', current);
  } catch (e) { /* keep default */ }
})();

const isWin = process.platform === 'win32';
const isMac = process.platform === 'darwin';
let win = null;
let allowed = new Set();
let saveTimer = null;

const UPDATE_URL = 'https://harhallel.github.io/fonat/version.json';

function cmpVer(a, b) {
  const pa = String(a || '0').split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b || '0').split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0) ? 1 : -1;
  }
  return 0;
}

function checkUpdate() {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    try {
      const req = net.request({ method: 'GET', url: UPDATE_URL, cache: 'no-store' });
      const timer = setTimeout(() => { try { req.abort(); } catch (e) {} finish(null); }, 6000);
      req.on('response', (res) => {
        if (res.statusCode !== 200) { clearTimeout(timer); finish(null); return; }
        let body = '';
        res.on('data', (chunk) => { body += chunk.toString('utf8'); if (body.length > 20000) { try { req.abort(); } catch (e) {} } });
        res.on('end', () => {
          clearTimeout(timer);
          try {
            const j = JSON.parse(body);
            const current = app.getVersion();
            if (!j || !j.version) return finish(null);
            finish({ current, latest: j.version, newer: cmpVer(j.version, current) > 0, url: j.url || '', page: j.page || '', notes: j.notes || '', size: j.size || 0, platform: process.platform });
          } catch (e) { finish(null); }
        });
      });
      req.on('error', () => { clearTimeout(timer); finish(null); });
      req.end();
    } catch (e) { finish(null); }
  });
}


// ---------- self update: background download, install on quit or on request ----------
const UPD_DIR = () => path.join(app.getPath('userData'), 'updates');
let updBusy = false;
let updReady = null;
let updOnQuit = false;

function sendUpd(payload) {
  try { if (win && !win.isDestroyed()) win.webContents.send('update:state', payload); } catch (e) {}
}

function downloadUpdate(meta) {
  return new Promise((resolve) => {
    /* the installer in the feed is a Windows one; other platforms update by download */
    if (!isWin) { resolve({ ok: false, error: 'platform' }); return; }
    if (!meta || !meta.url || !meta.version) { resolve({ ok: false, error: 'bad' }); return; }
    if (updReady && updReady.version === meta.version && fs.existsSync(updReady.file)) {
      resolve({ ok: true, version: meta.version }); return;
    }
    if (updBusy) { resolve({ ok: false, error: 'busy' }); return; }
    const dir = UPD_DIR();
    try { fs.mkdirSync(dir, { recursive: true }); } catch (e) {}
    const file = path.join(dir, 'Fonat-Setup-' + meta.version + '.exe');
    const part = file + '.part';
    try { fs.unlinkSync(part); } catch (e) {}
    const hash = crypto.createHash('sha256');
    let got = 0;
    let total = Number(meta.size) || 0;
    let done = false;
    updBusy = true;
    const out = fs.createWriteStream(part);
    const finish = (v) => { if (done) return; done = true; updBusy = false; resolve(v); };
    const fail = (why) => {
      try { out.destroy(); } catch (e) {}
      try { fs.unlinkSync(part); } catch (e) {}
      sendUpd({ phase: 'error', version: meta.version, error: why });
      finish({ ok: false, error: why });
    };
    const req = net.request({ method: 'GET', url: meta.url, cache: 'no-store' });
    const guard = setTimeout(() => { try { req.abort(); } catch (e) {} fail('timeout'); }, 1200000);
    sendUpd({ phase: 'downloading', version: meta.version, got: 0, total });
    req.on('response', (res) => {
      if (res.statusCode !== 200) { clearTimeout(guard); fail('status'); return; }
      const len = Number(res.headers['content-length']) || 0;
      if (len) total = len;
      res.on('data', (chunk) => {
        got += chunk.length;
        hash.update(chunk);
        out.write(chunk);
        sendUpd({ phase: 'downloading', version: meta.version, got, total });
      });
      res.on('end', () => {
        clearTimeout(guard);
        out.end(() => {
          const sha = hash.digest('hex');
          if (meta.sha256 && String(meta.sha256).toLowerCase() !== sha) { fail('sha'); return; }
          try { fs.renameSync(part, file); } catch (e) { fail('io'); return; }
          updReady = { version: meta.version, file };
          sendUpd({ phase: 'ready', version: meta.version });
          finish({ ok: true, version: meta.version });
        });
      });
      res.on('error', () => { clearTimeout(guard); fail('net'); });
    });
    req.on('error', () => { clearTimeout(guard); fail('net'); });
    req.end();
  });
}

function launchInstaller() {
  if (!updReady || !fs.existsSync(updReady.file)) return false;
  try { spawn(updReady.file, ['/S'], { detached: true, stdio: 'ignore' }).unref(); } catch (e) { return false; }
  return true;
}

const statePath = () => path.join(app.getPath('userData'), 'state.json');

function readState() {
  try { return JSON.parse(fs.readFileSync(statePath(), 'utf8')) || {}; } catch (e) { return {}; }
}
function queueWriteState(obj) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.mkdirSync(path.dirname(statePath()), { recursive: true });
      fs.writeFileSync(statePath(), JSON.stringify(obj, null, 1));
    } catch (e) {}
  }, 250);
}

function adobeDirs() {
  const out = [];
  if (isMac) {
    /* Adobe Fonts live inside CoreSync's cache, same idea as on Windows */
    const home = app.getPath('home');
    out.push(path.join(home, 'Library', 'Application Support', 'Adobe', 'CoreSync', 'plugins', 'livetype'));
    out.push('/Library/Application Support/Adobe/CoreSync/plugins/livetype');
    return out;
  }
  const roots = [process.env.APPDATA, process.env.LOCALAPPDATA].filter(Boolean);
  for (const r of roots) out.push(path.join(r, 'Adobe', 'CoreSync', 'plugins', 'livetype'));
  return out;
}

function fontDirs() {
  const dirs = [];
  if (isMac) {
    /* the three places macOS keeps fonts, plus the system supplemental set */
    dirs.push('/System/Library/Fonts', '/System/Library/Fonts/Supplemental');
    dirs.push('/Library/Fonts');
    dirs.push(path.join(app.getPath('home'), 'Library', 'Fonts'));
    for (const d of adobeDirs()) dirs.push(d);
    return dirs.filter((d) => { try { return fs.statSync(d).isDirectory(); } catch (e) { return false; } });
  }
  if (isWin) {
    dirs.push(path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts'));
    if (process.env.LOCALAPPDATA) dirs.push(path.join(process.env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts'));
    for (const d of adobeDirs()) dirs.push(d);
  } else {
    dirs.push('/usr/share/fonts', '/usr/local/share/fonts', '/usr/share/X11/fonts');
    const home = app.getPath('home');
    dirs.push(path.join(home, '.fonts'), path.join(home, '.local', 'share', 'fonts'));
  }
  return dirs.filter((d) => { try { return fs.statSync(d).isDirectory(); } catch (e) { return false; } });
}

function registryFontFiles() {
  if (!isWin) return [];
  const out = [];
  const sysFonts = path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts');
  const keys = [
    'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts',
    'HKCU\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts'
  ];
  for (const key of keys) {
    let text = '';
    try {
      text = execFileSync('reg', ['query', key], { encoding: 'utf8', windowsHide: true, timeout: 6000 });
    } catch (e) { continue; }
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s{2,}(.+?)\s{2,}REG_(?:SZ|EXPAND_SZ)\s{2,}(.+)$/);
      if (!m) continue;
      let v = m[2].trim().replace(/^"|"$/g, '');
      if (!v) continue;
      if (!/[\\/]/.test(v)) v = path.join(sysFonts, v);
      out.push(v);
    }
  }
  return out;
}

function fontURL(file, idx) {
  return 'app://gopniya/font/?p=' + encodeURIComponent(Buffer.from(file, 'utf8').toString('base64')) + '&i=' + idx;
}

async function runScan() {
  const dirs = fontDirs();
  const extraFiles = registryFontFiles();
  const result = await scan({ dirs, extraFiles, sniffDirs: adobeDirs() });
  const adobeRoots = adobeDirs().map((d) => d.toLowerCase());
  for (const fam of result.families) {
    for (const f of fam.faces) {
      const low = String(f.file || '').toLowerCase();
      if (adobeRoots.some((r) => low.startsWith(r))) f.source = 'adobe';
    }
    fam.source = fam.faces.some((f) => f.source === 'adobe') ? 'adobe' : '';
  }
  allowed = new Set();
  for (const fam of result.families) {
    for (const f of fam.faces) {
      f.u = fontURL(f.file, f.faceIndex);
      allowed.add(f.file);
    }
  }
  result.dirs = dirs;
  result.extra = extraFiles.length;
  return result;
}

function createWindow() {
  const saved = readState();
  const area = screen.getPrimaryDisplay().workAreaSize;
  const bounds = saved.bounds || {};
  const opts = {
    width: Math.min(bounds.width || 1360, area.width),
    height: Math.min(bounds.height || 880, area.height),
    x: bounds.x, y: bounds.y,
    minWidth: 920, minHeight: 600,
    backgroundColor: '#08080a',
    show: false,
    title: 'פונאט',
    icon: path.join(__dirname, 'renderer', 'assets', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false
    }
  };
  if (isWin) {
    opts.titleBarStyle = 'hidden';
    opts.titleBarOverlay = { color: '#08080a', symbolColor: '#b8b4ac', height: 62 };
  }
  win = new BrowserWindow(opts);
  if (saved.maximized) win.maximize();
  win.loadURL('app://gopniya/index.html');
  win.once('ready-to-show', () => win.show());
  if (process.env.GOPNIYA_SHOT) {
    win.webContents.once('did-finish-load', () => {
      const delay = Number(process.env.GOPNIYA_SHOT_DELAY || 2500);
      setTimeout(async () => {
        try {
          if (process.env.GOPNIYA_EVAL) await win.webContents.executeJavaScript(process.env.GOPNIYA_EVAL);
        } catch (e) { console.error('EVAL ERROR', e && e.message); }
        setTimeout(async () => {
          try {
            const img = await win.webContents.capturePage();
            fs.writeFileSync(process.env.GOPNIYA_SHOT, img.toPNG());
            console.log('SHOT OK', process.env.GOPNIYA_SHOT);
          } catch (e) { console.error('SHOT ERROR', e && e.message); }
          if (process.env.GOPNIYA_SHOT_EXIT) app.quit();
        }, Number(process.env.GOPNIYA_EVAL ? 900 : 0));
      }, delay);
    });
  }
  win.on('close', () => {
    try {
      const b = win.getNormalBounds();
      queueWriteState(Object.assign(readState(), { bounds: b, maximized: win.isMaximized() }));
    } catch (e) {}
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('preload-error', (e, p, err) => console.error('PRELOAD ERROR', p, err && err.message));
  win.webContents.on('console-message', (e, level, message, line, source) => {
    if (process.env.GOPNIYA_SHOT) console.log('CONSOLE[' + level + ']', message, '(' + source + ':' + line + ')');
  });
  if (!isWin) Menu.setApplicationMenu(null);
}

app.whenReady().then(() => {
  nativeTheme.themeSource = 'dark';
  Menu.setApplicationMenu(null);

  protocol.handle('app', async (request) => {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/font/')) {
      const b64 = url.searchParams.get('p') || '';
      let file = '';
      try { file = Buffer.from(b64, 'base64').toString('utf8'); } catch (e) { return new Response('bad', { status: 400 }); }
      if (!allowed.has(file)) return new Response('forbidden', { status: 403 });
      const idx = Number(url.searchParams.get('i') || 0) || 0;
      try {
        if (idx > 0) {
          const buf = fs.readFileSync(file);
          const face = extractFace(buf, idx);
          return new Response(new Uint8Array(face), { headers: { 'content-type': 'font/otf' } });
        }
        const res = await net.fetch(pathToFileURL(file).toString());
        const body = Buffer.from(await res.arrayBuffer());
        return new Response(new Uint8Array(body), {
          headers: { 'content-type': /\.otf$/i.test(file) ? 'font/otf' : 'font/ttf' }
        });
      } catch (e) {
        return new Response('error', { status: 500 });
      }
    }
    let rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
    const root = path.join(__dirname, 'renderer');
    const full = path.join(root, rel);
    if (!full.startsWith(root)) return new Response('forbidden', { status: 403 });
    const types = {
      '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
      '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ico': 'image/x-icon'
    };
    try {
      const body = fs.readFileSync(full);
      return new Response(new Uint8Array(body), { headers: { 'content-type': types[path.extname(full).toLowerCase()] || 'application/octet-stream' } });
    } catch (e) {
      return new Response('not found', { status: 404 });
    }
  });

  ipcMain.handle('fonts:scan', async () => runScan());
  ipcMain.handle('state:get', () => readState());
  ipcMain.on('state:set', (e, obj) => { if (obj && typeof obj === 'object') queueWriteState(obj); });
  ipcMain.handle('app:info', () => ({ version: app.getVersion(), platform: process.platform }));
  ipcMain.handle('app:checkUpdate', () => checkUpdate());
  ipcMain.handle('app:downloadUpdate', (e, meta) => downloadUpdate(meta));
  ipcMain.handle('app:installUpdate', () => { const ok = launchInstaller(); if (ok) setTimeout(() => app.exit(0), 500); return ok; });
  ipcMain.handle('app:installOnQuit', (e, on) => { updOnQuit = !!on; return updOnQuit; });
  ipcMain.handle('app:updateReady', () => (updReady ? { version: updReady.version } : null));
  ipcMain.handle('app:openUrl', (e, url) => {
    try {
      const u = new URL(String(url || ''));
      const ok = u.protocol === 'https:' && (u.hostname === 'github.com' || u.hostname === 'harhallel.github.io');
      if (ok) shell.openExternal(u.toString());
      return ok;
    } catch (err) { return false; }
  });
  ipcMain.handle('font:glyphs', async (e, file, ps) => {
    if (!allowed.has(file)) return { error: 'denied' };
    try {
      const { collect } = require('./glyphs');
      return collect(file, ps);
    } catch (err) {
      return { error: String(err && err.message ? err.message : err) };
    }
  });

  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('before-quit', () => { if (updOnQuit && updReady) launchInstaller(); });
app.on('window-all-closed', () => app.quit());
