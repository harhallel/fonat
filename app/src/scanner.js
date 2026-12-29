'use strict';
const fs = require('fs');
const path = require('path');
const { FontFile, parseNameTable, u16 } = require('./fontfile');

const FONT_EXT = new Set(['.ttf', '.otf', '.ttc', '.otc', '.ttf.ttc']);

const SCRIPTURAL = /^(david|narkisim|frank\s?ruehl|miriam|hadassah|livorno|vilna|koren|stam|shalom|ezra|drusilla|rod)\b/i;

const CP = { he: [], latin: [], cyr: [], grk: [], ar: [] };
const NIQQUd = [];
for (let c = 0x5b0; c <= 0x5bc; c++) NIQQUd.push(c);
[0x5bf, 0x5c1, 0x5c2, 0x5c7].forEach(c => NIQQUd.push(c));
const TAAMIM = [];
for (let c = 0x591; c <= 0x5af; c++) TAAMIM.push(c);
const DIGITS = [];
for (let c = 0x30; c <= 0x39; c++) DIGITS.push(c);
const SYMBOLS = [0x21,0x22,0x23,0x24,0x25,0x26,0x27,0x28,0x29,0x2a,0x2b,0x2c,0x2d,0x2e,0x2f,
  0x3a,0x3b,0x3c,0x3d,0x3e,0x3f,0x40,0x5b,0x5d,0x5f,0x7b,0x7d,0x7c,0x7e,
  0xa7,0xa9,0xae,0xb0,0xb1,0xd7,0xf7,0x20aa,0x2013,0x2014,0x2018,0x2019,0x201c,0x201d,0x2022,0x2026,0x20ac];
for (let c = 0x5d0; c <= 0x5ea; c++) CP.he.push(c);
for (let c = 0x41; c <= 0x5a; c++) CP.latin.push(c);
for (let c = 0x61; c <= 0x7a; c++) CP.latin.push(c);
for (let c = 0x410; c <= 0x44f; c++) CP.cyr.push(c);
for (let c = 0x391; c <= 0x3c9; c += 2) CP.grk.push(c);
for (let c = 0x621; c <= 0x64a; c++) CP.ar.push(c);

function cmapLookup(dv) {
  if (!dv || dv.length < 4) return null;
  const n = u16(dv, 2);
  let best = null, score = -1;
  for (let i = 0; i < n; i++) {
    const rec = 4 + i * 8;
    if (rec + 8 > dv.length) break;
    const plat = u16(dv, rec), enc = u16(dv, rec + 2);
    const sub = require('./fontfile').u32(dv, rec + 4);
    if (sub + 2 > dv.length) continue;
    const fmt = u16(dv, sub);
    let s = 0;
    if (fmt === 12 && plat === 3) s = 60;
    else if (fmt === 4 && plat === 3 && enc === 1) s = 55;
    else if (fmt === 12 && plat === 0) s = 40;
    else if (fmt === 4 && plat === 0) s = 35;
    else if (fmt === 6) s = 10;
    else if (fmt === 0) s = 5;
    if (s > score) { score = s; best = { sub, fmt }; }
  }
  if (!best) return null;
  const { sub, fmt } = best;
  const u32 = require('./fontfile').u32;
  try {
    if (fmt === 4) {
      const segX2 = u16(dv, sub + 6), seg = segX2 / 2;
      const endBase = sub + 14, startBase = sub + 16 + segX2;
      if (startBase + segX2 > dv.length) return null;
      return (cp) => {
        let lo = 0, hi = seg - 1;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          const e = u16(dv, endBase + mid * 2);
          if (cp > e) { lo = mid + 1; continue; }
          const st = u16(dv, startBase + mid * 2);
          if (cp < st) hi = mid - 1; else return true;
        }
        return false;
      };
    }
    if (fmt === 12) {
      const nGroups = u32(dv, sub + 12);
      if (sub + 16 + nGroups * 12 > dv.length) return null;
      return (cp) => {
        let lo = 0, hi = nGroups - 1;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1, g = sub + 16 + mid * 12;
          const st = u32(dv, g), en = u32(dv, g + 4);
          if (cp < st) hi = mid - 1; else if (cp > en) lo = mid + 1; else return true;
        }
        return false;
      };
    }
    if (fmt === 6) {
      const first = u16(dv, sub + 6), count = u16(dv, sub + 8);
      return (cp) => cp >= first && cp < first + count;
    }
  } catch (e) { return null; }
  return null;
}

