'use strict';

const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));

const CATS = [
  { id: 'serif',      label: 'סריף',        color: '#ffe000', light: '#a88900' },
  { id: 'sans',       label: 'סאנס־סריף',   color: '#8ab4f8', light: '#3d6fb8' },
  { id: 'mono',       label: 'מונו',        color: '#7fd1c1', light: '#1f7f74' },
  { id: 'hand',       label: 'כתב יד',      color: '#f0a6c8', light: '#b8557f' },
  { id: 'scriptural', label: 'מקראי',       color: '#b39ddb', light: '#6b4a9e' },
  { id: 'decorative', label: 'דקורטיבי',    color: '#f5a97f', light: '#c26a33' },
  { id: 'display',    label: 'תצוגה',       color: '#c3dd7e', light: '#7a8f2a' },
  { id: 'body',       label: 'טקסט רץ',     color: '#9ad1ff', light: '#2f6f9e' },
  { id: 'headings',   label: 'כותרות',      color: '#ffb86b', light: '#b06a1f' },
  { id: 'unknown',    label: 'לא מסווג',    color: '#9aa0aa', light: '#6d7480' }
];
const CAT_BY_ID = {};
CATS.forEach(c => { CAT_BY_ID[c.id] = c; });

const SCRIPTS = [
  { id: 'he', label: 'עברית' }, { id: 'latin', label: 'לטינית' },
  { id: 'cyrillic', label: 'קירילית' }, { id: 'greek', label: 'יוונית' },
  { id: 'arabic', label: 'ערבית' }, { id: 'cjk', label: 'סינית ויפנית' }
];
const SCRIPT_LABEL = {};
SCRIPTS.forEach(s => { SCRIPT_LABEL[s.id] = s.label; });

const PANGS = {
  he: 'דג סקרן שט בים מאוכזב ולפתע מצא חברה',
  en: 'The quick brown fox jumps over the lazy dog',
  mix: 'אבגדהוזחטיכךלמםנןסעפףצץקרשת · ABC abc 123'
};
const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5l5 5L20 6.5"/></svg>';

const state = {
  families: [], byKey: new Map(), faceByPs: new Map(),
  query: '', cats: [], langs: [], foundries: [], tags: [], colls: [],
  contains: { niqqud: false, taamim: false, digits: false, symbols: false }, anyMode: false,
  rateSort: false, hideDisliked: false, knownKeys: null, newKeys: [],
  favView: false, viewedView: false,
  dir: 'asc',
  preview: PANGS.he, size: 32,
  favorites: [], customCats: [], ratings: {}, overrides: {}, tagsByFamily: {}, collections: [], viewed: {},
  theme: 'dark',
  compare: [], bulk: false, sel: new Set(),
  loaded: false
};

/* ---------- persistence ---------- */
let saveTimer = null;
function serialize() {
  return {
    preview: state.preview, size: state.size, dir: state.dir, theme: state.theme,
    rateSort: state.rateSort, hideDisliked: state.hideDisliked, knownKeys: state.knownKeys,
    favorites: state.favorites, customCats: state.customCats, ratings: state.ratings, overrides: state.overrides, tags: state.tagsByFamily,
    collections: state.collections, viewed: state.viewed,
  };
}
function applyTheme() {
  document.documentElement.dataset.theme = state.theme === 'light' ? 'light' : 'dark';
  /* the window buttons are part of the header, so they change with the paper */
  try { window.gopniya.setTheme(state.theme); } catch (e) {}
}
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { try { window.gopniya.setState(serialize()); } catch (e) {} }, 350);
}
function applySaved(s) {
  if (!s) return;
  if (typeof s.preview === 'string' && s.preview.trim()) state.preview = s.preview;
  if (typeof s.size === 'number' && s.size >= 18 && s.size <= 64) state.size = s.size;
  if (s.dir === 'desc') state.dir = 'desc';
  if (s.theme === 'light' || s.theme === 'dark') state.theme = s.theme;
  if (s.rateSort === true) state.rateSort = true;
  if (Array.isArray(s.knownKeys)) state.knownKeys = s.knownKeys;
  if (s.hideDisliked === true) state.hideDisliked = true;
  if (Array.isArray(s.favorites)) state.favorites = s.favorites.filter(x => typeof x === 'string');
  if (Array.isArray(s.customCats)) { state.customCats = s.customCats.filter(c => c && c.id && c.label); rebuildCatIndex(); }
  if (s.ratings && typeof s.ratings === 'object') state.ratings = s.ratings;
  else if (Array.isArray(s.favorites)) { for (const k of state.favorites) state.ratings[k] = 1; }
  if (s.overrides && typeof s.overrides === 'object') state.overrides = s.overrides;
  if (s.tags && typeof s.tags === 'object') state.tagsByFamily = s.tags;
  if (Array.isArray(s.collections)) state.collections = s.collections.filter(c => c && c.id && c.name);
  if (s.viewed && typeof s.viewed === 'object') state.viewed = s.viewed;
}

/* ---------- helpers ---------- */
function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const hasHebrew = (s) => /[\u0590-\u05FF\uFB1D-\uFB4F]/.test(s);
function pvText() { return state.preview.trim() ? state.preview : 'אבגד'; }
function pvHTML(text, heSupport) {
  if (heSupport || !hasHebrew(text)) return esc(text);
  return text.split(/([\u0590-\u05FF\uFB1D-\uFB4F]+)/).map((part, i) => {
    if (!part) return '';
    return (i % 2) ? '<span class="fb">' + esc(part) + '</span>' : esc(part);
  }).join('');
}
const isFav = (k) => state.ratings[k] === 1;
const inCompare = (k) => state.compare.indexOf(k) !== -1;
/* a font can sit in more than one category: the manual choice is a list.
   with no manual choice we fall back to the detected category plus one guess. */
function guessCat(f) {
  const c = f.category;
  if (c === 'display' || c === 'decorative') return 'headings';
  if (c === 'serif' || c === 'sans' || c === 'mono' || c === 'scriptural' || c === 'hand') return 'body';
  return null;
}
function autoCats(f) {
  const out = f.category ? [f.category] : ['unknown'];
  const g = guessCat(f);
  if (g && out.indexOf(g) === -1) out.push(g);
  return out;
}
function catsOf(f) {
  const o = state.overrides[f.key];
  if (Array.isArray(o)) return o.length ? o : autoCats(f);
  if (typeof o === 'string' && o) return [o];
  return autoCats(f);
}
const isGuess = (f, id) => !state.overrides[f.key] && f.category !== id && guessCat(f) === id;
const catOf = (f) => catsOf(f)[0] || 'unknown';
const onPaper = () => document.documentElement.getAttribute('data-theme') === 'light';
const catColor = (id) => { const c = CAT_BY_ID[id] || CAT_BY_ID.unknown; return (onPaper() && c.light) ? c.light : c.color; };
const catLabel = (id) => (CAT_BY_ID[id] || CAT_BY_ID.unknown).label;

const tagsOf = (f) => state.tagsByFamily[f.key] || [];
const collsOf = (f) => state.collections.filter(c => c.keys.indexOf(f.key) !== -1);
function markViewed(key) {
  if (!key || !state.byKey.has(key)) return;
  state.viewed[key] = Date.now();
  const keys = Object.keys(state.viewed);
  if (keys.length > 400) {
    keys.sort((a, b) => state.viewed[a] - state.viewed[b]).slice(0, keys.length - 400).forEach(k => delete state.viewed[k]);
  }
  scheduleSave();
}
let toastTimer = null;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}

/* ---------- popovers ---------- */
let popEl = null, popAnchor = null;
function closePop() {
  if (popEl) { popEl.remove(); popEl = null; popAnchor = null; }
}
function openPop(anchor, build) {
  closePop();
  const el = document.createElement('div');
  el.className = 'pop';
  build(el);
  document.body.appendChild(el);
  const r = anchor.getBoundingClientRect();
  const w = el.offsetWidth, h = el.offsetHeight;
  let left = r.left + r.width / 2 - w / 2;
  /* near the right edge the popover keeps its right side on the anchor, so it never
     drifts away from the chip that opened it */
  if (r.left + r.width / 2 > window.innerWidth / 2) left = Math.min(left, r.right - w);
  else left = Math.max(left, r.left);
  left = Math.max(10, Math.min(left, window.innerWidth - w - 10));
  /* a popover opened from the filter bar drops below the whole bar, so it never sits
     on top of the preview-text field or the size control while it stays open */
  const bar = anchor.closest('.panel');
  let top = r.bottom + 6;
  if (bar) top = Math.max(top, bar.getBoundingClientRect().bottom + 6);
  if (top + h > window.innerHeight - 12) top = Math.max(12, r.top - h - 6);
  el.style.left = left + 'px';
  el.style.top = top + 'px';
  popEl = el;
  popAnchor = anchor;
  return el;
}
document.addEventListener('mousedown', (e) => {
  if (popEl && !popEl.contains(e.target) && !(popAnchor && popAnchor.contains(e.target))) closePop();
});
window.addEventListener('resize', closePop);

/* ---------- counts ---------- */
const catCount = (id) => state.families.filter(f => catsOf(f).indexOf(id) !== -1).length;
function foundryList() {
  const m = new Map();
  for (const f of state.families) { const fn = foundryOf(f); if (fn) m.set(fn, (m.get(fn) || 0) + 1); }
  return Array.from(m.entries()).sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]), 'he'));
}
function tagList() {
  const m = new Map();
  for (const k in state.tagsByFamily) (state.tagsByFamily[k] || []).forEach(t => m.set(t, (m.get(t) || 0) + 1));
  return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
}

/* ---------- faces ---------- */
let faceSeq = 0, faceBytes = 0;
const FACE_BUDGET = 170 * 1024 * 1024;
const faceCache = new Map();
const facePromises = new Map();

