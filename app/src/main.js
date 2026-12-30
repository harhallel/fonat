'use strict';
const { app, BrowserWindow, protocol, net, ipcMain, Menu, nativeTheme, screen, shell, clipboard, ClipboardItem, dialog } = require('electron');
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
/* one copy at a time: a second launch (a double click on the shortcut, or the app started
   again while the update installer is still finishing) focuses the window that is already
   open instead of putting a second copy on screen */
const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });
}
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

/* the window buttons sit inside the header row: same colour, same height, both themes */
const overlayFor = (theme) => (theme === 'light'
  ? { color: '#e7dfcc', symbolColor: '#191510', height: 56 }
  : { color: '#241c33', symbolColor: '#efe9f5', height: 56 });

const isWin = process.platform === 'win32';
const isMac = process.platform === 'darwin';
let win = null;
let allowed = new Set();
let saveTimer = null;

const UPDATE_URL = process.env.FONAT_UPD_URL || 'https://harhallel.github.io/fonat/version.json';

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
            finish({ current, latest: j.version, newer: cmpVer(j.version, current) > 0, url: j.url || '', page: j.page || '', notes: j.notes || '', size: j.size || 0, sha256: j.sha256 || '', platform: process.env.FONAT_UPD_TEST === '1' ? 'win32' : process.platform });
          } catch (e) { finish(null); }
        });
      });
      req.on('error', () => { clearTimeout(timer); finish(null); });
      req.end();
    } catch (e) { finish(null); }
  });
}


// ---------- self update: background download, install on quit or on request ----------
/* one line per step, in the app data folder, so a failure can be read after the fact */
function updLog(line) {
  try {
    const dir = app.getPath('userData');
    fs.appendFileSync(path.join(dir, 'updater.log'), new Date().toISOString() + ' ' + line + '\n');
  } catch (e) {}
}

const UPD_DIR = () => path.join(app.getPath('userData'), 'updates');
let updBusy = false;
let updReady = null;
let updLaunched = false;
let updOnQuit = false;

function sendUpd(payload) {
  try { if (win && !win.isDestroyed()) win.webContents.send('update:state', payload); } catch (e) {}
}

function fetchTo(meta, file, part, hash, onProgress) {
  /* one request, letting the network stack follow the release redirect (a manual
     redirect is cancelled by electron, so following is the only working shape).
     every response is logged with its status, so a refusal is visible afterwards. */
  return new Promise((resolve) => {
    const req = net.request({ method: 'GET', url: meta.url, cache: 'no-store',
      headers: { 'User-Agent': 'Fonat/' + app.getVersion() + ' (+https://harhallel.github.io/fonat/)', 'Accept': '*/*' } });
    let settled = false;
    const stop = (v) => { if (settled) return; settled = true; clearTimeout(guard); resolve(v); };
    const guard = setTimeout(() => { try { req.abort(); } catch (e) {} stop({ ok: false, error: 'timeout' }); }, 1800000);
    req.on('response', (res) => {
      updLog('GET ' + meta.url + ' -> ' + res.statusCode + ' len ' + (res.headers['content-length'] || '-'));
      if (res.statusCode !== 200) { try { res.resume(); } catch (e) {} stop({ ok: false, error: 'status', detail: 'HTTP ' + res.statusCode }); return; }
      const out = fs.createWriteStream(part);
      let got = 0;
      out.on('error', (e) => { try { req.abort(); } catch (er) {} stop({ ok: false, error: 'io', detail: String((e && e.code) || (e && e.message) || 'write') }); });
      res.on('data', (chunk) => {
        got += chunk.length;
        hash.update(chunk);
        try { out.write(chunk); } catch (e) { stop({ ok: false, error: 'io', detail: 'write' }); }
        onProgress(got);
      });
      res.on('end', () => { out.end(() => stop({ ok: true, got })); });
      res.on('error', (e) => stop({ ok: false, error: 'net', detail: String((e && e.message) || 'stream') }));
    });
    req.on('error', (e) => stop({ ok: false, error: 'net', detail: String((e && e.code) || (e && e.message) || 'request') }));
    req.end();
  });
}