function countIn(has, list) {
  if (!has) return 0;
  let n = 0;
  for (const cp of list) if (has(cp)) n++;
  return n;
}

const VENDOR = {
  ADBE: 'Adobe', MS: 'Microsoft', MSFT: 'Microsoft', GOOG: 'Google', APPL: 'Apple',
  LINO: 'Linotype', MONO: 'Monotype', 'URW ': 'URW', 'ITC ': 'ITC', BITS: 'Bitstream',
  DAMA: 'Dalton Maag', 'HFJ ': 'Hoefler&Co', 'PTF ': 'ParaType', ALTS: 'Altsys'
};
function cleanFoundry(raw) {
  if (!raw) return '';
  let t = String(raw).replace(/\s+/g, ' ').trim();
  t = t.replace(/\b(Inc\.?|LLC|Ltd\.?|Limited|Corporation|Corp\.?|GmbH|S\.?A\.?|B\.?V\.?|Co\.?|AG)\b/gi, '')
       .replace(/\s+/g, ' ').replace(/[\s,.\-–]+$/, '').trim();
  t = t.replace(/\s*(Systems Incorporated|Type Foundry|Typefaces|Fonts)$/i, '').trim();
  const map = { 'Adobe Systems': 'Adobe', 'Microsoft': 'Microsoft', 'Monotype Imaging': 'Monotype', 'International Typeface': 'ITC' };
  return map[t] || t;
}

function classify(name, meta) {
  const n = String(name).toLowerCase();
  if (SCRIPTURAL.test(n)) return 'scriptural';
  const p = meta.panose;
  if (p) {
    const kind = p[0], serif = p[1], prop = p[3];
    if (prop === 9) return 'mono';
    if (kind === 3) return 'hand';
    if (kind === 4 || kind === 5) return 'decorative';
    if (kind === 2) {
      if (serif >= 11 && serif <= 14) return 'sans';
      if (serif >= 2 && serif <= 10) return 'serif';
    }
  }
  if (meta.fixed) return 'mono';
  const sc = meta.sfClass;
  if (sc) {
    if (sc === 8) return 'sans';
    if (sc >= 1 && sc <= 7) return 'serif';
    if (sc === 9) return 'hand';
    if (sc === 10 || sc === 12) return 'decorative';
  }
  if (/mono|courier|consol|code|terminal|fixed|typewriter/.test(n)) return 'mono';
  if (/script|hand|brush|pen\b|marker|callig|comic|cursive|signature|written/.test(n)) return 'hand';
  if (/blackletter|fraktur|gothic|old english|textura|uncial|ornament|stencil|outline|shadow|engraved|pixel|arcade|impact|bebas|anton|poster|decor/.test(n)) return 'decorative';
  if (/serif|times|georgia|garamond|baskerville|caslon|didot|bodoni|palatino|book|roman|antiqua|slab|rockwell|cambria|constantia|minion|charter|spectral|lora|playfair|merriweather/.test(n)) return 'serif';
  if (/sans|grotesk|grotesque|helvetica|arial|inter|roboto|lato|futura|gill|avenir|verdana|tahoma|segoe|calibri|montserrat|poppins|nunito|raleway|heebo|assistant|rubik/.test(n)) return 'sans';
  if (meta.he && !meta.latin) return 'scriptural';
  return 'unknown';
}