function dropFace(key) {
  const v = faceCache.get(key);
  if (!v) return;
  faceCache.delete(key);
  faceBytes -= v.bytes || 0;
  try { document.fonts.delete(v.face); } catch (e) {}
  $$('[data-face="' + v.id + '"]').forEach(el => {
    el.style.fontFamily = '';
    el.removeAttribute('data-face');
    el.classList.remove('loaded');
  });
}
function trimFaces() {
  while (faceCache.size > 1 && (faceBytes > FACE_BUDGET || faceCache.size > 200)) dropFace(faceCache.keys().next().value);
}
function getFace(ps) {
  const face = state.faceByPs.get(ps);
  if (!face) return Promise.resolve(null);
  const key = face.u;
  if (faceCache.has(key)) {
    const v = faceCache.get(key);
    faceCache.delete(key); faceCache.set(key, v);
    return Promise.resolve(v.id);
  }
  if (facePromises.has(key)) return facePromises.get(key);
  const id = 'gpf' + (++faceSeq);
  const ff = new FontFace(id, 'url("' + face.u + '")');
  const p = ff.load().then(() => {
    document.fonts.add(ff);
    faceCache.set(key, { id, face: ff, bytes: face.size || 0 });
    faceBytes += face.size || 0;
    trimFaces();
    facePromises.delete(key);
    return id;
  }).catch(() => { facePromises.delete(key); return null; });
  facePromises.set(key, p);
  return p;
}

/* ---------- filtering ---------- */
function matches(f) {
  const q = state.query.trim().toLowerCase();
  if (q) {
    let hit = f.name.toLowerCase().indexOf(q) !== -1;
    if (!hit) {
      for (const face of f.faces) {
        if ((face.ps || '').toLowerCase().indexOf(q) !== -1 ||
            (face.full || '').toLowerCase().indexOf(q) !== -1 ||
            (face.style || '').toLowerCase().indexOf(q) !== -1) { hit = true; break; }
      }
    }
    if (!hit) return false;
  }
  if (state.hideDisliked && state.ratings[f.key] === -1) return false;
  const facets = [];
  if (state.cats.length) { const fc = catsOf(f); facets.push(state.cats.some(c => fc.indexOf(c) !== -1)); }
  if (state.langs.length) facets.push(state.langs.some(l => f.scripts.indexOf(l) !== -1));
  if (state.foundries.length) facets.push(state.foundries.indexOf(foundryOf(f)) !== -1);
  if (state.tags.length) { const t = tagsOf(f); facets.push(state.tags.some(x => x === ADOBE_TAG ? f.source === 'adobe' : t.indexOf(x) !== -1)); }
  if (state.colls.length) { const c = collsOf(f).map(x => x.id); facets.push(state.colls.some(x => c.indexOf(x) !== -1)); }
  for (const c of CONTAINS) if (state.contains[c.id] && !f[c.id]) return false;
  if (state.favView) facets.push(isFav(f.key));
  if (state.viewedView) facets.push(!!state.viewed[f.key]);
  if (!facets.length) return true;
  return state.anyMode ? facets.some(Boolean) : facets.every(Boolean);
}
function currentList() {
  const out = state.families.filter(matches);
  if (state.viewedView) out.sort((a, b) => (state.viewed[b.key] || 0) - (state.viewed[a.key] || 0));
  else if (state.rateSort) {
    const rank = (f) => { const r = state.ratings[f.key] || 0; return r === 1 ? 0 : (r === -1 ? 2 : 1); };
    out.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'he', { numeric: true, sensitivity: 'base' }));
  }
  else {
    const k = state.dir === 'asc' ? 1 : -1;
    out.sort((a, b) => k * a.name.localeCompare(b.name, 'he', { numeric: true, sensitivity: 'base' }));
  }
  return out;
}

/* ---------- rendering ---------- */
const listEl = $('#list'), scroller = $('#scroller');
const rowEls = new Map();
let io = null;

function detectNewFonts() {
  const all = state.families.map(f => f.key);
  if (!Array.isArray(state.knownKeys)) { state.knownKeys = all; scheduleSave(); return; }
  const known = new Set(state.knownKeys);
  state.newKeys = all.filter(k => !known.has(k));
  if (state.newKeys.length) { state.knownKeys = all; scheduleSave(); }
  renderNewCards();
}
function newSample() {
  const t = (pvText() || '').trim();
  return t.length > 14 ? t.slice(0, 14) : t;
}
function renderNewCards() {
  const wrap = $('#newWrap');
  if (!wrap) return;
  if (!state.newKeys.length) { wrap.hidden = true; wrap.innerHTML = ''; return; }
  wrap.hidden = false;
  const cards = state.newKeys.map(k => {
    const f = state.byKey.get(k);
    if (!f) return '';
    return '<article class="ncard" data-key="' + esc(k) + '">' +
      '<div class="ncard-top"><b><bdi>' + esc(f.name) + '</bdi></b>' +
        '<button class="ncard-x" data-nact="skip" title="התעלם">×</button></div>' +
      '<div class="ncard-pv"><span class="pv" data-ps="' + esc(f.active) + '">' + pvHTML(newSample(), f.he) + '</span></div>' +
      (!state.overrides[k] && guessCat(f) ? '<div class="ncard-note">ניחוש: ' + catLabel(guessCat(f)) + ' · אפשר לשנות בלחיצה על הקטגוריה</div>' : '') +
      '<div class="ncard-bot">' + catChipHTML(f) +
        '<button class="btn sm primary" data-nact="ok">אישור</button></div>' +
      '</article>';
  }).join('');
  wrap.innerHTML = '<div class="new-head"><span>גופנים חדשים שהתווספו למחשב</span><b>' + state.newKeys.length + '</b>' +
    '<button class="btn sm" data-nact="all">אישור הכול</button></div><div class="new-cards">' + cards + '</div>';
  if (io) wrap.querySelectorAll('.pv').forEach(el => io.observe(el));
}
function catChipHTML(f) {
  const list = catsOf(f);
  const cat = list[0];
  const manual = !!state.overrides[f.key];
  const extra = list.length > 1 ? '<span class="cn">+' + (list.length - 1) + '</span>' : '';
  const all = list.map(id => catLabel(id) + (isGuess(f, id) ? ' (ניחוש)' : '')).join(', ');
  return '<button class="chip edit' + (manual ? ' manual' : '') + '" data-act="edit" title="' +
    (manual ? 'קטגוריה ידנית' : 'קטגוריה אוטומטית') + ': ' + esc(all) + ' · לחיצה לשינוי קטגוריה, תגיות ואוספים">' +
    '<span class="dot" style="background:' + catColor(cat) + '"></span>' + catLabel(cat) + extra + '</button>';
}
function glyphBadge(face, ch, title) {
  if (!face) return '';
  return '<span class="badge gl" title="' + title + '"><span class="pv gbadge" data-ps="' + esc(face.ps) + '">' + ch + '</span></span>';
}
/* badge columns: every badge has a fixed slot, so identical badges line up across rows.
   A badge that is off keeps its slot but stays invisible. */
function badgeSlot(cls, on, title, inner) {
  return '<span class="badge ' + cls + (on ? ' on' : ' off') + '" title="' + esc(title) + '">' + inner + '</span>';
}
function glyphSlot(face, ch, title, on) {
  if (on && face) {
    return '<span class="badge gl s-gl on" title="' + esc(title) + '"><span class="pv gbadge" data-ps="' + esc(face.ps) + '">' + ch + '</span></span>';
  }
  return '<span class="badge gl s-gl off" title="' + esc(title) + '"><span class="gbadge">' + ch + '</span></span>';
}
function faceOf(f) { return state.faceByPs.get(f.active) || f.faces[0] || null; }
const ADOBE_TAG = '__adobe';
function adobeCount() { return state.families.filter(f => f.source === 'adobe').length; }
function foundryOf(f) { return (state.foundryByFamily && state.foundryByFamily[f.key]) || f.foundry || ''; }
function foundryInitial(name) {
  const m = String(name || '').match(/\p{L}/u);
  return m ? m[0].toUpperCase() : '';
}
function foundryChip(f) {
  const name = foundryOf(f);
  const manual = !!(state.foundryByFamily && state.foundryByFamily[f.key]);
  if (!name) {
    return '<button class="chip fchip unknown" data-act="foundry" title="חברת גופנים: לא ידוע · לחיצה לקביעה" aria-label="חברת גופנים לא ידועה">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V7.5L11 4v16M11 20h9V11l-4.5-2.5M11 20H4M7 9.5h.01M7 13h.01M7 16.5h.01M15 12.5h.01M15 16h.01"/></svg></button>';
  }
  return '<button class="chip fchip' + (manual ? ' manual' : '') + '" data-act="foundry" title="חברת גופנים: ' + esc(name) + ' · לחיצה לשינוי">' + esc(foundryInitial(name)) + '</button>';
}
function metaHTML(f) {
  const out = [];
  /* variable-width labels sit first, so they never move the badge columns */
  if (f.source === 'adobe') out.push('<span class="badge src" title="גופן שסופק דרך Adobe Fonts">Adobe</span>');
  const tg = tagsOf(f);
  tg.slice(0, 2).forEach(t => out.push('<span class="chip tag">' + esc(t) + '</span>'));
  if (tg.length > 2) out.push('<span class="chip tag" title="' + esc(tg.slice(2).join(', ')) + '">+' + (tg.length - 2) + '</span>');
  const cl = collsOf(f);
  cl.slice(0, 1).forEach(c => out.push('<span class="chip coll">' + esc(c.name) + '</span>'));
  if (cl.length > 1) out.push('<span class="chip coll" title="' + esc(cl.slice(1).map(c => c.name).join(', ')) + '">+' + (cl.length - 1) + '</span>');
  /* fixed badge columns, in a fixed order */
  const fc = faceOf(f);
  const extra = f.scripts.filter(s => s !== 'he' && s !== 'latin');
  /* the language group stays together: Hebrew, English, then the extra languages count.
     the glyph badges come after it, as one block of their own. */
  out.push('<span class="bgrp">' +
    badgeSlot('s-he', f.he, 'תומך בעברית', 'עבר') +
    badgeSlot('s-en', f.latin, 'תומך בלטינית', 'en') +
    badgeSlot('s-more', extra.length > 0, extra.map(s => SCRIPT_LABEL[s] || s).join(', '), '+') +
    '<span class="bgrp glgrp">' +
      glyphSlot(fc, '\u05B3', 'ניקוד', f.niqqud) +
      glyphSlot(fc, '\u0591', 'טעמי מקרא', f.taamim) +
      glyphSlot(fc, '&', 'סימנים ופיסוק', f.symbols) +
    '</span>' +
    foundryChip(f) +
  '</span>');
  return out.join('');
}
/* families whose weight list is open: kept outside the row so a re-render does not close it */
const openStyles = new Set();
function stylesHTML(f) {
  if (openStyles.has(f.key)) {
    return f.faces.map(face => '<button class="sty' + (face.ps === f.active ? ' on' : '') + '" data-act="style" data-ps="' + esc(face.ps) + '">' + esc(face.style || 'Regular') + '</button>').join('') +
      '<button class="sty less" data-act="less" title="הסתרת רשימת המשקלים">הסתר</button>';
  }
  const max = 4;
  const list = f.faces.slice(0, max).map(face =>
    '<button class="sty' + (face.ps === f.active ? ' on' : '') + '" data-act="style" data-ps="' + esc(face.ps) + '">' + esc(face.style || 'Regular') + '</button>').join('');
  const more = f.faces.length > max ? '<button class="sty" data-act="more">עוד ' + (f.faces.length - max) + '</button>' : '';
  return list + more;
}
function rowHTML(f) {
  const fav = isFav(f.key), rating = state.ratings[f.key] || 0, cmp = inCompare(f.key), sel = state.sel.has(f.key);
  return '<article class="row' + (sel ? ' sel' : '') + '" data-key="' + esc(f.key) + '">' +
    '<div class="row-top">' +
      (state.bulk ? '<button class="cb" data-act="sel" aria-label="בחירה">' + (sel ? CHECK : '') + '</button>' : '') +
      '<h3 class="fam" data-act="open" title="' + esc(f.faces.map(x => (x.full || f.name) + ' · ' + x.ps).join('\n')) + '"><bdi>' + esc(f.name) + '</bdi></h3>' +
      catChipHTML(f) +
      '<div class="styles' + (openStyles.has(f.key) ? ' expanded' : '') + '">' + stylesHTML(f) + '</div>' +
      '<div class="meta">' + metaHTML(f) + '</div>' +
      '<div class="acts">' +
        '<button class="act like' + (rating === 1 ? ' on' : '') + '" data-act="like" title="' + (rating === 1 ? 'אהבתי, לחיצה לביטול' : 'אהבתי') + '" aria-pressed="' + (rating === 1) + '">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 10.5v9.5H4.4a1 1 0 0 1-1-1v-7.5a1 1 0 0 1 1-1H7zm0 0l3.7-6.4a1.6 1.6 0 0 1 2.9.6c.2 1 .1 2-.3 3.1l-.6 1.7h4.6a1.9 1.9 0 0 1 1.9 2.3l-1.1 6.2a2.4 2.4 0 0 1-2.4 2H7"/></svg></button>' +
        '<button class="act dislike' + (rating === -1 ? ' on' : '') + '" data-act="dislike" title="' + (rating === -1 ? 'לא אהבתי, לחיצה לביטול' : 'לא אהבתי') + '" aria-pressed="' + (rating === -1) + '">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17 13.5V4h2.6a1 1 0 0 1 1 1v7.5a1 1 0 0 1-1 1H17zm0 0l-3.7 6.4a1.6 1.6 0 0 1-2.9-.6c-.2-1-.1-2 .3-3.1l.6-1.7H6.7a1.9 1.9 0 0 1-1.9-2.3l1.1-6.2A2.4 2.4 0 0 1 8.3 4H17"/></svg></button>' +
        '<button class="act add' + (cmp ? ' on' : '') + '" data-act="cmp" title="' + (cmp ? 'הסרה מההשוואה' : 'הוספה להשוואה') + '">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></button>' +
      '</div>' +
    '</div>' +
    '<div class="row-pv" data-act="open"><span class="pv" data-ps="' + esc(f.active) + '">' + pvHTML(pvText(), f.he) + '</span></div>' +
  '</article>';
}
/* a badge shows one mark out of a whole font, so the mark is drawn by its own ink box:
   measure the ink at a large size, crop the canvas to it, and use it as a mask that fills
   the badge square and stays centered. The color still comes from the badge itself. */