function downloadUpdate(meta) {
  return new Promise(async (resolve) => {
    /* the installer in the feed is a Windows one; other platforms update by download */
    /* the check names the version "latest", a caller may say "version": take either */
    const ver = String((meta && (meta.version || meta.latest)) || '');
    /* the first line of the log answers the question that matters: did the call
       arrive with a usable feed at all, and where would the file go */
    updLog('call url=' + ((meta && meta.url) || 'none') + ' version=' + (ver || 'none') + ' dir=' + UPD_DIR());
    if (!isWin && process.env.FONAT_UPD_TEST !== '1') { updLog('skip: not windows'); resolve({ ok: false, error: 'platform' }); return; }
    if (!meta || !meta.url || !ver) { updLog('bad feed: no url or version'); resolve({ ok: false, error: 'bad', detail: 'feed' }); return; }
    if (updReady && updReady.version === ver && fs.existsSync(updReady.file)) {
      resolve({ ok: true, version: ver }); return;
    }
    if (updBusy) { resolve({ ok: false, error: 'busy' }); return; }
    updBusy = true;
    const dir = UPD_DIR();
    const file = path.join(dir, 'Fonat-Setup-' + ver + '.exe');
    const part = file + '.part';
    const send = (p) => { try { sendUpd(p); } catch (e) {} };
    const done = (v) => { updBusy = false; resolve(v); };
    const fail = (why, detail) => {
      try { fs.unlinkSync(part); } catch (e) {}
      updLog('failed ' + why + (detail ? ' (' + detail + ')' : '') + ' for ' + ver);
      send({ phase: 'error', version: ver, error: why, detail: detail || '' });
      done({ ok: false, error: why, detail: detail || '' });
    };
    try { fs.mkdirSync(dir, { recursive: true }); } catch (e) {
      fail('io', 'mkdir ' + String((e && e.code) || '')); return;
    }
    try { fs.unlinkSync(part); } catch (e) {}
    updLog('start ' + ver + ' from ' + meta.url + ' to ' + file);
    send({ phase: 'downloading', version: ver, got: 0, total: Number(meta.size) || 0 });
    const attempt = async (n) => {
      const hash = crypto.createHash('sha256');
      const r = await fetchTo(meta, file, part, hash, (got) => send({ phase: 'downloading', version: ver, got, total: Number(meta.size) || 0 }));
      if (!r.ok) {
        /* one quiet retry when the very first thing we get is a refusal or a broken hop */
        if (n < 2 && (r.error === 'status' || r.error === 'net' || r.error === 'redirect')) {
          updLog('retry ' + (n + 1) + ' after ' + r.error);
          await new Promise((res) => setTimeout(res, 1200));
          return attempt(n + 1);
        }
        fail(r.error, r.detail); return;
      }
      const sha = hash.digest('hex');
      if (meta.sha256 && String(meta.sha256).toLowerCase() !== sha) {
        fail('sha', 'expected ' + String(meta.sha256).slice(0, 12) + ' got ' + sha.slice(0, 12)); return;
      }
      try {
        /* an older attempt can leave the finished name behind; windows will not overwrite it */
        try { if (fs.existsSync(file)) fs.unlinkSync(file); } catch (e) {}
        try { fs.renameSync(part, file); }
        catch (e) { fs.copyFileSync(part, file); try { fs.unlinkSync(part); } catch (er) {} }
      } catch (e) { fail('io', 'move ' + String((e && e.code) || '')); return; }
      updLog('ready ' + ver + ' bytes ' + r.got + ' sha ' + sha.slice(0, 12));
      updReady = { version: ver, file };
      send({ phase: 'ready', version: ver });
      done({ ok: true, version: ver });
    };
    attempt(1);
  });
}

