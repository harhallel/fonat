'use strict';
// Glyph inventory for one face: unicode cmap + GSUB alternates and ligatures.
// fontkit is used only here; the renderer draws the returned SVG paths.

const fontkit = require('fontkit');

const WANTED = ['liga', 'dlig', 'calt', 'salt', 'swsh', 'cswh'];
for (let i = 1; i <= 20; i++) WANTED.push('ss' + (i < 10 ? '0' + i : i));
/* some foundries file their alternates under private tags (Alef uses zz01..zz09).
   anything that is not one of these is taken as a candidate instead of being dropped. */
const SKIP_TAGS = new Set(['aalt', 'ccmp', 'locl', 'mark', 'mkmk', 'kern', 'init', 'medi', 'fina',
  'isol', 'rlig', 'curs', 'dist', 'abvm', 'blwm', 'mset', 'frac', 'numr', 'dnom', 'sups', 'subs',
  'sinf', 'smcp', 'c2sc', 'case', 'pnum', 'tnum', 'lnum', 'onum', 'ordn', 'hlig', 'zero', 'ss00']);
const isWanted = (tag) => WANTED.indexOf(tag) !== -1 || (!SKIP_TAGS.has(tag) && /^[a-z0-9]{4}$/.test(tag));

function openFace(file, ps) {
  const opened = fontkit.openSync(file);
  if (opened && opened.fonts && opened.fonts.length) {
    const byPs = ps ? opened.fonts.find((f) => f.postscriptName === ps) : null;
    return byPs || opened.fonts[0];
  }
  return opened;
}

function pathOf(font, gid) {
  try {
    const g = font.getGlyph(gid);
    const d = g.path && g.path.toSVG ? g.path.toSVG() : '';
    if (!d) return null;
    const bb = g.bbox || { minX: 0, minY: 0, maxX: 1, maxY: 1 };
    return { d, bb: [Math.round(bb.minX), Math.round(bb.minY), Math.round(bb.maxX), Math.round(bb.maxY)] };
  } catch (e) {
    return null;
  }
}

function listOf(x) {
  if (!x) return [];
  if (Array.isArray(x)) return x;
  if (typeof x.toArray === 'function') return x.toArray();
  if (typeof x.get === 'function') {
    const out = [];
    for (let i = 0; i < (x.length || 0); i++) out.push(x.get(i));
    return out;
  }
  if (typeof x.length === 'number') {
    const out = [];
    for (let i = 0; i < x.length; i++) out.push(x[i]);
    return out;
  }
  return [];
}