const maskCache = new Map();
function inkMask(ps, fam, ch) {
  const key = ps + '|' + ch;
  if (maskCache.has(key)) return maskCache.get(key);
  let url = null;
  try {
    const R = 72, pad = 2;
    const mc = document.createElement('canvas').getContext('2d');
    mc.font = R + 'px "' + fam + '"';
    const m = mc.measureText(ch);
    const left = m.actualBoundingBoxLeft || 0, right = m.actualBoundingBoxRight || 0;
    const asc = m.actualBoundingBoxAscent || 0, desc = m.actualBoundingBoxDescent || 0;
    const w = Math.ceil(left + right), h = Math.ceil(asc + desc);
    if (w > 0 && h > 0) {
      const cv = document.createElement('canvas');
      cv.width = w + pad * 2;
      cv.height = h + pad * 2;
      const g = cv.getContext('2d');
      g.font = R + 'px "' + fam + '"';
      g.textBaseline = 'alphabetic';
      g.textAlign = 'left';
      g.fillStyle = '#fff';
      g.fillText(ch, pad + left, pad + asc);
      url = cv.toDataURL();
    }
  } catch (e) { url = null; }
  maskCache.set(key, url);
  return url;
}
function fitGlyph(el, ps, fam) {
  const ch = (el.textContent || '').trim();
  if (!ch) return;
  const url = inkMask(ps, fam, ch);
  if (!url) return;
  el.style.setProperty('--m', 'url("' + url + '")');
  el.classList.add('mfit');
}
function hydrate(el) {
  const ps = el.getAttribute('data-ps');
  if (!ps || el.classList.contains('loaded')) return;
  getFace(ps).then(id => {
    if (!id) return;
    el.style.fontFamily = '"' + id + '"';
    el.setAttribute('data-face', id);
    el.classList.add('loaded');
    if (el.classList.contains('gbadge')) fitGlyph(el, ps, id);
  });
}
function observe() {
  if (io) io.disconnect();
  io = new IntersectionObserver(entries => {
    entries.forEach(en => { if (en.isIntersecting) hydrate(en.target); });
  }, { root: scroller, rootMargin: '700px 0px' });
  $$('.pv, .cmp-sample, .cmp-line', document).forEach(el => io.observe(el));
}
function renderList() {
  const items = currentList();
  listEl.innerHTML = items.map(rowHTML).join('');
  rowEls.clear();
  $$('.row', listEl).forEach(el => rowEls.set(el.getAttribute('data-key'), el));
  $('#emptyLine').hidden = items.length > 0;
  observe();
  renderCount();
  renderPills();
}
function renderCount() {
  const items = currentList();
  const total = state.families.length;
  const faces = items.reduce((n, f) => n + f.faces.length, 0);
  const active = [];
  if (state.query.trim()) active.push('חיפוש: ' + state.query.trim());
  if (state.cats.length) active.push(state.cats.map(catLabel).join(' / '));
  if (state.langs.length) active.push(state.langs.map(l => SCRIPT_LABEL[l]).join(' / '));
  if (state.foundries.length) active.push(state.foundries.join(' / '));
  if (state.tags.length) active.push('תגיות: ' + state.tags.map(x => x === ADOBE_TAG ? 'Adobe Fonts' : x).join(' / '));
  if (state.colls.length) active.push('אוספים: ' + state.colls.map(id => (state.collections.find(c => c.id === id) || {}).name || '').join(' / '));
  CONTAINS.forEach(c => { if (state.contains[c.id]) active.push(c.label); });
  if (state.favView) active.push('מועדפים');
  if (state.viewedView) active.push('נצפו לאחרונה');
  let html = '<b>' + items.length + '</b> ' + (items.length === 1 ? 'משפחה' : 'משפחות') + ' · ' + faces + ' סגנונות';
  if (items.length !== total) html += ' מתוך ' + total;
  if (state.viewedView) html += ' · מסודר לפי זמן הצפייה';
  if (active.length) html += ' <span style="color:var(--ink3)">·</span> <span style="color:var(--ink2)">' + esc(active.join(' · ')) + '</span> <button class="pill" id="clearFilters" style="height:24px;font-size:11px">ניקוי</button>';
  $('#countLine').innerHTML = html;
  const cf = $('#clearFilters');
  if (cf) cf.onclick = () => {
    state.query = ''; state.cats = []; state.langs = []; state.foundries = []; state.tags = []; state.colls = [];
    CONTAINS.forEach(c => { state.contains[c.id] = false; }); state.favView = false; state.viewedView = false;
    $('#q').value = '';
    renderList();
  };
}
function renderPills() {
  const set = (id, on, n) => {
    const el = $(id);
    el.classList.toggle('on', on);
    let badge = el.querySelector('.n');
    if (n) {
      if (!badge) { badge = document.createElement('span'); badge.className = 'n'; el.appendChild(badge); }
      badge.textContent = n;
    } else if (badge) badge.remove();
  };
  set('#fCat', state.cats.length > 0, state.cats.length);
  set('#fLang', state.langs.length > 0, state.langs.length);
  set('#fFoundry', state.foundries.length > 0, state.foundries.length);
  set('#fTags', state.tags.length > 0, state.tags.length);
  set('#fColl', state.colls.length > 0, state.colls.length);
  set('#tContains', containsCount() > 0, containsCount());
  set('#tFav', state.favView, state.families.filter(f => state.ratings[f.key] === 1).length);
  set('#tRate', state.rateSort || state.hideDisliked, 0);
  set('#tViewed', state.viewedView, 0);
  const facetsOn = [state.cats, state.langs, state.foundries, state.tags, state.colls].filter(a => a.length).length +
    containsCount() + (state.favView ? 1 : 0) + (state.viewedView ? 1 : 0);
  const mode = $('#tMode');
  /* the switch stays on screen so it can be found; it only acts once two filters are on */
  mode.hidden = false;
  mode.classList.toggle('dim', facetsOn < 2);
  mode.title = facetsOn < 2 ? 'שילוב סינונים: נדלק כשיש שני סינונים ומעלה' : 'איך משולבים הסינונים';
  mode.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.getAttribute('data-mode') === (state.anyMode ? 'or' : 'and')));
  $('#sortBtn').textContent = state.dir === 'asc' ? 'א–ת' : 'ת–א';
  $('#sortBtn').style.opacity = state.viewedView ? '.45' : '1';
  $('#bulkToggle').classList.toggle('on', state.bulk);
  $('#stat').textContent = state.families.length ? state.families.length + ' משפחות · ' + state.families.reduce((n, f) => n + f.faces.length, 0) + ' סגנונות' : '';
  renderTray();
  renderBulkBar();
}