function parseFace(ff, faceOffset, faceIndex) {
  const t = ff.tables(faceOffset);
  if (!t['name'] && !t['cmap']) return null;
  const { names, localized } = parseNameTable(ff.tableData(t['name']));
  const family = names[16] || names[1] || '';
  const style = names[17] || names[2] || 'Regular';
  const full = names[4] || (family + ' ' + style).trim();
  const ps = names[6] || '';
  if (!family && !ps) return null;

  const meta = { he: false, latin: false, scripts: [], variable: false, glyphs: 0, panose: null, weight: 400, italic: false };
  const has = cmapLookup(ff.tableData(t['cmap']));
  if (has) {
    meta.he = countIn(has, CP.he) >= 20;
    meta.latin = countIn(has, CP.latin) >= 40;
    meta.niqqud = countIn(has, NIQQUd) >= 12;
    meta.taamim = countIn(has, TAAMIM) >= 10;
    meta.digits = countIn(has, DIGITS) === 10;
    meta.symbols = countIn(has, SYMBOLS) >= 16;
    meta.numsym = meta.digits && meta.symbols;
    if (meta.he) meta.scripts.push('he');
    if (meta.latin) meta.scripts.push('latin');
    if (countIn(has, CP.cyr) >= 40) meta.scripts.push('cyrillic');
    if (countIn(has, CP.grk) >= 30) meta.scripts.push('greek');
    if (countIn(has, CP.ar) >= 20) meta.scripts.push('arabic');
    if (has(0x4e00)) meta.scripts.push('cjk');
  }
  const os2 = ff.tableData(t['OS/2']);
  if (os2 && os2.length >= 64) {
    meta.weight = u16(os2, 4);
    meta.panose = Array.from(os2.subarray(32, 42));
    /* panose family kind 5 is pictographic: a symbol font has no letters to set */
    meta.pict = meta.panose[0] === 5;
    meta.sfClass = os2[30];
    if (u16(os2, 62) & 1) meta.italic = true;
  }
  const post = ff.tableData(t['post']);
  if (post && post.length >= 16) meta.fixed = require('./fontfile').u32(post, 12) !== 0;
  let vendor = '';
  if (os2 && os2.length >= 62) vendor = os2.toString('latin1', 58, 62);
  const foundry = cleanFoundry(names[8]) || (VENDOR[vendor] ? VENDOR[vendor] : '') ||
    (VENDOR[vendor.replace(/\s+$/, '') + ' '] || '');
  const head = ff.tableData(t['head']);
  if (head && head.length >= 46) { if (u16(head, 44) & 2) meta.italic = true; }
  const maxp = ff.tableData(t['maxp']);
  if (maxp && maxp.length >= 6) meta.glyphs = u16(maxp, 4);
  if (t['fvar']) meta.variable = true;
  meta.category = classify(family, meta);

  return {
    ps: ps || (family + '-' + style).replace(/\s+/g, ''),
    family, style, full,
    file: ff.path, faceIndex, size: ff.size,
    weight: meta.weight, italic: meta.italic,
    category: meta.category, he: meta.he, latin: meta.latin,
    niqqud: !!meta.niqqud, taamim: !!meta.taamim, digits: !!meta.digits, symbols: !!meta.symbols, numsym: !!meta.numsym,
    foundry: foundry || '',
    scripts: meta.scripts, variable: meta.variable, glyphs: meta.glyphs,
    localized: localized.slice(0, 6)
  };
}

function looksLikeFont(file) {
  try {
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(4);
    fs.readSync(fd, buf, 0, 4, 0);
    fs.closeSync(fd);
    const tag = buf.toString('latin1');
    if (tag === 'OTTO' || tag === 'true' || tag === 'typ1' || tag === 'ttcf') return true;
    return buf[0] === 0 && buf[1] === 1 && buf[2] === 0 && buf[3] === 0;
  } catch (e) {
    return false;
  }
}

function walk(dir, out, depth, sniff) {
  if (depth > 4) return;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out, depth + 1, sniff);
    else if (e.isFile()) {
      const ext = path.extname(e.name).toLowerCase();
      if (FONT_EXT.has(ext)) out.push(p);
      else if (sniff && !ext && looksLikeFont(p)) out.push(p);
    }
  }
}

function weightOf(style) {
  const s = String(style || '').toLowerCase();
  if (/thin|hairline/.test(s)) return 100;
  if (/extra\s?light|ultra\s?light/.test(s)) return 200;
  if (/semi\s?light|demi\s?light/.test(s)) return 350;
  if (/light/.test(s)) return 300;
  if (/medium/.test(s)) return 500;
  if (/semi\s?bold|demi\s?bold/.test(s)) return 600;
  if (/extra\s?bold|ultra\s?bold/.test(s)) return 800;
  if (/black|heavy/.test(s)) return 900;
  if (/bold/.test(s)) return 700;
  return 400;
}
const isItalic = (style) => /italic|oblique/i.test(style || '');