function collect(file, ps) {
  const font = openFace(file, ps);
  if (!font) return { error: 'open' };

  // ---- unicode coverage ----
  const cmap = [];
  let charset = [];
  try { charset = font.characterSet || []; } catch (e) { charset = []; }
  const gidToCp = new Map();
  for (const cp of charset) {
    let gid = -1;
    try { gid = font.glyphForCodePoint(cp).id; } catch (e) { continue; }
    if (gid < 0) continue;
    cmap.push([cp, gid]);
    if (!gidToCp.has(gid)) gidToCp.set(gid, cp);
  }

  // ---- GSUB ----
  const alt = [];
  const seen = new Set();
  const gsub = font.GSUB;
  const present = [];
  if (gsub && gsub.featureList && gsub.lookupList) {
    const byTag = new Map();
    for (const ft of gsub.featureList) {
      if (!isWanted(ft.tag)) continue;
      const idxs = (ft.feature && ft.feature.lookupListIndexes) || [];
      if (!idxs.length) continue;
      if (!byTag.has(ft.tag)) { byTag.set(ft.tag, new Set()); present.push(ft.tag); }
      idxs.forEach((i) => byTag.get(ft.tag).add(i));
    }
    const push = (tag, gid, from) => {
      const k = tag + ':' + gid + ':' + from.join(',');
      if (seen.has(k)) return;
      seen.add(k);
      alt.push({ tag, gid, from });
    };
    const scan = (tag, idxs) => {
      for (const li of idxs) {
        let lk;
        try { lk = gsub.lookupList.get(li); } catch (e) { continue; }
        if (!lk) continue;
        const subs = listOf(lk.subTables);
        for (let st of subs) {
          if (!st) continue;
          let type = lk.lookupType;
          /* type 7 wraps another lookup: many fonts compiled with AFDKO use it for
             everything, so unwrap it instead of showing an empty alternates list */
          if (type === 7 && st.extension) { type = st.extensionLookupType; st = st.extension; }
          if (type === 1 && st.coverage && st.substitute) {
            const cov = listOf(st.coverage.glyphs);
            const sub = listOf(st.substitute);
            for (let k = 0; k < cov.length; k++) {
              if (sub[k] !== undefined && sub[k] !== cov[k]) push(tag, sub[k], [cov[k]]);
            }
          } else if (type === 2 && st.coverage && st.sequence) {
            const cov = listOf(st.coverage.glyphs);
            const seq = listOf(st.sequence);
            for (let k = 0; k < cov.length; k++) {
              for (const g of listOf(seq[k])) push(tag, g, [cov[k]]);
            }
          } else if (type === 3 && st.coverage && st.alternateSet) {
            const cov = listOf(st.coverage.glyphs);
            const sets = listOf(st.alternateSet);
            for (let k = 0; k < cov.length; k++) {
              for (const g of listOf(sets[k])) push(tag, g, [cov[k]]);
            }
          } else if (type === 4 && st.coverage && st.ligatureSets) {
            const cov = listOf(st.coverage.glyphs);
            const sets = listOf(st.ligatureSets);
            for (let k = 0; k < cov.length; k++) {
              for (const lig of listOf(sets[k])) {
                if (!lig || lig.glyph === undefined) continue;
                push(tag, lig.glyph, [cov[k]].concat(listOf(lig.components)));
              }
            }
          }
        }
      }
    };
    for (const [tag, idxs] of byTag) scan(tag, idxs);
    /* aalt is the catch-all feature, so it is skipped while other features carry the
       alternates. a few fonts file every alternate inside it and nowhere else. */
    if (!alt.length) {
      const idxs = new Set();
      for (const ft of gsub.featureList) {
        if (ft.tag === 'aalt') ((ft.feature && ft.feature.lookupListIndexes) || []).forEach((i) => idxs.add(i));
      }
      if (idxs.size) { present.push('aalt'); scan('aalt', idxs); }
    }
  }

  /* the same alternate often sits in several features at once (a font can offer its
     swash forms through ss01 and through jalt). one cell per alternate glyph and
     source character, tagged with every feature that carries it. */
  const rank = (t) => /^ss\d\d$/.test(t) ? 10 + Number(t.slice(2))
    : t === 'swsh' ? 40 : t === 'salt' ? 45 : t === 'cswh' ? 46
    : /^cv\d\d$/.test(t) ? 50 : t === 'dlig' ? 60 : t === 'liga' ? 62 : t === 'calt' ? 64 : 80;
  const merged = new Map();
  for (const a of alt.slice().sort((x, y) => rank(x.tag) - rank(y.tag))) {
    const k = a.gid + '|' + a.from.join(',');
    const had = merged.get(k);
    if (had) { if (had.tags.indexOf(a.tag) === -1) had.tags.push(a.tag); }
    else { a.tags = [a.tag]; merged.set(k, a); }
  }
  const alts = Array.from(merged.values());

  // ---- outlines ----
  const paths = {};
  const need = new Set();
  for (const [, gid] of cmap) need.add(gid);
  for (const a of alts) need.add(a.gid);
  for (const gid of need) {
    const p = pathOf(font, gid);
    if (p) paths[gid] = p;
  }

  // shared frame: every glyph is drawn at the same scale on the same baseline
  const upm = font.unitsPerEm || 1000;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const gid of Object.keys(paths)) {
    const bb = paths[gid].bb;
    if (!bb) continue;
    if (bb[0] < minX) minX = bb[0];
    if (bb[2] > maxX) maxX = bb[2];
    if (bb[1] < minY) minY = bb[1];
    if (bb[3] > maxY) maxY = bb[3];
  }
  if (!isFinite(minX)) { minX = 0; maxX = upm; minY = -upm * 0.25; maxY = upm * 0.8; }
  const top = Math.min(Math.max(font.ascent || upm * 0.8, maxY), upm * 2);
  const bottom = Math.max(Math.min(font.descent || -upm * 0.25, minY), -upm * 1.2);
  const left = Math.max(Math.min(0, minX), -upm * 0.6);
  const right = Math.min(Math.max(upm, maxX), upm * 2.6);
  const frame = { x: left, y: -top, w: Math.max(1, right - left), h: Math.max(1, top - bottom), upm, ascent: top, descent: bottom };

  // label alternates with their source characters when they have one,
  // and with their own codepoint when the font encodes the alternate (PUA and friends)
  for (const a of alts) {
    a.cps = (a.from || []).map((g) => gidToCp.get(g) || 0).filter(Boolean);
    a.cp = gidToCp.get(a.gid) || 0;
  }

  return {
    postscriptName: font.postscriptName || ps || '',
    numGlyphs: font.numGlyphs || 0,
    cmap,
    paths,
    alt: alts,
    features: present,
    frame
  };
}

/* does this face really draw the mark, or does it answer with the missing-glyph box?
   the character map alone cannot tell; the outline can. */
function markCheck(file, ps) {
  const font = openFace(file, ps);
  const tofu = (() => { try { const g = font.getGlyph(0); return g && g.path ? g.path.toSVG() : ''; } catch (e) { return ''; } })();
  const one = (cp) => {
    try {
      const g = font.glyphForCodePoint(cp);
      if (!g || !g.id) return false;
      const d = g.path && g.path.toSVG ? g.path.toSVG() : '';
      if (!d) return false;
      if (tofu && d === tofu) return false;
      const bb = g.bbox || {};
      const w = Math.abs((bb.maxX || 0) - (bb.minX || 0));
      const h = Math.abs((bb.maxY || 0) - (bb.minY || 0));
      return w > 0 && h > 0;
    } catch (e) { return false; }
  };
  return { niqqud: one(0x05B3), taamim: one(0x0591) };
}

module.exports = { collect, markCheck };