/* ---------- row actions ---------- */
function setFav(key, on) {
  const i = state.favorites.indexOf(key);
  if (on && i === -1) state.favorites.push(key);
  if (!on && i !== -1) state.favorites.splice(i, 1);
  scheduleSave();
}
function setRating(key, val) {
  const cur = state.ratings[key] || 0;
  if (cur === val) delete state.ratings[key]; else state.ratings[key] = val;
  scheduleSave();
  renderList();
}
function toggleFav(key) {
  const on = !isFav(key);
  setFav(key, on);
  markViewed(key);
  rerender(key);
  if (state.favView) renderList(); else renderCount();
}
function toggleCompare(key) {
  const i = state.compare.indexOf(key);
  if (i !== -1) state.compare.splice(i, 1);
  else {
    if (state.compare.length >= 4) { toast('אפשר להשוות עד ארבעה גופנים'); return; }
    state.compare.push(key);
    markViewed(key);
  }
  rerender(key);
  renderTray();
  if (!$('#compare').hidden) renderCompare();
}
function rerender(key) {
  const f = state.byKey.get(key);
  const el = rowEls.get(key);
  if (!f || !el) return;
  const tmp = document.createElement('div');
  tmp.innerHTML = rowHTML(f);
  const next = tmp.firstElementChild;
  el.replaceWith(next);
  rowEls.set(key, next);
  observe();
}
function setActiveFace(key, ps) {
  const f = state.byKey.get(key);
  if (!f) return;
  f.active = ps;
  markViewed(key);
  rerender(key);
}

/* ---------- foundry edit ---------- */
function foundryPop(anchor, key) {
  const f = state.byKey.get(key);
  if (!f) return;
  const cur = foundryOf(f);
  openPop(anchor, el => {
    el.innerHTML = '<div class="pop-h">חברת גופנים</div>' +
      '<input class="pop-input" id="fndInput" placeholder="שם החברה" value="' + esc(cur) + '" spellcheck="false">' +
      '<div class="pop-hint">השם נשמר לגופן הזה בלבד, ומשמש גם לסינון לפי חברה.</div>' +
      '<button class="pop-item" id="fndAuto"><span class="box"></span>חזרה לזיהוי האוטומטי' +
      (f.foundry ? ' (' + esc(f.foundry) + ')' : '') + '</button>';
    const inp = el.querySelector('#fndInput');
    setTimeout(() => { inp.focus(); inp.select(); }, 0);
    const save = () => {
      const v = inp.value.trim();
      if (!state.foundryByFamily) state.foundryByFamily = {};
      if (!v || v === (f.foundry || '')) delete state.foundryByFamily[key];
      else state.foundryByFamily[key] = v;
      scheduleSave(); rerender(key); renderPills(); renderCount(); closePop();
      toast('חברת הגופנים עודכנה');
    };
    inp.addEventListener('keydown', ev => {
      if (ev.key === 'Enter') { ev.preventDefault(); save(); }
      if (ev.key === 'Escape') closePop();
    });
    el.querySelector('#fndAuto').addEventListener('click', () => {
      if (state.foundryByFamily) delete state.foundryByFamily[key];
      scheduleSave(); rerender(key); renderPills(); renderCount(); closePop();
    });
  });
}

/* ---------- edit popover ---------- */
function toggleIn(arr, v) {
  const i = arr.indexOf(v);
  if (i === -1) arr.push(v); else arr.splice(i, 1);
}
function editPop(anchor, keys) {
  const multi = keys.length > 1;
  const f = state.byKey.get(keys[0]);
  /* recomputed on every draw, so a click shows up in the checkboxes right away */
  const curCatsNow = () => (multi ? [] : catsOf(f));
  const curTags = multi ? [] : tagsOf(f);
  const curColls = multi ? [] : collsOf(f).map(c => c.id);
  openPop(anchor, el => {
    const draw = () => {
      const curCats = curCatsNow();
      let h = '<div class="pop-h">' + (multi ? 'קטגוריה ל-' + keys.length + ' גופנים' : 'קטגוריה') + '</div>';
      if (!multi) {
        h += '<button class="pop-item ' + (!state.overrides[f.key] ? 'on' : '') + '" data-cat="__auto"><span class="box">' + (!state.overrides[f.key] ? CHECK : '') + '</span>אוטומטי (' + catsOf(f).map(catLabel).join(', ') + ')</button>';
      }
      h += allCats().map(c => '<button class="pop-item ' + (curCats.indexOf(c.id) !== -1 ? 'on' : '') + '" data-cat="' + c.id + '">' +
        '<span class="box">' + (curCats.indexOf(c.id) !== -1 ? CHECK : '') + '</span><span class="dot" style="background:' + c.color + '"></span>' + c.label +
        (!multi && isGuess(f, c.id) ? '<span class="pop-guess">ניחוש</span>' : '') + '</button>').join('');
      if (!multi) {
        h += '<div class="pop-sep"></div><div class="pop-h">תגיות</div>';
        const all = tagList().map(x => x[0]);
        const opts = Array.from(new Set(all.concat(curTags)));
        h += opts.length
          ? opts.map(t => '<button class="pop-item ' + (curTags.indexOf(t) !== -1 ? 'on' : '') + '" data-tag="' + esc(t) + '"><span class="box">' + (curTags.indexOf(t) !== -1 ? CHECK : '') + '</span>' + esc(t) + '</button>').join('')
          : '<div style="padding:4px 10px 8px;font-size:12px;color:var(--ink3)">אין תגיות עדיין</div>';
        h += '<input class="pop-input" id="tagInput" placeholder="תגית חדשה + Enter">';
        h += '<div class="pop-sep"></div><div class="pop-h">אוספים</div>';
        h += state.collections.length
          ? state.collections.map(c => '<button class="pop-item ' + (curColls.indexOf(c.id) !== -1 ? 'on' : '') + '" data-coll="' + esc(c.id) + '"><span class="box">' + (curColls.indexOf(c.id) !== -1 ? CHECK : '') + '</span><span class="dot" style="background:#b39ddb"></span>' + esc(c.name) + '<span class="n">' + c.keys.length + '</span></button>').join('')
          : '<div style="padding:4px 10px 8px;font-size:12px;color:var(--ink3)">אין אוספים. אפשר ליצור מהכפתור "אוספים" למעלה.</div>';
      }
      el.innerHTML = h;
    };
    draw();
    el.addEventListener('click', ev => {
      const cat = ev.target.closest('[data-cat]');
      if (cat) {
        const v = cat.getAttribute('data-cat');
        keys.forEach(k => {
          const kf = state.byKey.get(k);
          if (!kf) return;
          if (v === '__auto') { delete state.overrides[k]; return; }
          const cur = catsOf(kf).slice();
          const i = cur.indexOf(v);
          if (i === -1) cur.push(v);
          else cur.splice(i, 1);
          if (!cur.length) delete state.overrides[k];
          else state.overrides[k] = cur;
        });
        scheduleSave();
        keys.forEach(rerender);
        renderPills(); renderCount();
        if (multi) toast('הקטגוריות עודכנו ל-' + keys.length + ' גופנים');
        /* the row was just rebuilt, so the popover is rebuilt with it: its checkboxes
           always show what is on screen right now */
        const fresh = document.querySelector('.row[data-key="' + keys[0] + '"] .chip.edit') || anchor;
        closePop();
        editPop(fresh, keys);
        return;
      }
      const tg = ev.target.closest('[data-tag]');
      if (tg) {
        const t = tg.getAttribute('data-tag');
        keys.forEach(k => {
          const arr = state.tagsByFamily[k] || (state.tagsByFamily[k] = []);
          toggleIn(arr, t);
          if (!arr.length) delete state.tagsByFamily[k];
        });
        scheduleSave(); keys.forEach(rerender); renderPills(); renderCount(); draw();
        return;
      }
      const cl = ev.target.closest('[data-coll]');
      if (cl) {
        const id = cl.getAttribute('data-coll');
        const coll = state.collections.find(c => c.id === id);
        if (!coll) return;
        keys.forEach(k => {
          const i = coll.keys.indexOf(k);
          if (i === -1) coll.keys.push(k); else coll.keys.splice(i, 1);
        });
        scheduleSave(); keys.forEach(rerender); renderPills(); renderCount(); draw();
      }
    });
    el.addEventListener('keydown', ev => {
      if (ev.key !== 'Enter') return;
      const inp = ev.target.closest('#tagInput');
      if (!inp) return;
      const t = inp.value.trim();
      if (!t) return;
      keys.forEach(k => {
        const arr = state.tagsByFamily[k] || (state.tagsByFamily[k] = []);
        if (arr.indexOf(t) === -1) arr.push(t);
      });
      scheduleSave(); keys.forEach(rerender); renderPills(); renderCount(); draw();
      const again = el.querySelector('#tagInput');
      if (again) again.focus();
    });
  });
  const inp = popEl && popEl.querySelector('#tagInput');
  if (inp) setTimeout(() => inp.focus(), 30);
}