async function scan(opts) {
  const started = Date.now();
  const files = [];
  const sniffDirs = (opts.sniffDirs || []).map((d) => String(d).toLowerCase());
  for (const d of opts.dirs || []) {
    const dl = String(d).toLowerCase();
    const sniff = sniffDirs.some((sd) => dl === sd || dl.startsWith(sd));
    walk(d, files, 0, sniff);
  }
  for (const f of opts.extraFiles || []) if (fs.existsSync(f)) files.push(f);

  const seen = new Set();
  const unique = files.filter((f) => { const k = f.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });

  const faces = [];
  let errors = 0;
  let idx = 0;
  const worker = async () => {
    while (idx < unique.length) {
      const file = unique[idx++];
      let ff;
      try {
        ff = new FontFile(file);
        for (const off of ff.faceOffsets()) {
          try {
            const face = parseFace(ff, off, off === 0 ? 0 : -1);
            if (face) faces.push(face);
          } catch (e) { errors++; }
        }
      } catch (e) { errors++; }
      finally { if (ff) ff.close(); }
    }
  };
  const workers = [];
  for (let i = 0; i < 8; i++) workers.push(worker());
  await Promise.all(workers);

  const map = new Map();
  for (const f of faces) {
    const key = (f.family || f.ps).trim().toLowerCase();
    if (!key) continue;
    let fam = map.get(key);
    if (!fam) { fam = { key, name: (f.family || f.ps).trim(), faces: [] }; map.set(key, fam); }
    fam.faces.push(f);
  }
  const families = Array.from(map.values());
  for (const fam of families) {
    const byStyle = new Map();
    for (const f of fam.faces) {
      const k = String(f.style || 'Regular').toLowerCase();
      const prev = byStyle.get(k);
      if (!prev || (f.glyphs > prev.glyphs)) byStyle.set(k, f);
    }
    fam.faces = Array.from(byStyle.values());
    fam.faces.sort((a, b) => weightOf(a.style) - weightOf(b.style) || (isItalic(a.style) ? 1 : 0) - (isItalic(b.style) ? 1 : 0) || a.style.localeCompare(b.style));
    const def = fam.faces.find((f) => /^(regular|book|normal|roman|plain|standard)$/i.test(f.style)) || fam.faces.find((f) => !f.italic) || fam.faces[0];
    fam.defaultPs = def.ps;
    fam.he = fam.faces.some((f) => f.he);
    fam.latin = fam.faces.some((f) => f.latin);
    fam.niqqud = fam.faces.some((f) => f.niqqud);
    fam.numsym = fam.faces.some((f) => f.numsym);
    fam.taamim = fam.faces.some((f) => f.taamim);
    fam.digits = fam.faces.some((f) => f.digits);
    fam.symbols = fam.faces.some((f) => f.symbols);
    fam.pict = fam.faces.every((f) => f.pict);
    fam.category = def.category;
    fam.variable = fam.faces.some((f) => f.variable);
    fam.foundry = def.foundry || (fam.faces.find((f) => f.foundry) || {}).foundry || '';
    fam.scripts = Array.from(new Set(fam.faces.flatMap((f) => f.scripts)));
  }
  families.sort((a, b) => a.name.localeCompare(b.name, 'he', { numeric: true, sensitivity: 'base' }));

  return {
    families,
    stats: { files: unique.length, faces: faces.length, families: families.length, errors, ms: Date.now() - started }
  };
}

module.exports = { scan, classify, weightOf, isItalic };

if (require.main === module) {
  const dirs = process.argv.slice(2);
  scan({ dirs }).then((r) => {
    console.log(JSON.stringify(r.stats));
    console.log(JSON.stringify(r.families.slice(0, 3).map((f) => ({ name: f.name, cat: f.category, he: f.he, n: f.faces.length, styles: f.faces.map((x) => x.style) })), null, 1));
    const cats = {};
    for (const f of r.families) cats[f.category] = (cats[f.category] || 0) + 1;
    console.log('categories', JSON.stringify(cats));
    console.log('hebrew families', r.families.filter((f) => f.he).length);
  });
}
