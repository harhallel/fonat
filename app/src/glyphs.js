'use strict';
// Glyph inventory for one face: unicode cmap + GSUB alternates and ligatures.
// fontkit is used only here; the renderer draws the returned SVG paths.

const fontkit = require('fontkit');

const WANTED = ['liga', 'dlig', 'calt', 'salt'];
for (let i = 1; i <= 20; i++) WANTED.push('ss' + (i < 10 ? '0' + i : i));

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
      if (WANTED.indexOf(ft.tag) === -1) continue;
      const idxs = (ft.feature && ft.feature.lookupListIndexes) || [];
      if (!idxs.length) continue;
      if (!byTag.has(ft.tag)) { byTag.set(ft.tag, new Set()); present.push(ft.tag); }
      idxs.forEach((i) => byTag.get(ft.tag).add(i));
    }
    const push = (tag, gid, from) => {
      const k = tag + ':' + gid;
      if (seen.has(k)) return;
      seen.add(k);
      alt.push({ tag, gid, from });
    };
    for (const [tag, idxs] of byTag) {
      for (const li of idxs) {
        let lk;
        try { lk = gsub.lookupList.get(li); } catch (e) { continue; }
        if (!lk) continue;
        const subs = listOf(lk.subTables);
        for (const st of subs) {
          if (!st) continue;
          const type = lk.lookupType;
          if (type === 1 && st.coverage && st.substitute) {
            const cov = listOf(st.coverage.glyphs);
            const sub = listOf(st.substitute);
            for (let k = 0; k < cov.length; k++) {
              if (sub[k] !== undefined && sub[k] !== cov[k]) push(tag, sub[k], [cov[k]]);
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
    }
  }

  // ---- outlines ----
  const paths = {};
  const need = new Set();
  for (const [, gid] of cmap) need.add(gid);
  for (const a of alt) need.add(a.gid);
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

  // label alternates with their source characters when they have one
  for (const a of alt) {
    a.cps = (a.from || []).map((g) => gidToCp.get(g) || 0).filter(Boolean);
  }

  return {
    postscriptName: font.postscriptName || ps || '',
    numGlyphs: font.numGlyphs || 0,
    cmap,
    paths,
    alt,
    features: present,
    frame
  };
}

module.exports = { collect };