/* ---------- facet popovers ---------- */
const FACETS = {
  cats: { title: 'קטגוריה' }, langs: { title: 'שפה' }, foundries: { title: 'חברת גופנים' },
  tags: { title: 'תגיות' }, colls: { title: 'אוספים' }
};
const CONTAINS = [
  { id: 'niqqud', label: 'ניקוד' },
  { id: 'taamim', label: 'טעמי מקרא' },
  { id: 'digits', label: 'ספרות' },
  { id: 'symbols', label: 'סימנים' }
];
function containsCount() { return CONTAINS.filter(c => state.contains[c.id]).length; }
function containsPop(anchor) {
  openPop(anchor, el => {
    const draw = () => {
      let h = '<div class="pop-h">מכיל</div>';
      h += CONTAINS.map(c => '<button class="pop-item ' + (state.contains[c.id] ? 'on' : '') + '" data-cid="' + c.id + '">' +
        '<span class="box">' + (state.contains[c.id] ? CHECK : '') + '</span>' +
        '<span>' + c.label + '</span>' +
        '<span class="n">' + state.families.filter(f => f[c.id]).length + '</span></button>').join('');
      h += '<div class="pop-sep"></div><div class="pop-row"><button class="btn sm" data-clear>ניקוי</button></div>';
      el.innerHTML = h;
    };
    draw();
    el.addEventListener('click', ev => {
      if (ev.target.closest('[data-clear]')) {
        CONTAINS.forEach(c => { state.contains[c.id] = false; });
        draw(); renderList(); return;
      }
      const item = ev.target.closest('[data-cid]');
      if (!item) return;
      const id = item.getAttribute('data-cid');
      state.contains[id] = !state.contains[id];
      draw(); renderList();
    });
  });
}
function ratePop(anchor) {
  openPop(anchor, el => {
    const draw = () => {
      let h = '<div class="pop-h">דירוג</div>';
      h += '<button class="pop-item ' + (state.rateSort ? 'on' : '') + '" data-ropt="sort">' +
        '<span class="box">' + (state.rateSort ? CHECK : '') + '</span><span>מיון לפי דירוג</span></button>';
      h += '<button class="pop-item ' + (state.hideDisliked ? 'on' : '') + '" data-ropt="hide">' +
        '<span class="box">' + (state.hideDisliked ? CHECK : '') + '</span><span>הסתרת מה שלא אהבתי</span></button>';
      h += '<div class="pop-sep"></div><div class="pop-row"><span style="font-size:11px;color:var(--ink3)">אהבתי ' +
        state.families.filter(f => state.ratings[f.key] === 1).length + ' · לא אהבתי ' +
        state.families.filter(f => state.ratings[f.key] === -1).length + '</span></div>';
      el.innerHTML = h;
    };
    draw();
    el.addEventListener('click', ev => {
      const b = ev.target.closest('[data-ropt]');
      if (!b) return;
      if (b.getAttribute('data-ropt') === 'sort') state.rateSort = !state.rateSort;
      else state.hideDisliked = !state.hideDisliked;
      scheduleSave(); draw(); renderList();
    });
  });
}
/* every dropdown reads alphabetically: Hebrew names in Hebrew order first,
   then Latin names A to Z. The count stays beside each name. */
const byLabel = (a, b) => String(a.label).localeCompare(String(b.label), 'he', { numeric: true, sensitivity: 'base' });
function facetItems(kind) {
  if (kind === 'cats') return allCats().map(c => ({ id: c.id, label: c.label, color: c.color, n: catCount(c.id) })).sort(byLabel);
  if (kind === 'langs') return SCRIPTS.map(s => ({ id: s.id, label: s.label, color: '#8ab4f8', n: state.families.filter(f => f.scripts.indexOf(s.id) !== -1).length })).sort(byLabel);
  if (kind === 'foundries') return foundryList().map(([name, n]) => ({ id: name, label: name, n: n })).sort(byLabel);
  if (kind === 'tags') {
    const items = tagList().map(([name, n]) => ({ id: name, label: name, n: n, color: '#8ab4f8' }));
    /* Adobe fonts are a source, not a tag the user writes, so they ride in the tag list */
    const ac = adobeCount();
    if (ac) items.push({ id: ADOBE_TAG, label: 'Adobe Fonts', n: ac, color: '#a9a2f5' });
    return items.sort(byLabel);
  }
  if (kind === 'colls') return state.collections.map(c => ({ id: c.id, label: c.name, n: c.keys.length, color: '#b39ddb' })).sort(byLabel);
  return [];
}
function facetPop(anchor, kind) {
  openPop(anchor, el => {
    let q = '';
    const itemHTML = (it, cur) => '<button class="pop-item ' + (cur.indexOf(it.id) !== -1 ? 'on' : '') + '" data-id="' + esc(it.id) + '">' +
      '<span class="box">' + (cur.indexOf(it.id) !== -1 ? CHECK : '') + '</span>' +
      (it.color ? '<span class="dot" style="background:' + it.color + '"></span>' : '') +
      '<span style="overflow:hidden;text-overflow:ellipsis">' + esc(it.label) + '</span>' +
      '<span class="n">' + (it.n || '') + '</span></button>';
    const drawList = () => {
      const all = facetItems(kind);
      const items = q ? all.filter(it => String(it.label).toLowerCase().indexOf(q) !== -1) : all;
      const cur = state[kind];
      const list = el.querySelector('.pop-list');
      if (!list) return;
      list.innerHTML = items.length
        ? items.map(it => itemHTML(it, cur)).join('')
        : '<div class="pop-empty">' + (all.length ? 'אין התאמה לחיפוש' : (kind === 'colls' ? 'עוד אין אוספים. אפשר ליצור כאן.' : 'אין מה לבחור עדיין')) + '</div>';
    };
    const draw = () => {
      el.innerHTML = '<div class="pop-h">' + FACETS[kind].title + '</div>' +
        '<div class="pop-sw"><input class="pop-search" type="search" placeholder="חיפוש ברשימה" aria-label="חיפוש ברשימה" autocomplete="off" spellcheck="false"></div>' +
        '<div class="pop-list"></div>' +
        (kind === 'colls' ? '<div class="pop-sep"></div><input class="pop-input" id="collNew" placeholder="שם אוסף חדש + Enter">' : '') +
        '<div class="pop-sep"></div><div class="pop-row"><button class="btn sm" data-clear>ניקוי</button></div>';
      const s = el.querySelector('.pop-search');
      if (s) s.value = q;
      drawList();
    };
    draw();
    el.addEventListener('input', ev => {
      const s = ev.target.closest('.pop-search');
      if (!s) return;
      q = s.value.trim().toLowerCase();
      drawList();
    });
    el.addEventListener('click', ev => {
      if (ev.target.closest('[data-clear]')) {
        state[kind] = [];
        scheduleSave(); draw(); renderList();
        return;
      }
      const item = ev.target.closest('[data-id]');
      if (!item) return;
      toggleIn(state[kind], item.getAttribute('data-id'));
      draw(); renderList();
    });
    el.addEventListener('keydown', ev => {
      if (ev.key !== 'Enter' || !ev.target.closest('#collNew')) return;
      const name = ev.target.value.trim();
      if (!name) return;
      const coll = { id: 'c' + Date.now().toString(36), name: name, keys: [] };
      state.collections.push(coll);
      scheduleSave(); draw(); renderPills();
      toast('נוצר האוסף "' + name + '"');
    });
  });
  const inp = popEl && popEl.querySelector('#collNew');
  if (inp) setTimeout(() => inp.focus(), 30);
}

/* ---------- tray + compare ---------- */
function renderTray() {
  const tray = $('#tray');
  if (!state.compare.length) { tray.hidden = true; return; }
  tray.hidden = false;
  $('#trayItems').innerHTML = state.compare.map(k => {
    const f = state.byKey.get(k);
    return '<span class="tray-chip"><span>' + esc(f ? f.name : k) + '</span><button data-rm="' + esc(k) + '" aria-label="הסרה">×</button></span>';
  }).join('');
  const btn = $('#openCompare');
  btn.disabled = state.compare.length < 2;
  btn.style.opacity = state.compare.length < 2 ? '.45' : '1';
}
function renderCompare() {
  const grid = $('#cmpGrid');
  grid.style.gridTemplateColumns = 'repeat(' + Math.max(1, state.compare.length) + ',minmax(0,1fr))';
  grid.innerHTML = state.compare.map(k => {
    const f = state.byKey.get(k);
    if (!f) return '';
    const cat = catOf(f);
    const chips = '<span class="chip"><span class="dot" style="background:' + catColor(cat) + '"></span>' + catLabel(cat) + '</span>' +
      '<span class="badge' + (f.he ? ' on' : '') + '">עבר</span>' +
      '<span class="badge en' + (f.latin ? ' on' : '') + '">en</span>' +
      (f.foundry ? '<span class="chip">' + esc(f.foundry) + '</span>' : '') +
      (f.variable ? '<span class="chip">משתנה</span>' : '');
    return '<div class="cmp-col">' +
      '<div class="cmp-name"><bdi>' + esc(f.name) + '</bdi><button class="x" data-rm="' + esc(k) + '" aria-label="הסרה">×</button></div>' +
      '<div class="cmp-meta">' + chips + '</div>' +
      '<div class="cmp-sample" data-ps="' + esc(f.active) + '">' + pvHTML(pvText(), f.he) + '</div>' +
      '<div class="cmp-line" data-ps="' + esc(f.active) + '">' + pvHTML('אבגדהוזחט · ABC abc 123', f.he) + '</div>' +
      '</div>';
  }).join('');
  observe();
}

/* ---------- bulk ---------- */
function renderBulkBar() {
  const bar = $('#bulkBar');
  if (!state.bulk) { bar.hidden = true; return; }
  bar.hidden = false;
  $('#bulkCount').textContent = state.sel.size ? state.sel.size + ' נבחרו' : 'בחרו גופנים';
}
function toggleBulk() {
  state.bulk = !state.bulk;
  if (!state.bulk) state.sel.clear();
  renderList();
}
function bulkKeys() { return Array.from(state.sel); }