function launchInstaller() {
  /* one installer per run: both "install now" and "install on quit" end up here, and a
     second spawn would install twice and start the app twice */
  if (updLaunched) return true;
  if (!updReady || !fs.existsSync(updReady.file)) return false;
  if (!isWin) { updLog('test: not launching the installer here'); updLaunched = true; updReady = null; return true; }
  try { spawn(updReady.file, ['/S'], { detached: true, stdio: 'ignore' }).unref(); } catch (e) { return false; }
  updLaunched = true;
  updOnQuit = false;
  updReady = null;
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
    opts.titleBarOverlay = overlayFor((readState() || {}).theme);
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

/* one clipboard write for a copy that has to keep its font */
ipcMain.handle('clip:write', async (e, payload) => {
  try {
    const types = {};
    if (payload && typeof payload.text === 'string') types['text/plain'] = payload.text;
    if (payload && typeof payload.html === 'string') types['text/html'] = payload.html;
    if (payload && typeof payload.rtf === 'string') types['text/rtf'] = payload.rtf;
    if (!Object.keys(types).length) return { ok: false, error: 'empty' };
    /* electron 45 moved the clipboard to the web API: one write takes an array of
       ClipboardItems and a plain object is refused, so the old call never landed and
       the rich copy (the one that carries the font and the rtf) silently did nothing */
    await clipboard.write([new ClipboardItem(types)]);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  }
});

app.whenReady().then(() => {
  if (!singleInstance) return;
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
  ipcMain.handle('app:setTheme', (e, theme) => {
    try { if (isWin && win && !win.isDestroyed()) win.setTitleBarOverlay(overlayFor(theme)); } catch (er) {}
    return true;
  });
  ipcMain.handle('app:updateReady', () => (updReady ? { version: updReady.version } : null));
  /* the user's own settings, out to a file they choose and back in again */
  ipcMain.handle('state:export', async (e, payload) => {
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      const res = await dialog.showSaveDialog(win, {
        title: 'ייצוא ההגדרות של פונאט',
        defaultPath: 'fonat-settings-' + stamp + '.json',
        filters: [{ name: 'Fonat settings', extensions: ['json'] }]
      });
      if (!res || res.canceled || !res.filePath) return { ok: false, canceled: true };
      fs.writeFileSync(res.filePath, JSON.stringify(payload, null, 2), 'utf8');
      return { ok: true, path: res.filePath };
    } catch (err) { return { ok: false, error: String((err && err.message) || err) }; }
  });
  ipcMain.handle('state:import', async () => {
    try {
      const res = await dialog.showOpenDialog(win, {
        title: 'ייבוא הגדרות אל פונאט',
        properties: ['openFile'],
        filters: [{ name: 'Fonat settings', extensions: ['json'] }]
      });
      if (!res || res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: false, canceled: true };
      const raw = fs.readFileSync(res.filePaths[0], 'utf8');
      return { ok: true, data: JSON.parse(raw), path: res.filePaths[0] };
    } catch (err) { return { ok: false, error: String((err && err.message) || err) }; }
  });
  ipcMain.handle('app:openUrl', (e, url) => {
    try {
      const u = new URL(String(url || ''));
      const ok = u.protocol === 'https:' && (u.hostname === 'github.com' || u.hostname === 'harhallel.github.io');
      if (ok) shell.openExternal(u.toString());
      return ok;
    } catch (err) { return false; }
  });
  ipcMain.handle('font:marks', async (e, file, ps) => {
    if (!allowed.has(file)) return { error: 'denied' };
    try {
      const { markCheck } = require('./glyphs');
      return markCheck(file, ps);
    } catch (err) {
      return { error: String(err && err.message ? err.message : err) };
    }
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

app.on('before-quit', () => { if (updOnQuit && updReady && !updLaunched) launchInstaller(); });
app.on('window-all-closed', () => app.quit());