/* ---------- events ---------- */
let qTimer = null;
function wire() {
  $('#q').addEventListener('input', e => {
    state.query = e.target.value;
    clearTimeout(qTimer);
    qTimer = setTimeout(renderList, 110);
  });
  $('#fCat').addEventListener('click', e => facetPop(e.currentTarget, 'cats'));
  $('#fLang').addEventListener('click', e => facetPop(e.currentTarget, 'langs'));
  $('#fFoundry').addEventListener('click', e => facetPop(e.currentTarget, 'foundries'));
  $('#fTags').addEventListener('click', e => facetPop(e.currentTarget, 'tags'));
  $('#fColl').addEventListener('click', e => facetPop(e.currentTarget, 'colls'));
  $('#newWrap').addEventListener('click', e => {
    const act = e.target.closest('[data-nact]');
    if (!act) return;
    const kind = act.getAttribute('data-nact');
    if (kind === 'all') { state.newKeys = []; renderNewCards(); return; }
    const card = act.closest('.ncard');
    if (!card) return;
    const key = card.getAttribute('data-key');
    state.newKeys = state.newKeys.filter(k => k !== key);
    renderNewCards();
    if (kind === 'ok') toast('הגופן נשמר בספרייה');
  });
  $('#tContains').addEventListener('click', e => containsPop(e.currentTarget));
  $('#tRate').addEventListener('click', e => ratePop(e.currentTarget));
  $('#tFav').addEventListener('click', () => { state.favView = !state.favView; renderList(); });
  $('#tViewed').addEventListener('click', () => { state.viewedView = !state.viewedView; renderList(); });
  $('#tMode').addEventListener('click', e => {
    const b = e.target.closest('button[data-mode]');
    if (!b) return;
    if ($('#tMode').classList.contains('dim')) { toast('"וגם / או" נכנס לפעולה כשיש שני סינונים ומעלה'); return; }
    state.anyMode = b.getAttribute('data-mode') === 'or';
    renderList();
  });
  $('#sortBtn').addEventListener('click', () => {
    if (state.viewedView) { toast('בתצוגת "נצפו לאחרונה" הסדר הוא לפי זמן הצפייה'); return; }
    state.dir = state.dir === 'asc' ? 'desc' : 'asc';
    scheduleSave(); renderList();
  });
  $('#bulkToggle').addEventListener('click', toggleBulk);
  wireGlyphScreen();
  wirePanel();
  $('#themeToggle').addEventListener('click', () => {
    state.theme = state.theme === 'light' ? 'dark' : 'light';
    applyTheme();
    renderList(); renderPills();
    $$('.row-pv .pv', listEl).slice(0, 30).forEach(hydrate);
    if (!$('#sidePanel').hidden) renderPanel();
    scheduleSave();
  });
  $('#reload').addEventListener('click', () => { if (state.loaded) refresh(); });

  listEl.addEventListener('click', e => {
    const row = e.target.closest('.row');
    if (!row) return;
    const key = row.getAttribute('data-key');
    const act = e.target.closest('[data-act]');
    const name = act ? act.getAttribute('data-act') : null;
    if (state.bulk) {
      if (!name || name === 'sel') {
        if (state.sel.has(key)) state.sel.delete(key); else state.sel.add(key);
        row.classList.toggle('sel', state.sel.has(key));
        const cb = row.querySelector('.cb');
        if (cb) cb.innerHTML = state.sel.has(key) ? CHECK : '';
        renderBulkBar();
        return;
      }
    }
    if (!name) return;
    if (name === 'fav') toggleFav(key);
    else if (name === 'like') setRating(key, 1);
    else if (name === 'dislike') setRating(key, -1);
    else if (name === 'cmp') toggleCompare(key);
    else if (name === 'style') setActiveFace(key, act.getAttribute('data-ps'));
    else if (name === 'open') openGlyphs(key);
    else if (name === 'more') {
      const f = state.byKey.get(key);
      const box = row.querySelector('.styles');
      box.style.maxHeight = 'none';
      box.classList.add('expanded');
      openStyles.add(key);
      /* the weights drop to a line of their own, so the name and the badges keep their columns,
         and the last chip closes it again: an expansion always has a way back */
      box.innerHTML = f.faces.map(face => '<button class="sty' + (face.ps === f.active ? ' on' : '') + '" data-act="style" data-ps="' + esc(face.ps) + '">' + esc(face.style || 'Regular') + '</button>').join('') +
        '<button class="sty less" data-act="less" title="הסתרת רשימת המשקלים">הסתר</button>';
      markViewed(key);
    }
    else if (name === 'less') {
      const box = row.querySelector('.styles');
      const f = state.byKey.get(key);
      openStyles.delete(key);
      box.classList.remove('expanded');
      box.style.maxHeight = '';
      box.innerHTML = f ? stylesHTML(f) : '';
    } else if (name === 'edit') editPop(act, [key]);
    else if (name === 'foundry') foundryPop(act, key);
  });

  let hoverTimer = null, hoverKey = null;
  listEl.addEventListener('mouseover', e => {
    const row = e.target.closest('.row');
    if (!row) return;
    const key = row.getAttribute('data-key');
    if (key === hoverKey) return;
    hoverKey = key;
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => { markViewed(key); }, 2600);
  });
  listEl.addEventListener('mouseleave', () => { clearTimeout(hoverTimer); hoverKey = null; });

  $('#bulkCat').addEventListener('click', e => { const k = bulkKeys(); if (k.length) editPop(e.currentTarget, k); });
  $('#bulkTag').addEventListener('click', e => { const k = bulkKeys(); if (k.length) editPop(e.currentTarget, k); });
  $('#bulkColl').addEventListener('click', e => { const k = bulkKeys(); if (k.length) editPop(e.currentTarget, k); });
  $('#bulkFav').addEventListener('click', () => {
    const k = bulkKeys();
    k.forEach(key => setFav(key, true));
    toast(k.length + ' גופנים נוספו למועדפים');
    renderList();
  });
  $('#bulkAll').addEventListener('click', () => {
    currentList().forEach(f => state.sel.add(f.key));
    renderList();
  });
  $('#bulkClear').addEventListener('click', () => { state.bulk = false; state.sel.clear(); renderList(); });

  $('#previewText').addEventListener('input', e => {
    state.preview = e.target.value;
    scheduleSave();
    refreshPreview();
  });
  $$('.quick button').forEach(b => b.addEventListener('click', () => {
    state.preview = PANGS[b.getAttribute('data-set')] || PANGS.he;
    applyTheme();
  $('#previewText').value = state.preview;
    scheduleSave();
    refreshPreview();
  }));
  $('#size').addEventListener('input', e => {
    state.size = Number(e.target.value);
    applySize();
    scheduleSave();
  });

  $('#openCompare').addEventListener('click', () => {
    if (state.compare.length < 2) return;
    $('#cmpText').value = state.preview;
    renderCompare();
    $('#compare').hidden = false;
  });
  $('#closeCompare').addEventListener('click', () => { $('#compare').hidden = true; });
  $('#compare').addEventListener('click', e => {
    if (e.target === $('#compare')) { $('#compare').hidden = true; return; }
    const rm = e.target.closest('[data-rm]');
    if (rm) {
      toggleCompare(rm.getAttribute('data-rm'));
      if (state.compare.length < 2) $('#compare').hidden = true;
    }
  });
  $('#cmpText').addEventListener('input', e => {
    state.preview = e.target.value;
    $('#previewText').value = state.preview;
    scheduleSave();
    refreshPreview();
  });
  $('#trayItems').addEventListener('click', e => {
    const rm = e.target.closest('[data-rm]');
    if (rm) toggleCompare(rm.getAttribute('data-rm'));
  });
  $('#clearCompare').addEventListener('click', () => {
    const keys = state.compare.slice();
    state.compare = [];
    keys.forEach(rerender);
    renderTray();
    $('#compare').hidden = true;
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (popEl) { closePop(); return; }
      if (!$('#compare').hidden) { $('#compare').hidden = true; return; }
      if (state.bulk) { state.bulk = false; state.sel.clear(); renderList(); }
    }
    if (e.key === '/' && !/input|textarea/i.test((document.activeElement || {}).tagName || '')) {
      e.preventDefault(); $('#q').focus();
    }
  });
}
function refreshPreview() {
  rowEls.forEach((el, key) => {
    const f = state.byKey.get(key);
    /* the preview line, not the first glyph badge that also carries .pv */
    const pv = el.querySelector('.row-pv .pv');
    if (f && pv) pv.innerHTML = pvHTML(pvText(), f.he);
    const m = el.querySelector('.meta');
    if (f && m) m.innerHTML = metaHTML(f);
    const cc = el.querySelector('.chip.edit');
    if (f && cc) cc.outerHTML = catChipHTML(f);
  });
  $$('.cmp-sample').forEach(el => {
    const f = state.byKey.get(state.compare[0] || '');
    el.innerHTML = pvHTML(pvText(), true);
  });
  if (!$('#compare').hidden) renderCompare();
}
function applySize() {
  document.documentElement.style.setProperty('--pv', state.size + 'px');
  $('#sizeVal').textContent = state.size + 'px';
  const el = $('#size');
  el.style.setProperty('--fill', ((state.size - 18) / 46 * 100) + '%');
  el.value = state.size;
}

/* ---------- boot ---------- */
async function refresh() {
  $('#boot').hidden = false;
  $('#bootMsg').textContent = 'סורק את הגופנים במחשב…';
  let res;
  try {
    res = await window.gopniya.scanFonts();
  } catch (e) {
    $('#bootMsg').textContent = 'הסריקה נכשלה. נסו שוב.';
    return;
  }
  state.families = (res.families || []).map(f => {
    f.active = f.defaultPs;
    return f;
  });
  state.byKey.clear();
  state.faceByPs.clear();
  for (const f of state.families) {
    state.byKey.set(f.key, f);
    for (const face of f.faces) state.faceByPs.set(face.ps, face);
  }
  state.loaded = true;
  $('#boot').hidden = true;
  detectNewFonts();
  renderList();
}
async function boot() {
  try {
    const info = await window.gopniya.info();
    if (info && info.platform === 'win32') document.body.classList.add('win');
    const bv = document.querySelector('.brand-ver');
    if (bv && info && info.version) bv.textContent = info.version;
  } catch (e) {}
  try {
    const saved = await window.gopniya.getState();
    applySaved(saved);
  } catch (e) {}
  $('#previewText').value = state.preview;
  applySize();
  wire();
  renderPills();
  checkUpdateNotice();
  await refresh();
}

let updInfo = null;

async function checkUpdateNotice() {
  let r = null;
  try { r = await window.gopniya.checkUpdate(); } catch (e) { return; }
  if (!r || !r.newer) return;
  updInfo = r;
  const host = document.querySelector('.top-right');
  if (!host || document.getElementById('updBtn')) return;
  const b = document.createElement('button');
  b.id = 'updBtn';
  b.className = 'pill upd';
  b.title = 'גרסה ' + r.latest + ' זמינה להורדה';
  b.innerHTML = '<span class="upd-dot"></span>עדכון ' + esc(r.latest);
  b.addEventListener('click', openUpdDlg);
  host.insertBefore(b, host.firstChild);
  try {
    const ready = await window.gopniya.updateReady();
    if (ready && ready.version === r.latest) { updPhase('ready'); window.gopniya.installOnQuit(true); }
  } catch (e) {}
}

function openUpdDlg() {
  if (!updInfo) return;
  /* only Windows has the installer the update feed points at */
  if (updInfo.platform && updInfo.platform !== 'win32') { window.gopniya.openUrl(updInfo.page || updInfo.url); return; }
  $('#updDlg').hidden = false;
  if (!$('#updActions').children.length) updPhase('idle');
}
function closeUpdDlg() { $('#updDlg').hidden = true; }

function updStart() {
  updPhase('downloading', { got: 0, total: Number(updInfo.size) || 0 });
  window.gopniya.downloadUpdate(updInfo).then((r) => { if (!r || !r.ok) updPhase('error', r || {}); });
}

function updPhase(phase, data) {
  if (!updInfo) return;
  const title = $('#updTitle'), text = $('#updText'), bar = $('#updBar'), fill = $('#updFill'), acts = $('#updActions');
  if (!title) return;
  acts.innerHTML = '';
  const add = (label, primary, fn) => {
    const b = document.createElement('button');
    b.className = 'btn sm' + (primary ? ' primary' : '');
    b.textContent = label;
    b.addEventListener('click', fn);
    acts.appendChild(b);
  };
  if (phase === 'idle') {
    title.textContent = 'גרסה ' + updInfo.latest + ' מוכנה';
    text.textContent = 'פונאט יכולה להוריד אותה ברקע, ואתה ממשיך לעבוד כרגיל. ההתקנה תתבצע כשתסגור את התוכנה.';
    bar.hidden = true;
    add('הורד ברקע', true, updStart);
    add('אחר כך', false, closeUpdDlg);
  } else if (phase === 'downloading') {
    const got = (data && data.got) || 0;
    const total = (data && data.total) || Number(updInfo.size) || 0;
    const pct = total ? Math.min(100, Math.round(got / total * 100)) : 0;
    title.textContent = 'מוריד את גרסה ' + updInfo.latest;
    text.textContent = total ? pct + '% הושלמו. אפשר להמשיך לעבוד.' : 'ההורדה רצה ברקע.';
    bar.hidden = false;
    fill.style.width = (pct || 4) + '%';
    add('הסתר', false, closeUpdDlg);
  } else if (phase === 'ready') {
    title.textContent = 'גרסה ' + updInfo.latest + ' ירדה';
    text.textContent = 'אפשר להתקין עכשיו, או לתת לזה לקרות כשתסגור את פונאט.';
    bar.hidden = true;
    add('התקן עכשיו', true, () => { window.gopniya.installUpdate(); });
    add('בסגירה', false, () => {
      window.gopniya.installOnQuit(true);
      closeUpdDlg();
      toast('הגרסה תותקן כשתסגור את פונאט');
    });
  } else if (phase === 'error') {
    /* say what actually happened: a bare "failed" hides the one detail that explains it */
    const why = (data && data.error) || '';
    const detail = (data && data.detail) || '';
    const reasons = {
      status: 'השרת החזיר תשובה לא תקינה' + (detail ? ' (' + detail + ')' : ''),
      net: 'החיבור נקטע בדרך' + (detail ? ' (' + detail + ')' : ''),
      timeout: 'ההורדה לא הסתיימה בזמן',
      sha: 'הקובץ שירד לא עבר בדיקת שלמות',
      io: 'לא הצלחתי לכתוב את הקובץ לדיסק' + (detail ? ' (' + detail + ')' : ''),
      redirect: 'הקישור להורדה לא הוביל לקובץ',
      busy: 'הורדה אחרת כבר רצה',
      bad: 'פרטי העדכון חסרים',
      platform: 'העדכון הזה לא נתמך במערכת הזאת'
    };
    title.textContent = 'ההורדה לא הצליחה';
    text.textContent = (reasons[why] || 'אפשר לנסות שוב, או להוריד ידנית מעמוד ההורדה.') +
      '. פרטים נשמרו בקובץ updater.log בתיקיית הנתונים.';
    bar.hidden = true;
    add('נסה שוב', true, updStart);
    add('עמוד ההורדה', false, () => { window.gopniya.openUrl(updInfo.page || updInfo.url); });
    add('סגור', false, closeUpdDlg);
  }
}

try {
  window.gopniya.onUpdateState((s) => {
    if (!s) return;
    if (s.phase === 'downloading') updPhase('downloading', s);
    else if (s.phase === 'ready') { updPhase('ready'); window.gopniya.installOnQuit(true); }
    else if (s.phase === 'error') updPhase('error', s);
  });
} catch (e) {}
boot();

/* ---------- glyph screen ---------- */
const gcache = new Map();
const FEATURE_LABELS = {
  liga: 'ליגטורות סטנדרטיות', dlig: 'ליגטורות משניות', calt: 'חלופות קונטקסטואליות', salt: 'חלופות סטיליסטיות'
};
for (let i = 1; i <= 20; i++) FEATURE_LABELS['ss' + (i < 10 ? '0' + i : i)] = 'סט סטיליסטי ' + i;

function cpLabel(cp) { return 'U+' + cp.toString(16).toUpperCase().padStart(4, '0'); }

function frameFor(list, base) {
  const upm = (base && base.upm) || 1000;
  const widths = list.map(g => Math.max(g.bb[2], 0) - Math.min(g.bb[0], 0)).filter(w => w > 0).sort((a, b) => a - b);
  const p95 = widths.length ? widths[Math.min(widths.length - 1, Math.floor(widths.length * 0.95))] : upm;
  const w = Math.min(Math.max(p95, upm * 0.55), upm * 2.6);
  const tops = list.map(g => g.bb[3]).sort((a, b) => a - b);
  const bots = list.map(g => g.bb[1]).sort((a, b) => a - b);
  const top = tops.length ? tops[Math.min(tops.length - 1, Math.floor(tops.length * 0.96))] : (base.ascent || upm * 0.8);
  const bot = bots.length ? bots[Math.floor(bots.length * 0.04)] : (base.descent || -upm * 0.2);
  const span = Math.max(upm * 0.6, top - bot);
  const pad = span * 0.07;
  return { x: 0, y: -(top + pad), w: w * 1.16, h: span + pad * 2 };
}
function glyphSVG(g, cls, frame) {
  if (!g || !g.d || !frame) return '';
  const cx = (g.bb[0] + g.bb[2]) / 2;
  const fx = cx - frame.w / 2;
  return '<svg class="' + (cls || 'gsvg') + '" viewBox="' + fx + ' ' + frame.y + ' ' + frame.w + ' ' + frame.h + '" preserveAspectRatio="xMidYMid meet" aria-hidden="true">' +
    '<g transform="scale(1,-1)"><path d="' + g.d + '"/></g></svg>';
}

function openGlyphs(key) {
  const f = state.byKey.get(key);
  if (!f) return;
  state.glyphKey = key;
  state.glyphFace = f.active;
  $('#gscreen').hidden = false;
  $('#gText').value = pvText();
  renderGlyphScreen();
  loadGlyphData(f.active);
}
function closeGlyphs() {
  $('#gscreen').hidden = true;
  $('#gZoom').hidden = true;
  state.glyphKey = null;
}
function currentGlyphFace() {
  const f = state.byKey.get(state.glyphKey);
  if (!f) return null;
  return state.faceByPs.get(state.glyphFace) || f.faces[0];
}
function renderGlyphScreen() {
  const f = state.byKey.get(state.glyphKey);
  if (!f) return;
  $('#gName').textContent = f.name;
  const rating = state.ratings[f.key] || 0;
  $('#gMeta').innerHTML =
    '<button class="act like' + (rating === 1 ? ' on' : '') + '" data-act="like" data-key="' + esc(f.key) + '" title="אהבתי">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 10.5v9.5H4.4a1 1 0 0 1-1-1v-7.5a1 1 0 0 1 1-1H7zm0 0l3.7-6.4a1.6 1.6 0 0 1 2.9.6c.2 1 .1 2-.3 3.1l-.6 1.7h4.6a1.9 1.9 0 0 1 1.9 2.3l-1.1 6.2a2.4 2.4 0 0 1-2.4 2H7"/></svg></button>' +
    '<button class="act dislike' + (rating === -1 ? ' on' : '') + '" data-act="dislike" data-key="' + esc(f.key) + '" title="לא אהבתי">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17 13.5V4h2.6a1 1 0 0 1 1 1v7.5a1 1 0 0 1-1 1H17zm0 0l-3.7 6.4a1.6 1.6 0 0 1-2.9-.6c-.2-1-.1-2 .3-3.1l.6-1.7H6.7a1.9 1.9 0 0 1-1.9-2.3l1.1-6.2A2.4 2.4 0 0 1 8.3 4H17"/></svg></button>' +
    foundryChip(f) + catChipHTML(f);
  $('#gStyles').innerHTML = f.faces.map(face =>
    '<button class="sty' + (face.ps === f.active ? ' on' : '') + '" data-gface="' + esc(face.ps) + '">' + esc(face.style || 'Regular') + '</button>').join('');
  applyGlyphPreview();
}
function applyGlyphPreview() {
  const fc = currentGlyphFace();
  const out = $('#gOut');
  if (!fc) { out.textContent = ''; return; }
  const size = Number($('#gSize').value) || 56;
  out.innerHTML = '<span class="gprev-txt" style="font-size:' + size + 'px">' + pvHTML($('#gText').value || pvText(), true) + '</span>';
  const span = out.querySelector('.gprev-txt');
  getFace(fc.ps).then(id => { if (id) span.style.fontFamily = '"' + id + '"'; });
}
function loadGlyphData(ps) {
  const fc = state.faceByPs.get(ps);
  const body = $('#gBody');
  if (!fc) return;
  if (gcache.has(ps)) { renderGlyphBody(gcache.get(ps)); return; }
  body.innerHTML = '<div class="gload">טוען את מפת הגליפים…</div>';
  window.gopniya.glyphs(fc.file, fc.ps).then(data => {
    if (!data || data.error) {
      body.innerHTML = '<div class="gload">לא הצלחתי לקרוא את הגליפים של הגופן הזה.</div>';
      return;
    }
    gcache.set(ps, data);
    if (state.glyphFace === ps) renderGlyphBody(data);
  }).catch(() => {
    body.innerHTML = '<div class="gload">לא הצלחתי לקרוא את הגליפים של הגופן הזה.</div>';
  });
}
function renderGlyphBody(data) {
  const body = $('#gBody');
  const rank = (cp) => (cp >= 0x05D0 && cp <= 0x05EA) ? 0 : (cp >= 0xFB1D && cp <= 0xFB4F) ? 1 : (cp >= 0x0591 && cp <= 0x05C7) ? 2 : (cp >= 0x20 && cp < 0x7F) ? 3 : 4;
  const ordered = data.cmap.slice().sort((a, b) => rank(a[0]) - rank(b[0]) || a[0] - b[0]);
  const charGlyphs = ordered.map(([cp, gid]) => data.paths[gid]).filter(Boolean);
  const charFrame = frameFor(charGlyphs, data.frame);
  const cells = ordered.map(([cp, gid]) => {
    const g = data.paths[gid];
    if (!g) return '';
    return '<button class="gcell" data-gid="' + gid + '" data-cp="' + cp + '" title="' + cpLabel(cp) + '">' + glyphSVG(g, 'gsvg', charFrame) + '</button>';
  }).join('');

  const groups = {};
  for (const a of data.alt) {
    if (!groups[a.tag]) groups[a.tag] = [];
    groups[a.tag].push(a);
  }
  const order = Object.keys(groups).sort((a, b) => a.localeCompare(b));
  const altFrame = frameFor(data.alt.map(a => data.paths[a.gid]).filter(Boolean), data.frame);
  let altHTML;
  if (!order.length) {
    altHTML = '<div class="galts-empty">בגופן הזה אין חלופות וליגטורות.</div>';
  } else {
    altHTML = order.map(tag => {
      const items = groups[tag].map(a => {
        const g = data.paths[a.gid];
        if (!g) return '';
        const from = (a.cps || []).map(cp => String.fromCodePoint(cp)).join('');
        return '<button class="gcell alt" data-gid="' + a.gid + '" data-cp="' + ((a.cps && a.cps[0]) || '') + '" data-tag="' + tag + '" data-from="' + esc(from) + '" title="' + esc((FEATURE_LABELS[tag] || tag) + (from ? ' · ' + from : '')) + '">' + glyphSVG(g, 'gsvg', altFrame) + '</button>';
      }).join('');
      return '<div class="galt-group"><div class="galt-head">' + esc(FEATURE_LABELS[tag] || tag) + ' <b>' + groups[tag].length + '</b></div><div class="ggrid alts">' + items + '</div></div>';
    }).join('');
  }

  body.innerHTML =
    '<section class="gsec"><h3>תווים <b>' + data.cmap.length + '</b></h3><div class="ggrid">' + cells + '</div></section>' +
    '<section class="gsec"><h3>חלופות וליגטורות <b>' + data.alt.length + '</b></h3>' + altHTML + '</section>';
}
function showGlyphZoom(btn) {
  const data = gcache.get(state.glyphFace);
  if (!data) return;
  const gid = Number(btn.getAttribute('data-gid'));
  const cp = Number(btn.getAttribute('data-cp') || 0);
  const tag = btn.getAttribute('data-tag') || '';
  const from = btn.getAttribute('data-from') || '';
  const g = data.paths[gid];
  if (!g) return;
  const z = $('#gZoom');
  z.hidden = false;
  z.innerHTML = '<div class="gzoom-box">' +
    '<button class="gzoom-x" data-gz="close" aria-label="סגירה">×</button>' +
    '<div class="gzoom-glyph">' + glyphSVG(g, 'gbig', frameFor([g], (gcache.get(state.glyphFace) || {}).frame)) + '</div>' +
    '<div class="gzoom-info">' + (cp ? cpLabel(cp) : '') + (tag ? ' · ' + esc(FEATURE_LABELS[tag] || tag) : '') + (from ? ' · ' + esc(from) : '') + '</div>' +
    '<div class="gzoom-acts">' +
      (from && from.length > 1
        ? '<button class="btn sm primary" data-gz="copytext" data-text="' + esc(from) + '">העתקת הצירוף</button>'
        : (cp ? '<button class="btn sm primary" data-gz="copy" data-copy="' + cp + '">העתקת התו</button>' : '')) +
      (from && from.length > 1 && cp ? '<button class="btn sm" data-gz="copy" data-copy="' + cp + '">העתקת התו הראשון</button>' : '') +
    '</div></div>';
}

/* ---------- glyph screen wiring ---------- */
function copyText(t) {
  if (!t) return;
  const done = () => toast('הועתק');
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(t).then(done).catch(() => fallbackCopy(t, done));
  } else fallbackCopy(t, done);
}
function fallbackCopy(t, done) {
  const ta = document.createElement('textarea');
  ta.value = t;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); done(); } catch (e) {}
  ta.remove();
}
function wireGlyphScreen() {
  const screen = $('#gscreen');
  if (!screen) return;
  $('#gBack').addEventListener('click', closeGlyphs);
  $('#gText').addEventListener('input', applyGlyphPreview);
  $('#gSize').addEventListener('input', applyGlyphPreview);
  $('#gStyles').addEventListener('click', e => {
    const b = e.target.closest('[data-gface]');
    if (!b) return;
    const ps = b.getAttribute('data-gface');
    const f = state.byKey.get(state.glyphKey);
    if (!f) return;
    setActiveFace(f.key, ps);
    state.glyphFace = ps;
    $('#gStyles').querySelectorAll('.sty').forEach(el => el.classList.toggle('on', el.getAttribute('data-gface') === ps));
    applyGlyphPreview();
    loadGlyphData(ps);
  });
  $('#gMeta').addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const key = b.getAttribute('data-key');
    if (b.getAttribute('data-act') === 'like') setRating(key, 1);
    else if (b.getAttribute('data-act') === 'dislike') setRating(key, -1);
    renderGlyphScreen();
  });
  $('#gBody').addEventListener('click', e => {
    const cell = e.target.closest('.gcell');
    if (cell) showGlyphZoom(cell);
  });
  $('#gZoom').addEventListener('click', e => {
    if (e.target === $('#gZoom')) { $('#gZoom').hidden = true; return; }
    const b = e.target.closest('[data-gz]');
    if (!b) return;
    const kind = b.getAttribute('data-gz');
    if (kind === 'close') { $('#gZoom').hidden = true; return; }
    if (kind === 'copy') {
      const cp = Number(b.getAttribute('data-copy'));
      copyText(String.fromCodePoint(cp));
      $('#gZoom').hidden = true;
      return;
    }
    if (kind === 'copytext') { copyText(b.getAttribute('data-text')); $('#gZoom').hidden = true; }
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (!$('#gZoom').hidden) { $('#gZoom').hidden = true; return; }
    if (!$('#gscreen').hidden) closeGlyphs();
  });
}

/* ---------- side panel ---------- */
function allCats() { return CATS.concat(state.customCats || []); }
function rebuildCatIndex() {
  for (const k in CAT_BY_ID) delete CAT_BY_ID[k];
  allCats().forEach(c => { CAT_BY_ID[c.id] = c; });
}
function tagCount(name) { return state.families.filter(f => tagsOf(f).indexOf(name) !== -1).length; }
function collCount(id) { return state.families.filter(f => collsOf(f).some(c => c.id === id)).length; }

function toggleFilter(kind, value) {
  const arr = state[kind];
  const i = arr.indexOf(value);
  if (i === -1) arr.push(value); else arr.splice(i, 1);
  renderPills();
  renderList();
  renderPanel();
}

function renderPanel() {
  const el = $('#sidePanel');
  if (!el || el.hidden) return;
  const cats = allCats().map(c => ({ id: c.id, label: c.label, color: c.color, n: catCount(c.id), on: state.cats.indexOf(c.id) !== -1 }));
  const tags = tagList().map(([name, n]) => ({ id: name, label: name, n, on: state.tags.indexOf(name) !== -1 }));
  const colls = state.collections.map(c => ({ id: c.id, label: c.name, n: collCount(c.id), on: state.colls.indexOf(c.id) !== -1 }));

  const section = (title, rows, kind, addLabel) => {
    let h = '<div class="psec"><h4>' + title + '</h4>';
    h += rows.length ? rows.map(r =>
      '<button class="prow' + (r.on ? ' on' : '') + '" data-pkind="' + kind + '" data-pval="' + esc(r.id) + '">' +
        (r.color ? '<span class="dot" style="background:' + r.color + '"></span>' : '') +
        '<span class="plabel">' + esc(r.label) + '</span><span class="pn">' + r.n + '</span></button>').join('')
      : '<div class="pempty">אין עדיין</div>';
    if (addLabel) h += '<input class="pop-input padd" data-padd="' + kind + '" placeholder="' + addLabel + '">';
    h += '</div>';
    return h;
  };

  el.innerHTML =
    '<div class="phead"><b>ניהול</b><button class="pclose" id="panelClose" aria-label="סגירה">×</button></div>' +
    '<div class="pbody">' +
      section('קטגוריות', cats, 'cats', 'קטגוריה חדשה + Enter') +
      section('תגיות', tags, 'tags', 'תגית חדשה + Enter') +
      section('אוספים', colls, 'colls', 'אוסף חדש + Enter') +
    '</div>';
}

function openPanel() {
  const el = $('#sidePanel');
  el.hidden = false;
  document.querySelector('.app').classList.add('docked');
  document.body.classList.add('panel-open');
  $('#panelBtn').classList.add('on');
  renderPanel();
}
function closePanel() {
  const el = $('#sidePanel');
  if (el) el.hidden = true;
  document.querySelector('.app').classList.remove('docked');
  document.body.classList.remove('panel-open');
  $('#panelBtn').classList.remove('on');
}

function addPanelValue(kind, value) {
  const v = String(value || '').trim();
  if (!v) return;
  if (kind === 'cats') {
    const id = 'x-' + v.replace(/\s+/g, '-').toLowerCase();
    if (allCats().some(c => c.id === id || c.label === v)) return;
    state.customCats.push({ id, label: v, color: '#ffe000', light: '#a88900' });
    rebuildCatIndex();
    scheduleSave();
  } else if (kind === 'tags') {
    if (tagList().some(([n]) => n === v)) return;
    state.tags.push(v);
    renderPills();
    renderList();
  } else if (kind === 'colls') {
    state.collections.push({ id: 'c' + Date.now().toString(36), name: v, keys: [] });
    scheduleSave();
  }
  renderPanel();
}

function wirePanel() {
  const btn = $('#panelBtn');
  if (!btn) return;
  btn.addEventListener('click', () => {
    const el = $('#sidePanel');
    if (el.hidden) openPanel(); else closePanel();
  });
  $('#sidePanel').addEventListener('click', e => {
    if (e.target.closest('#panelClose')) { closePanel(); return; }
    const row = e.target.closest('[data-pkind]');
    if (row) { toggleFilter(row.getAttribute('data-pkind'), row.getAttribute('data-pval')); return; }
  });
  $('#sidePanel').addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    const input = e.target.closest('[data-padd]');
    if (!input) return;
    addPanelValue(input.getAttribute('data-padd'), input.value);
    input.value = '';
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !$('#sidePanel').hidden && $('#gscreen').hidden) closePanel();
  });
}
