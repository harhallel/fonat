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
  { id: 'body',       label: 'טקסט רץ',     color: '#9ad1ff', light: '#2f6f9e' },
  { id: 'headings',   label: 'כותרות',      color: '#c3dd7e', light: '#7a8f2a' },
  { id: 'unknown',    label: 'לא מסווג',    color: '#9aa0aa', light: '#6d7480' }
];
const CAT_BY_ID = {};
CATS.forEach(c => { CAT_BY_ID[c.id] = c; });

/* "תצוגה" was merged into "כותרות". Manual assignments saved under the removed id move
   across, so a font that sat in it never falls back to unclassified. */
const MERGED_CATS = { display: 'headings' };
/* a font is unclassified only while nothing else applies: the moment it carries a real
   category the "unknown" entry goes, so it leaves לא מסווג in the counts and the filter too. */
function cleanCats(v) {
  if (typeof v === 'string') return MERGED_CATS[v] || v;
  if (!Array.isArray(v)) return v;
  const out = [];
  for (const id of v) {
    const to = MERGED_CATS[id] || id;
    if (to && out.indexOf(to) === -1) out.push(to);
  }
  if (out.length > 1) {
    const i = out.indexOf('unknown');
    if (i !== -1) out.splice(i, 1);
  }
  return out;
}

const SCRIPTS = [
  { id: 'he', label: 'עברית' }, { id: 'latin', label: 'לטינית' },
  { id: 'cyrillic', label: 'קירילית' }, { id: 'greek', label: 'יוונית' },
  { id: 'arabic', label: 'ערבית' }, { id: 'cjk', label: 'סינית ויפנית' }
];
const SCRIPT_LABEL = {};
SCRIPTS.forEach(s => { SCRIPT_LABEL[s.id] = s.label; });

const PANGS = {
  he: 'דג סקרן שט לו בים זך, אך לפתע פגש חבורה נחמדה שצצה כך',
  en: 'The quick brown fox jumps over the lazy dog',
  mix: 'אבגדהוזחטיכךלמםנןסעפףצץקרשת · ABC abc 123'
};
/* the sample sentence was the short version until 0.8.4; a saved preview that is still the
   old one moves with it, so an existing install shows the new sentence too */
const OLD_PANG = 'דג סקרן שט בים מאוכזב ולפתע מצא חברה';
const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5l5 5L20 6.5"/></svg>';

const state = {
  families: [], byKey: new Map(), faceByPs: new Map(),
  query: '', cats: [], langs: [], foundries: [], tags: [], colls: [],
  contains: { niqqud: false, taamim: false, digits: false, symbols: false },
  /* how the selections inside one filter combine: two categories are 'or' until the small
     switch in that filter's menu says 'and'. between different filters it is always 'and'. */
  facetMode: { cats: 'or', langs: 'or', foundries: 'or', tags: 'or', colls: 'or' },
  autoClassify: true, clsAsked: false,
  rateSort: false, hideDisliked: false, knownKeys: null, newKeys: [],
  favView: false, viewedView: false,
  dir: 'asc',
  preview: PANGS.he, size: 32,
  favorites: [], customCats: [], ratings: {}, overrides: {}, tagsByFamily: {}, tagNames: [], collections: [], viewed: {}, exclusions: { cats: [], langs: [], foundries: [], tags: [], colls: [] },
  foundryByFamily: {}, adobeNo: false, onboarded: false, seenVersion: '', appVersion: '',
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
    favorites: state.favorites, customCats: state.customCats, ratings: state.ratings, overrides: state.overrides, tags: state.tagsByFamily, tagNames: state.tagNames,
    collections: state.collections, viewed: state.viewed, exclusions: state.exclusions, foundries: state.foundryByFamily || {},
    adobeNo: state.adobeNo, onboarded: state.onboarded, seenVersion: state.seenVersion,
    facetMode: state.facetMode, autoClassify: state.autoClassify, clsAsked: state.clsAsked,
  };
}
function applyTheme() {
  document.documentElement.dataset.theme = state.theme === 'light' ? 'light' : 'dark';
  /* the window buttons are part of the header, so they change with the paper */
  try { window.gopniya.setTheme(state.theme); } catch (e) {}
}
/* the paper flips from either screen: the list and the single-font view share it */
function toggleTheme() {
  state.theme = state.theme === 'light' ? 'dark' : 'light';
  applyTheme();
  /* the tour is a picture of the app, so it follows the paper too, and it comes first:
     nothing below should be able to stop it */
  if (!$('#onboard').hidden) renderObStep();
  renderList(); renderPills();
  $$('.row-pv .pv', listEl).slice(0, 30).forEach(hydrate);
  if (!$('#sidePanel').hidden) renderPanel();
  if (!$('#gscreen').hidden && state.glyphKey) applyGlyphPreview();
  scheduleSave();
}
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { try { window.gopniya.setState(serialize()); } catch (e) {} }, 350);
}
function applySaved(s) {
  if (!s) return;
  if (typeof s.preview === 'string' && s.preview.trim()) state.preview = s.preview === OLD_PANG ? PANGS.he : s.preview;
  if (typeof s.size === 'number' && s.size >= 18 && s.size <= 64) state.size = s.size;
  if (s.dir === 'desc') state.dir = 'desc';
  if (s.theme === 'light' || s.theme === 'dark') state.theme = s.theme;
  if (s.rateSort === true) state.rateSort = true;
  if (Array.isArray(s.knownKeys)) state.knownKeys = s.knownKeys;
  if (s.hideDisliked === true) state.hideDisliked = true;
  if (Array.isArray(s.favorites)) state.favorites = s.favorites.filter(x => typeof x === 'string');
  if (Array.isArray(s.customCats)) { state.customCats = s.customCats.filter(c => c && c.id && c.label && !MERGED_CATS[c.id]); rebuildCatIndex(); }
  if (s.ratings && typeof s.ratings === 'object') state.ratings = s.ratings;
  else if (Array.isArray(s.favorites)) { for (const k of state.favorites) state.ratings[k] = 1; }
  if (s.overrides && typeof s.overrides === 'object') {
    const ov = {};
    for (const k in s.overrides) ov[k] = cleanCats(s.overrides[k]);
    state.overrides = ov;
  }
  if (s.tags && typeof s.tags === 'object') state.tagsByFamily = s.tags;
  if (s.adobeNo === true) state.adobeNo = true;
  const EXK = ['cats', 'langs', 'foundries', 'tags', 'colls'];
  if (s.exclusions && typeof s.exclusions === 'object') {
    EXK.forEach(k => { if (Array.isArray(s.exclusions[k])) state.exclusions[k] = s.exclusions[k].filter(x => typeof x === 'string'); });
  } else if (Array.isArray(s.exTags)) {
    state.exclusions.tags = s.exTags.filter(x => typeof x === 'string');
  }
  /* the tag list is its own thing: a tag stays available after the last font stops using
     it, so unticking one does not throw the name away. older saves only have the per-font
     map, so their names are lifted into the list on load. */
  if (Array.isArray(s.tagNames)) state.tagNames = s.tagNames.filter(x => typeof x === 'string');
  for (const k in state.tagsByFamily) (state.tagsByFamily[k] || []).forEach(t => {
    if (state.tagNames.indexOf(t) === -1) state.tagNames.push(t);
  });
  if (Array.isArray(s.collections)) state.collections = s.collections.filter(c => c && c.id && c.name);
  if (s.viewed && typeof s.viewed === 'object') state.viewed = s.viewed;
  if (s.foundries && typeof s.foundries === 'object') state.foundryByFamily = s.foundries;
  /* the tour is gated on one thing only: has this person seen it. anyone upgrading from a
     version that had no tour gets it once, and can skip it. */
  if (typeof s.onboarded === 'boolean') state.onboarded = s.onboarded;
  if (typeof s.seenVersion === 'string') state.seenVersion = s.seenVersion;
  if (s.facetMode && typeof s.facetMode === 'object') {
    for (const k of ['cats', 'langs', 'foundries', 'tags', 'colls']) {
      if (s.facetMode[k] === 'and' || s.facetMode[k] === 'or') state.facetMode[k] = s.facetMode[k];
    }
  }
  /* an install that predates the question keeps the classification it has been using */
  if (s.autoClassify === false) state.autoClassify = false;
  if (s.clsAsked === true) state.clsAsked = true;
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
/* a font with no letters for the language being previewed must never be drawn in a
   fallback face: it shows a sample it can really set, plus a small badge in the UI font. */
const pvLang = (text) => (hasHebrew(text) ? 'he' : 'latin');
function pvMissing(f, text) {
  if (!f) return null;
  if (pvLang(text) === 'he') return f.he ? null : 'he';
  return f.latin ? null : 'latin';
}
/* a symbol font maps the Latin codepoints to pictures, so "Aa" would come out as marks.
   such a font gets no sample at all, only the badge. */
const isPict = (f) => !!f.pict || /symbol|dingbat|wingding|webding|emoticon|ornament|icon/i.test(f.name || '');
/* what the font itself can set for this preview */
function pvCell(f, text) {
  const miss = pvMissing(f, text);
  if (!miss) return pvHTML(text, f.he);
  return miss === 'he' ? (f.latin && !isPict(f) ? 'Aa Bb Cc 123' : '') : (f.he && !isPict(f) ? 'אבגדהוזחט' : '');
}
/* the badge sits beside the sample, in the interface font, never inside the font face */
function pvTag(f, text) {
  const miss = pvMissing(f, text);
  if (!miss) return '';
  return '<span class="pv-tag">' + (miss === 'he' ? 'לא תומך בעברית' : 'לא תומך באנגלית') + '</span>';
}
function pvLine(f, text) {
  const miss = pvMissing(f, text);
  return '<span class="pv' + (miss ? ' miss' : '') + '" data-ps="' + esc(f.active) + '">' + pvCell(f, text) + '</span>' + pvTag(f, text);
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
  const out = f.category ? [MERGED_CATS[f.category] || f.category] : ['unknown'];
  const g = guessCat(f);
  if (g && out.indexOf(g) === -1) out.push(g);
  return out;
}
/* a category set by hand wins; otherwise the classifier's answer, unless the person turned
   the classifier off, in which case the font is simply unclassified until they say otherwise */
function catsOf(f) {
  const o = cleanCats(state.overrides[f.key]);
  const auto = state.autoClassify === false ? ['unknown'] : autoCats(f);
  if (Array.isArray(o)) return o.length ? o : auto;
  if (typeof o === 'string' && o) return [o];
  return auto;
}
const isGuess = (f, id) => state.autoClassify !== false && !state.overrides[f.key] && f.category !== id && guessCat(f) === id;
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
  document.body.classList.remove('pop-open');
}
/* while a menu is open the bar stops being a window-drag area, so a click anywhere on it
   reaches the page and closes the menu instead of being swallowed by the system */
function markPopOpen() { document.body.classList.add('pop-open'); }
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
  /* the menu hangs from its own button. it may overlap the preview row and the list:
     a press anywhere outside closes it, so nothing is trapped underneath. */
  let top = r.bottom + 6;
  if (top + h > window.innerHeight - 12) top = Math.max(12, r.top - h - 6);
  /* never hang a menu off the screen, whatever the anchor did */
  top = Math.max(8, Math.min(top, window.innerHeight - h - 8));
  el.style.left = left + 'px';
  el.style.top = top + 'px';
  popEl = el;
  popAnchor = anchor;
  markPopOpen();
  return el;
}
/* any press outside the menu closes it, whatever element it lands on and whatever that
   element does with its own handlers, so the close runs in the capture phase */
function outsidePop(e) {
  if (!popEl) return;
  const t = e.target;
  if (popEl.contains(t)) return;
  if (popAnchor && popAnchor.contains(t)) return;
  closePop();
}
['pointerdown', 'mousedown', 'click'].forEach(ev => window.addEventListener(ev, outsidePop, true));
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
  for (const t of state.tagNames) if (!m.has(t)) m.set(t, 0);
  for (const k in state.tagsByFamily) (state.tagsByFamily[k] || []).forEach(t => m.set(t, (m.get(t) || 0) + 1));
  return Array.from(m.entries()).sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]), 'he'));
}

/* ---------- faces ---------- */
let faceSeq = 0, faceBytes = 0;
const FACE_BUDGET = 240 * 1024 * 1024;
/* a scroll pass touched 102 faces, and 60 meant the list reloaded a face it had just dropped
   as soon as someone scrolled back up; the cache now holds a full pass and a half */
const FACE_MAX = 140;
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
/* a face that a row on screen is wearing is not a candidate: dropping it is what made the
   preview flip back to the fallback font mid-scroll */
function faceInUse(id) { return !!document.querySelector('[data-face="' + id + '"]'); }
function trimFaces() {
  if (faceBytes <= FACE_BUDGET && faceCache.size <= FACE_MAX) return;
  for (const key of Array.from(faceCache.keys())) {
    if (faceBytes <= FACE_BUDGET && faceCache.size <= FACE_MAX) break;
    if (faceCache.size <= 1) break;
    const v = faceCache.get(key);
    if (!v || faceInUse(v.id)) continue;
    dropFace(key);
  }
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
/* ---------- Hebrew search ----------
   A font's name is Latin, but people type it in Hebrew. Each name is reduced to a
   consonant skeleton through ambiguity classes, so אסיסטנט and Assistant land on the
   same string, and a font's own Hebrew name from its name table is matched directly. */
const HE_CLASS = {
  'א': '', 'ה': '', 'ע': '', 'י': '', 'ו': 'V',
  'ב': 'B', 'ג': 'G', 'ד': 'D', 'ז': 'Z', 'ח': 'X', 'ט': 'T', 'כ': 'K', 'ך': 'K',
  'ל': 'L', 'מ': 'M', 'ם': 'M', 'נ': 'N', 'ן': 'N', 'ס': 'S', 'פ': 'P', 'ף': 'P',
  'צ': 'C', 'ץ': 'C', 'ק': 'K', 'ר': 'R', 'ש': 'S', 'ת': 'T'
};
const LAT_DIGRAPHS = [['sh', 'S'], ['ch', 'X'], ['tz', 'C'], ['ts', 'C'], ['th', 'T'],
  ['ph', 'P'], ['kh', 'K'], ['zh', 'Z'], ['ck', 'K'], ['qu', 'K'], ['sch', 'S']];
const LAT_CLASS = {
  'b': 'B', 'd': 'D', 'f': 'P', 'g': 'G', 'j': 'Z', 'k': 'K', 'l': 'L', 'm': 'M',
  'n': 'N', 'p': 'P', 'q': 'K', 'r': 'R', 's': 'S', 't': 'T', 'v': 'V', 'w': 'V',
  'x': 'X', 'z': 'Z', 'c': 'K'
};
const collapse = (s) => s.replace(/(.)\1+/g, '$1');
function heSkeleton(str) {
  let out = '';
  for (const ch of String(str)) {
    if (HE_CLASS[ch] !== undefined) out += HE_CLASS[ch];
    else if (LAT_CLASS[ch]) out += LAT_CLASS[ch];
    else if (/[a-z]/.test(ch)) out += '';
  }
  return collapse(out);
}
function latSkeleton(str) {
  const t = String(str).toLowerCase();
  let out = '';
  for (let i = 0; i < t.length;) {
    const two = t.slice(i, i + 2), three = t.slice(i, i + 3);
    const d3 = LAT_DIGRAPHS.find(([g]) => g.length === 3 && three === g);
    const d2 = LAT_DIGRAPHS.find(([g]) => g.length === 2 && two === g);
    if (d3) { out += d3[1]; i += 3; continue; }
    if (d2) { out += d2[1]; i += 2; continue; }
    const ch = t[i];
    if (ch === 'c') { out += /[eiy]/.test(t[i + 1] || '') ? 'S' : 'K'; i++; continue; }
    out += LAT_CLASS[ch] || '';
    i++;
  }
  return collapse(out);
}
/* a vav can be a consonant or a vowel carrier, so both readings are tried */
const skelVariants = (sk) => Array.from(new Set([sk, sk.replace(/V/g, '')])).filter(x => x.length > 1);
const tidy = (str) => String(str).toLowerCase().replace(/[\s\-_.,'’]/g, '');
function heKeys(f) {
  if (f._heKeys) return f._heKeys;
  const heNames = [];
  const latinNames = [f.name].concat(f.faces.map(x => x.full || ''));
  for (const face of f.faces) {
    for (const t of (face.localized || [])) {
      if (/[\u0590-\u05FF]/.test(t)) heNames.push(t);
    }
  }
  /* every word of every name, reduced to its consonant skeleton: matching word against
     word is what keeps נוטו on the Noto families and בננה off the list entirely */
  const words = new Set();
  const first = new Set();
  const joined = new Set();
  const collect = (name, fn) => {
    const parts = String(name).split(/[\s\-_.,'’]+/).filter(Boolean);
    let all = '';
    parts.forEach((w, i) => {
      const base = fn(w) || '';
      [base, base.replace(/V/g, '')].filter(Boolean).forEach(k => {
        words.add(k);
        if (i === 0) first.add(k);
      });
      all += base;
    });
    if (all) { joined.add(all); joined.add(all.replace(/V/g, '')); }
  };
  heNames.forEach(n => collect(n, heSkeleton));
  latinNames.filter(Boolean).forEach(n => collect(n, latSkeleton));
  f._heKeys = {
    he: heNames.map(tidy),
    latin: latinNames.filter(Boolean).map(tidy),
    words: Array.from(words),
    first: Array.from(first),
    joined: Array.from(joined).filter(x => x.length > 1)
  };
  return f._heKeys;
}
const isHebrewQuery = (q) => /[\u0590-\u05FF]/.test(q);
/* Hebrew names that English spells by sound and not by letter: דוד is David, not Dud */
const HE_ALIASES = {
  'דוד': ['david'], 'משה': ['moses'], 'אברהם': ['abraham'], 'שלמה': ['solomon'],
  'יוסף': ['joseph'], 'יצחק': ['isaac'], 'יעקב': ['jacob'], 'שמואל': ['samuel'],
  'דניאל': ['daniel'], 'אליהו': ['elijah'], 'אלישע': ['elisha'], 'ישעיהו': ['isaiah'],
  'ירמיהו': ['jeremiah'], 'יחזקאל': ['ezekiel'], 'הושע': ['hosea'], 'יונה': ['jonah'],
  'נחום': ['nahum'], 'חבקוק': ['habakkuk'], 'צפניה': ['zephaniah'], 'חגי': ['haggai'],
  'זכריה': ['zechariah'], 'מלאכי': ['malachi'], 'איוב': ['job'], 'רות': ['ruth'],
  'אסתר': ['esther'], 'עזרא': ['ezra'], 'נחמיה': ['nehemiah'], 'יהושע': ['joshua'],
  'בראשית': ['genesis'], 'שמות': ['exodus'], 'ויקרא': ['leviticus'], 'במדבר': ['numbers'],
  'דברים': ['deuteronomy'], 'תהלים': ['psalms'], 'משלי': ['proverbs'], 'קהלת': ['ecclesiastes'],
  'איכה': ['lamentations'], 'שיר השירים': ['song of songs'], 'דברי הימים': ['chronicles'],
  'ישעיה': ['isaiah'], 'ירמיה': ['jeremiah'], 'מכבי': ['maccabee'], 'חשמונאים': ['hasmonean']
};
/* a query word that is one of those names also counts as its English spellings */
function aliasQueries(q) {
  const parts = String(q).split(/\s+/).filter(Boolean);
  let variants = [parts];
  parts.forEach((w, i) => {
    const al = HE_ALIASES[normName(w)];
    if (!al) return;
    const next = [];
    variants.forEach(v => al.forEach(a => { const c = v.slice(); c[i] = a; next.push(c); }));
    variants = variants.concat(next).slice(0, 8);
  });
  return variants.map(v => v.join(' '));
}
const skelAny = (str, fn) => Array.from(new Set([fn(str), fn(str).replace(/V/g, '')])).filter(Boolean);
function heScore(f, q) {
  const k = heKeys(f);
  const qn = tidy(q);
  if (!qn) return 0;
  const alts = aliasQueries(q).filter(x => x !== q);
  if (alts.length) {
    const best = Math.max(0, ...alts.map(a => {
      const an = tidy(a);
      if (!an) return 0;
      if (k.latin.some(l => l === an)) return 5;
      if (k.latin.some(l => l.indexOf(an) !== -1)) return 4;
      return 0;
    }));
    if (best) return best;
  }
  if (k.he.indexOf(qn) !== -1 || k.latin.indexOf(qn) !== -1) return 5;
  if (k.he.some(h => h.indexOf(qn) !== -1) || k.latin.some(l => l.indexOf(qn) !== -1)) return 4;
  const parts = String(q).split(/\s+/).map(x => x.trim()).filter(Boolean);
  if (!parts.length) return 0;
  /* the query may be split where the name is not (דז׳ה וו against DejaVu) */
  const whole = skelAny(parts.join(''), heSkeleton);
  if (whole.some(v => k.joined.indexOf(v) !== -1)) return 3;
  if (whole.some(v => v.length >= 3 && k.joined.some(j => j.indexOf(v) === 0))) return 3;
  let loose = 0;
  let firstWord = false;
  for (let i = 0; i < parts.length; i++) {
    const vars = skelAny(parts[i], heSkeleton);
    if (!vars.length) return 0;
    if (vars.some(v => k.words.indexOf(v) !== -1)) {
      if (i === 0 && vars.some(v => k.first.indexOf(v) !== -1)) firstWord = true;
      continue;
    }
    if (vars.some(v => v.length >= 3 && k.words.some(w => w.indexOf(v) === 0))) { loose++; continue; }
    return 0;
  }
  if (loose) return 1;
  if (firstWord) return 3;
  return 2;
}
/* the same idea for one name on its own: foundry names, list searches */
const normName = (s) => String(s).toLowerCase().replace(/[\s\-_.,'’\"]/g, '');
const skelOf = (w) => (/[\u0590-\u05FF]/.test(w) ? heSkeleton(w) : latSkeleton(w));
function phoneticScore(name, q) {
  const parts = String(q).split(/\s+/).filter(Boolean);
  if (!parts.length) return 0;
  const words = new Set(), first = new Set();
  let all = '';
  String(name).split(/[\s\-_.,'’]+/).filter(Boolean).forEach((w, i) => {
    const base = skelOf(w) || '';
    [base, base.replace(/V/g, '')].filter(Boolean).forEach(k => { words.add(k); if (i === 0) first.add(k); });
    all += base;
  });
  const joined = [all, all.replace(/V/g, '')].filter(x => x.length > 1);
  const whole = skelAny(parts.join(''), heSkeleton);
  if (whole.some(v => joined.indexOf(v) !== -1)) return 3;
  if (whole.some(v => v.length >= 3 && joined.some(j => j.indexOf(v) === 0))) return 3;
  let loose = 0, firstWord = false;
  for (let i = 0; i < parts.length; i++) {
    const vars = skelAny(parts[i], skelOf);
    if (!vars.length) return 0;
    if (vars.some(v => words.has(v))) {
      if (i === 0 && vars.some(v => first.has(v))) firstWord = true;
      continue;
    }
    if (vars.some(v => v.length >= 3 && Array.from(words).some(w => w.indexOf(v) === 0))) { loose++; continue; }
    return 0;
  }
  if (loose) return 1;
  return firstWord ? 3 : 2;
}
function nameScore(name, q) {
  const n = normName(name), qn = normName(q);
  if (!n || !qn) return 0;
  if (n === qn) return 5;
  if (n.indexOf(qn) !== -1) return 4;
  if (!isHebrewQuery(q)) return 0;
  const alts = aliasQueries(q).filter(x => x !== q);
  for (const a of alts) {
    const an = normName(a);
    if (an && n.indexOf(an) !== -1) return 4;
  }
  return phoneticScore(name, q);
}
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
    if (!hit && isHebrewQuery(q)) hit = heScore(f, state.query) > 0;
    if (!hit) return false;
  }
  if (state.hideDisliked && state.ratings[f.key] === -1) return false;
  const facets = [];
  /* the וגם/או switch applies inside one filter as well as between filters: two categories
     chosen in או give either one, in וגם only a family that sits in both */
  const within = (kind, hits) => ((state.facetMode || {})[kind] === 'and' ? hits.every(Boolean) : hits.some(Boolean));
  if (state.cats.length) { const fc = catsOf(f); facets.push(within('cats', state.cats.map(c => fc.indexOf(c) !== -1))); }
  if (state.langs.length) facets.push(within('langs', state.langs.map(l => f.scripts.indexOf(l) !== -1)));
  if (state.foundries.length) facets.push(within('foundries', state.foundries.map(x => foundryOf(f) === x)));
  if (state.tags.length) { const t = tagsOf(f); facets.push(within('tags', state.tags.map(x => x === ADOBE_TAG ? f.source === 'adobe' : t.indexOf(x) !== -1))); }
  /* values switched to exclusion (right click) take their fonts out, whatever the switch says */
  const ex = state.exclusions || {};
  if ((ex.cats || []).length) { const fc = catsOf(f); if (ex.cats.some(x => fc.indexOf(x) !== -1)) return false; }
  if ((ex.langs || []).length && ex.langs.some(x => f.scripts.indexOf(x) !== -1)) return false;
  if ((ex.foundries || []).length && ex.foundries.some(x => foundryOf(f) === x)) return false;
  if ((ex.tags || []).length) { const t = tagsOf(f); if (ex.tags.some(x => x === ADOBE_TAG ? f.source === 'adobe' : t.indexOf(x) !== -1)) return false; }
  if ((ex.colls || []).length) { const c = collsOf(f).map(x => x.id); if (ex.colls.some(x => c.indexOf(x) !== -1)) return false; }
  if (state.colls.length) { const c = collsOf(f).map(x => x.id); facets.push(within('colls', state.colls.map(x => c.indexOf(x) !== -1))); }
  for (const c of CONTAINS) if (state.contains[c.id] && !hasFeature(f, c.id)) return false;
  if (state.favView) facets.push(isFav(f.key));
  if (state.viewedView) facets.push(!!state.viewed[f.key]);
  if (!facets.length) return true;
  /* two different filters always narrow each other: a category and a tag mean both */
  return facets.every(Boolean);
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
    const q = state.query.trim();
    if (q && isHebrewQuery(q)) {
      out.sort((a, b) => (heScore(b, q) - heScore(a, q)) ||
        k * a.name.localeCompare(b.name, 'he', { numeric: true, sensitivity: 'base' }));
    } else {
      out.sort((a, b) => k * a.name.localeCompare(b.name, 'he', { numeric: true, sensitivity: 'base' }));
    }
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
      '<div class="ncard-pv">' + pvLine(f, newSample()) + '</div>' +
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
  const all = list.map(id => catLabel(id) + (isGuess(f, id) ? ' (אוטומטי)' : '')).join(', ');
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
/* every foundry name already in use, so a second spelling cannot be born */
function knownFoundryNames() {
  const set = new Set();
  foundryList().forEach(([name]) => set.add(name));
  Object.keys(state.foundryByFamily || {}).forEach(k => { const v = state.foundryByFamily[k]; if (v) set.add(v); });
  return Array.from(set).filter(Boolean).sort((a, b) => a.localeCompare(b, 'he'));
}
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
  const tg = tagsOf(f);
  tg.slice(0, 2).forEach(t => out.push('<span class="chip tag' + (excludedIn('tags', t) ? ' ex' : '') + '" data-tag="' + esc(t) + '" title="' + (excludedIn('tags', t) ? 'מוחרג, קליק ימני לביטול' : 'קליק ימני להחרגה') + '">' + esc(t) + '</span>'));
  if (tg.length > 2) out.push('<span class="chip tag" title="' + esc(tg.slice(2).join(', ')) + '">+' + (tg.length - 2) + '</span>');
  const cl = collsOf(f);
  /* the automatic Adobe collection says the same thing as the source badge beside it, so the
     row carries one Adobe mark: the badge. other collections still show here */
  const rowColls = cl.filter(c => !(c.id === 'adobe' || isAdobeName(c.name)));
  rowColls.slice(0, 1).forEach(c => out.push('<span class="chip coll">' + esc(c.name) + '</span>'));
  if (rowColls.length > 1) out.push('<span class="chip coll" title="' + esc(rowColls.slice(1).map(c => c.name).join(', ')) + '">+' + (rowColls.length - 1) + '</span>');
  /* fixed badge columns, in a fixed order */
  const fc = faceOf(f);
  const extra = f.scripts.filter(s => s !== 'he' && s !== 'latin');
  /* the language group stays together: Hebrew, English, then the extra languages count.
     the glyph badges come after it, as one block of their own. */
  out.push('<span class="bgrp">' +
    /* where a font comes from is a mark like the others: a chip at a fixed place in the cluster,
       to the right of the language badges, so the & and en columns never move */
    (f.source === 'adobe' ? '<span class="chip src" title="גופן מספריית Adobe Fonts">Adobe</span>' : '') +
    badgeSlot('s-he', f.he, 'תומך בעברית', 'עבר') +
    badgeSlot('s-en', f.latin, 'תומך בלטינית', 'en') +
    badgeSlot('s-more', extra.length > 0, extra.map(s => SCRIPT_LABEL[s] || s).join(', '), '+') +
    '<span class="bgrp glgrp">' +
      /* a bare mark is a speck at badge size, so the badge carries a letter wearing it */
      glyphSlot(fc, 'אָ', 'ניקוד', hasFeature(f, 'niqqud')) +
      glyphSlot(fc, 'ב֑', 'טעמי מקרא', hasFeature(f, 'taamim')) +
      glyphSlot(fc, '&', 'סימנים ופיסוק', f.symbols) +
    '</span>' +
    foundryChip(f) +
  '</span>');
  return out.join('');
}
/* families whose weight list is open: kept outside the row so a re-render does not close it.
   the value is how it opened: 'open' stays on the row's line when everything fits, 'expanded' wraps */
const openStyles = new Map();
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
      '<div class="styles' + (openStyles.has(f.key) ? ' ' + openStyles.get(f.key) : '') + '">' + stylesHTML(f) + '</div>' +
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
    '<div class="row-pv" data-act="open">' + pvLine(f, pvText()) + '</div>' +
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
/* a font can list niqqud in its character map and still draw the missing-glyph box for
   them. the ink of the mark is compared with the ink of a codepoint no font maps: same
   shape means the font has no mark, whatever the cmap says. */
function inkSig(id, ch) {
  try {
    const R = 64, pad = 2;
    const mc = document.createElement('canvas').getContext('2d');
    mc.font = R + 'px "' + id + '"';
    const m = mc.measureText(ch);
    const left = m.actualBoundingBoxLeft || 0, right = m.actualBoundingBoxRight || 0;
    const asc = m.actualBoundingBoxAscent || 0, desc = m.actualBoundingBoxDescent || 0;
    const w = Math.ceil(left + right), h = Math.ceil(asc + desc);
    if (!(w > 0 && h > 0)) return '';
    const cv = document.createElement('canvas');
    cv.width = w + pad * 2;
    cv.height = h + pad * 2;
    const g = cv.getContext('2d');
    g.font = R + 'px "' + id + '"';
    g.textBaseline = 'alphabetic';
    g.textAlign = 'left';
    g.fillStyle = '#fff';
    g.fillText(ch, pad + left, pad + asc);
    const d = g.getImageData(0, 0, cv.width, cv.height).data;
    let ink = 0, hash = 0;
    for (let i = 3; i < d.length; i += 4) { if (d[i]) { ink++; hash = (hash * 31 + d[i]) & 0x7fffffff; } }
    return cv.width + 'x' + cv.height + ':' + ink + ':' + hash;
  } catch (e) { return ''; }
}
const MISSING_CP = '\uE000';
const markCache = new Map();
async function realMark(f, which) {
  const face = faceOf(f);
  if (!face) return true;
  const key = face.ps + '|' + which;
  if (markCache.has(key)) return markCache.get(key);
  let ok = true;
  try {
    if (window.gopniya && window.gopniya.marks) {
      let res = markCache.get(face.ps);
      if (!res || typeof res !== 'object' || res.error) {
        res = await window.gopniya.marks(face.file, face.ps);
        if (!res || res.error) res = { niqqud: true, taamim: true };
        markCache.set(face.ps, res);
      }
      ok = which === 'niqqud' ? !!res.niqqud : !!res.taamim;
    }
  } catch (e) { ok = true; }
  markCache.set(key, ok);
  return ok;
}
/* only the families that claim the feature are checked, so the pass is short */
let marksRunning = false;
async function verifyMarks() {
  if (marksRunning) return;
  marksRunning = true;
  const todo = state.families.filter(f => (f.niqqud || f.taamim) && f.niqqudReal === undefined);
  let changed = false;
  for (const f of todo) {
    const nq = f.niqqud ? await realMark(f, 'niqqud') : false;
    const tm = f.taamim ? await realMark(f, 'taamim') : false;
    f.niqqudReal = nq;
    f.taamimReal = tm;
    if ((f.niqqud && !nq) || (f.taamim && !tm)) changed = true;
  }
  marksRunning = false;
  if (changed) { renderList(); }
}
function hasFeature(f, id) {
  if (id === 'niqqud') return !!f.niqqud && f.niqqudReal !== false;
  if (id === 'taamim') return !!f.taamim && f.taamimReal !== false;
  return !!f[id];
}
function fitGlyph(el, ps, fam) {
  const ch = (el.textContent || '').trim();
  if (!ch) return;
  const url = inkMask(ps, fam, ch);
  if (!url) {
    /* the font has no ink for this mark: the slot stays, the box goes, so the row shows
       nothing there instead of an empty frame or a tofu box */
    el.classList.add('noink');
    const badge = el.closest('.badge');
    if (badge) badge.classList.add('gl-empty');
    return;
  }
  el.style.setProperty('--m', 'url("' + url + '")');
  el.classList.add('mfit');
}
function hydrate(el) {
  const ps = el.getAttribute('data-ps');
  if (!ps || el.classList.contains('loaded')) return;
  /* the sample sits in the fallback font until its face is ready. For a cached face that is
     a microtask, so nothing is ever seen; for a cold one the text is dimmed instead of
     sitting there looking like the real thing, and it comes back up if the font is slow */
  if (!el.classList.contains('pending')) {
    el.classList.add('pending');
    setTimeout(() => el.classList.remove('pending'), 500);
  }
  getFace(ps).then(id => {
    if (!id) { el.classList.remove('pending'); return; }
    el.style.fontFamily = '"' + id + '"';
    el.setAttribute('data-face', id);
    el.classList.add('loaded');
    el.classList.remove('pending');
    if (el.classList.contains('gbadge')) fitGlyph(el, ps, id);
    else if (el.closest && el.closest('.row-pv')) markFade(el.closest('.row-pv').parentElement);
  });
}
function observe() {
  if (io) io.disconnect();
  io = new IntersectionObserver(entries => {
    entries.forEach(en => { if (en.isIntersecting && document.visibilityState === 'visible') hydrate(en.target); });
  }, { root: scroller, rootMargin: '300px 0px' });
  $$('.pv, .cmp-sample, .cmp-line', document).forEach(el => io.observe(el));
}
/* ---------- the list is windowed ----------
   249 rows meant 9,259 nodes painted on every frame. Only the rows around the viewport
   live in the DOM now; two spacers keep the scrollbar the same length as the full list.
   Row heights are measured as they render and remembered per family, so a row that comes
   back looks exactly as it left. */
const rowHeights = new Map();
let listItems = [];
let winRange = { start: 0, end: 0 };
let scrollTick = 0;

const DEFAULT_ROW_H = 90;
function invalidateHeights() { heightsFor = ''; }
function rowHeight(f) {
  return rowHeights.get(f.key) || DEFAULT_ROW_H;
}
/* every row is measured once per list, off-screen and without content-visibility skipping it,
   so the spacers are exact: no drifting scrollbar, no jumping view, and the bottom of the list
   is where the scrollbar says it is */
let heightsFor = '';
function ensureHeights(items) {
  const first = items.length ? items[0].key : '';
  const last = items.length ? items[items.length - 1].key : '';
  const sig = [items.length, first, last, state.size, state.preview, innerWidth, state.theme].join('|');
  if (heightsFor === sig) return;
  const probe = document.createElement('div');
  probe.className = 'list vprobe';
  probe.style.width = listEl.clientWidth + 'px';
  probe.innerHTML = items.map(rowHTML).join('');
  document.body.appendChild(probe);
  probe.querySelectorAll('.row').forEach(el => {
    const k = el.getAttribute('data-key');
    if (k) rowHeights.set(k, el.offsetHeight);
  });
  probe.remove();
  heightsFor = sig;
}
function computeWindow(items) {
  const viewH = scroller.clientHeight || 800;
  const top = Math.max(0, scroller.scrollTop - listEl.offsetTop);
  const buffer = Math.max(700, viewH);
  const from = Math.max(0, top - buffer);
  const to = top + viewH + buffer;
  let acc = 0, start = 0, end = items.length;
  for (let i = 0; i < items.length; i++) {
    const h = rowHeight(items[i]);
    if (acc + h > from) { start = i; break; }
    acc += h;
    start = i + 1;
  }
  let mid = acc, stop = items.length;
  for (let i = start; i < items.length; i++) {
    mid += rowHeight(items[i]);
    if (mid >= to) { stop = i + 1; break; }
  }
  /* the estimate for the rows above and below the window; measured rows refine it */
  let above = 0;
  for (let i = 0; i < start; i++) above += rowHeight(items[i]);
  let below = 0;
  for (let i = stop; i < items.length; i++) below += rowHeight(items[i]);
  return { start, end: stop, above, below };
}
function renderList() {
  const items = currentList();
  listItems = items;
  ensureHeights(items);
  const w = computeWindow(items);
  winRange = { start: w.start, end: w.end };
  const rows = items.slice(w.start, w.end).map(rowHTML).join('');
  listEl.innerHTML = '<div class="vpad" style="height:' + w.above + 'px"></div>' + rows +
    '<div class="vpad" style="height:' + w.below + 'px"></div>';
  rowEls.clear();
  $$('.row', listEl).forEach(el => rowEls.set(el.getAttribute('data-key'), el));
  $('#emptyLine').hidden = items.length > 0;
  observe();
  warmBand();
  markFade();
  renderCount();
  renderPills();
}
/* a sample wider than its row fades at the edge it runs off, in the direction the text
   flows. measured per row, because the same sentence fits one font and not the next */
function markFade(scope) {
  const box = scope || listEl;
  if (!box || !box.querySelectorAll) return;
  box.querySelectorAll('.row-pv').forEach(c => {
    const pv = c.querySelector('.pv');
    if (!pv) { c.classList.remove('fade-l', 'fade-r'); return; }
    const over = pv.getBoundingClientRect().width > c.clientWidth + 2;
    const heb = /[\u0590-\u05FF]/.test(pv.textContent);
    c.classList.toggle('fade-l', over && heb);
    c.classList.toggle('fade-r', over && !heb);
  });
}
/* a rebuilt band is full of fresh, unloaded samples. Waiting for the intersection observer
   means the row is already on screen when its face starts loading, which is the flash of the
   fallback font. So: everything in the viewport loads now, the rest of the band in small
   slices across the next frames, and the rows just outside it have their faces fetched
   before they are ever built */
function warmBand() {
  const view = scroller.clientHeight || 800;
  const now = [], later = [];
  rowEls.forEach(el => {
    const r = el.getBoundingClientRect();
    const onScreen = r.bottom > -60 && r.top < view + 60;
    el.querySelectorAll('.pv').forEach(pv => (onScreen ? now : later).push(pv));
  });
  now.forEach(hydrate);
  /* the whole band, in one pass: it is 15-25 rows of two samples, which is a handful of
     style writes, and slicing it across frames lost the race with the scrollbar */
  later.forEach(hydrate);
  prefetchAround(20);
}
function prefetchAround(n) {
  for (let i = winRange.end; i < Math.min(listItems.length, winRange.end + n); i++) {
    const f = listItems[i];
    if (f) getFace(f.active);
  }
  for (let i = winRange.start - 1; i >= Math.max(0, winRange.start - n); i--) {
    const f = listItems[i];
    if (f) getFace(f.active);
  }
}
/* the band is only rebuilt when the viewport comes near its edge, not on every row it passes:
   a re-render per scrolled row was ten rebuilds a second */
function bandBounds() {
  const pads = listEl.querySelectorAll('.vpad');
  const top = pads.length ? parseFloat(pads[0].style.height || '0') : 0;
  let h = 0;
  for (let i = winRange.start; i < winRange.end; i++) h += rowHeight(listItems[i]);
  return { top, bottom: top + h };
}
function onListScroll() {
  if (scrollTick) return;
  scrollTick = requestAnimationFrame(() => {
    scrollTick = 0;
    if (!listItems.length) return;
    const viewH = scroller.clientHeight || 800;
    const pos = Math.max(0, scroller.scrollTop - listEl.offsetTop);
    const b = bandBounds();
    let total = 0;
    for (let i = 0; i < listItems.length; i++) total += rowHeight(listItems[i]);
    const margin = Math.min(420, Math.round(viewH * 0.55));
    const needTop = pos - margin;
    const needBottom = pos + viewH + margin;
    const canGoUp = b.top > 1;
    const canGoDown = b.bottom < total - 1;
    if ((canGoUp && needTop < b.top) || (canGoDown && needBottom > b.bottom)) renderList();
  });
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
  if (state.tags.length) active.push('תגיות: ' + state.tags.join(' / '));
  const exActive = EX_KINDS.reduce((a, k) => a.concat(exList(k).map(x => (k === 'langs' ? SCRIPT_LABEL[x] || x : (k === 'cats' ? catLabel(x) : (k === 'colls' ? ((state.collections.find(c => c.id === x) || {}).name || x) : x))))), []);
  if (exActive.length) active.push('הכל חוץ מ: ' + exActive.join(' / '));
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
  state.exclusions = { cats: [], langs: [], foundries: [], tags: [], colls: [] };
    CONTAINS.forEach(c => { state.contains[c.id] = false; }); state.favView = false; state.viewedView = false;
    $('#q').value = '';
    renderList();
  };
}
/* ---------- view reset: sorting, filtering, sample and size only ----------
   tags, collections, favourites, ratings, categories and the theme are the user's work,
   not view state, so a reset never touches them. */
const VIEW_DEFAULTS = { preview: PANGS.he, size: 32 };
function viewDirty() {
  if (state.query.trim()) return true;
  if (state.cats.length || state.langs.length || state.foundries.length || state.tags.length || state.colls.length) return true;
  if (CONTAINS.some(c => state.contains[c.id])) return true;
  if (['cats', 'langs', 'foundries', 'tags', 'colls'].some(k => (state.facetMode || {})[k] === 'and')) return true;
  if (state.rateSort || state.hideDisliked || state.favView || state.viewedView) return true;
  if (state.dir !== 'asc') return true;
  if (state.preview !== VIEW_DEFAULTS.preview) return true;
  if (Number(state.size) !== VIEW_DEFAULTS.size) return true;
  return false;
}
function syncResetBtn() {
  const b = $('#resetView');
  if (b) b.hidden = !viewDirty();
}
function resetView() {
  state.query = '';
  state.cats = []; state.langs = []; state.foundries = []; state.tags = []; state.colls = [];
  state.exclusions = { cats: [], langs: [], foundries: [], tags: [], colls: [] };
  CONTAINS.forEach(c => { state.contains[c.id] = false; });
  for (const k of ['cats', 'langs', 'foundries', 'tags', 'colls']) state.facetMode[k] = 'or';
  state.rateSort = false; state.hideDisliked = false;
  state.favView = false; state.viewedView = false;
  state.dir = 'asc';
  state.preview = VIEW_DEFAULTS.preview;
  state.size = VIEW_DEFAULTS.size;
  const q = $('#q'); if (q) q.value = '';
  const pv = $('#previewText'); if (pv) pv.value = state.preview;
  applySize();
  refreshPreview();
  renderList();
  scheduleSave();
  syncResetBtn();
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
  $('#sortBtn').textContent = state.dir === 'asc' ? 'A–Z' : 'Z–A';
  $('#sortBtn').style.opacity = state.viewedView ? '.45' : '1';
  syncResetBtn();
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
      '<div class="pop-sug" id="fndSug" hidden></div>' +
      '<div class="pop-hint">השם נשמר לגופן הזה בלבד, ומשמש גם לסינון לפי חברה.</div>' +
      '<button class="pop-item" id="fndAuto"><span class="box"></span>חזרה לזיהוי האוטומטי' +
      (f.foundry ? ' (' + esc(f.foundry) + ')' : '') + '</button>';
    const inp = el.querySelector('#fndInput');
    setTimeout(() => { inp.focus(); inp.select(); }, 0);
    const knownFoundries = knownFoundryNames;
    const snap = (v) => {
      const n = normName(v);
      if (!n) return v;
      const exact = knownFoundries().find(x => normName(x) === n);
      if (exact) return exact;
      if (!isHebrewQuery(v)) return v;
      const best = knownFoundries()
        .map(x => ({ x, s: nameScore(x, v) }))
        .filter(o => o.s >= 2)
        .sort((a, b) => b.s - a.s || a.x.localeCompare(b.x, 'he'))[0];
      return best ? best.x : v;
    };
    const drawSug = () => {
      const box = el.querySelector('#fndSug');
      if (!box) return;
      const v = inp.value.trim();
      if (!v) { box.hidden = true; box.innerHTML = ''; return; }
      const hits = knownFoundries()
        .filter(x => x !== v)
        .map(x => ({ x, s: nameScore(x, v) }))
        .filter(o => o.s > 0)
        .sort((a, b) => b.s - a.s || a.x.localeCompare(b.x, 'he'))
        .slice(0, 5);
      if (!hits.length) { box.hidden = true; box.innerHTML = ''; return; }
      box.hidden = false;
      box.innerHTML = '<div class="pop-sug-h">קיים כבר</div>' + hits.map(o =>
        '<button class="pop-sug-i" data-sug="' + esc(o.x) + '">' + esc(o.x) + '</button>').join('');
      box.querySelectorAll('[data-sug]').forEach(btn => {
        btn.addEventListener('mousedown', ev => ev.preventDefault());
        btn.addEventListener('click', () => { inp.value = btn.getAttribute('data-sug'); save(); });
      });
    };
    inp.addEventListener('input', drawSug);
    const save = () => {
      const v = snap(inp.value.trim());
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
/* any filter that picks values can also exclude one: everything except it. right click on
   the value, right click again to bring it back. an exclusion is a filter of its own, so it
   takes fonts out whatever the and/or switch says. */
const EX_KINDS = ['cats', 'langs', 'foundries', 'tags', 'colls'];
const exList = (kind) => (state.exclusions && Array.isArray(state.exclusions[kind])) ? state.exclusions[kind] : [];
const excludedIn = (kind, v) => exList(kind).indexOf(v) !== -1;
function toggleEx(kind, v) {
  if (!v || EX_KINDS.indexOf(kind) === -1) return;
  if (!state.exclusions) state.exclusions = { cats: [], langs: [], foundries: [], tags: [], colls: [] };
  const arr = state.exclusions[kind] || (state.exclusions[kind] = []);
  const i = arr.indexOf(v);
  if (i === -1) {
    arr.push(v);
    const j = state[kind].indexOf(v);
    if (j !== -1) state[kind].splice(j, 1);
  } else arr.splice(i, 1);
  scheduleSave(); renderList(); renderPills();
}
function editPop(anchor, keys) {
  const multi = keys.length > 1;
  const f = state.byKey.get(keys[0]);
  /* recomputed on every draw, so a click shows up in the checkboxes right away */
  /* a group popover ticks a category only when every selected font has it, and a click on
     the group sets or clears it for all of them, so the tick always matches what a click does */
  const groupHas = (id) => keys.every(k => {
    const kf = state.byKey.get(k);
    return kf && catsOf(kf).indexOf(id) !== -1;
  });
  /* the family is looked up again on every draw: a rescan or a re-render swaps the
     objects in state.byKey, and a captured one would then describe an older font */
  const liveFam = () => state.byKey.get(keys[0]) || f;
  const curCatsNow = () => {
    if (!multi) return catsOf(liveFam());
    const first = state.byKey.get(keys[0]);
    if (!first) return [];
    return catsOf(first).filter(groupHas);
  };
  /* a tag or a collection ticks for a group only when every selected font has it, and a
     click sets or clears it for all of them, exactly like the categories above */
  const groupHasTag = (t) => keys.every(k => (state.tagsByFamily[k] || []).indexOf(t) !== -1);
  const curTagsNow = () => {
    if (!multi) return tagsOf(liveFam());
    const first = state.byKey.get(keys[0]);
    return first ? tagsOf(first).filter(groupHasTag) : [];
  };
  const curCollsNow = () => {
    if (!multi) return collsOf(liveFam()).map(c => c.id);
    return state.collections.filter(c => keys.every(k => c.keys.indexOf(k) !== -1)).map(c => c.id);
  };
  openPop(anchor, el => {
    const draw = () => {
      const curCats = curCatsNow();
      const curTags = curTagsNow();
      const curColls = curCollsNow();
      let h = '<div class="pop-h">' + (multi ? 'קטגוריה ל-' + keys.length + ' גופנים' : 'קטגוריה') + '</div>';
      if (!multi) {
        const lf = liveFam();
        h += '<button class="pop-item ' + (!state.overrides[lf.key] ? 'on' : '') + '" data-cat="__auto"><span class="box">' + (!state.overrides[lf.key] ? CHECK : '') + '</span>אוטומטי (' + autoCats(lf).map(catLabel).join(', ') + ')</button>';
      }
      h += allCats().filter(c => c.id !== 'unknown').map(c => '<button class="pop-item ' + (curCats.indexOf(c.id) !== -1 ? 'on' : '') + '" data-cat="' + c.id + '">' +
        '<span class="box">' + (curCats.indexOf(c.id) !== -1 ? CHECK : '') + '</span><span class="dot" style="background:' + c.color + '"></span>' + c.label +
        (!multi && isGuess(liveFam(), c.id) ? '<span class="pop-guess">ניחוש</span>' : '') + '</button>').join('');
      h += '<div class="pop-sep"></div><div class="pop-h">' + (multi ? 'תגיות ל-' + keys.length + ' גופנים' : 'תגיות') + '</div>';
      const all = tagList().map(x => x[0]);
      const opts = Array.from(new Set(all.concat(curTags)));
      h += opts.length
        ? opts.map(t => '<button class="pop-item ' + (curTags.indexOf(t) !== -1 ? 'on' : '') + '" data-tag="' + esc(t) + '"><span class="box">' + (curTags.indexOf(t) !== -1 ? CHECK : '') + '</span>' + esc(t) + '</button>').join('')
        : '<div style="padding:4px 10px 8px;font-size:12px;color:var(--ink3)">אין תגיות עדיין</div>';
      h += '<input class="pop-input" id="tagInput" placeholder="תגית חדשה + Enter">';
      h += '<div class="pop-sep"></div><div class="pop-h">' + (multi ? 'אוספים ל-' + keys.length + ' גופנים' : 'אוספים') + '</div>';
      h += state.collections.length
        ? state.collections.map(c => '<button class="pop-item ' + (curColls.indexOf(c.id) !== -1 ? 'on' : '') + '" data-coll="' + esc(c.id) + '"><span class="box">' + (curColls.indexOf(c.id) !== -1 ? CHECK : '') + '</span>' + esc(c.name) + '<span class="n">' + c.keys.length + '</span></button>').join('')
        : '<div style="padding:4px 10px 8px;font-size:12px;color:var(--ink3)">' + (multi ? 'אין אוספים. אפשר ליצור מהכפתור "אוספים" למעלה.' : 'אין אוספים. אפשר ליצור מהכפתור "אוספים" למעלה.') + '</div>';
      /* a collection made right here takes every selected font, so a bulk pick does not
         have to leave the menu to start one */
      h += '<input class="pop-input" id="collInput" placeholder="אוסף חדש + Enter">';
      /* the foundry is a typed name, not a list of values, so it gets a field of its own:
         it applies to every selected font, and a group that does not share one name shows
         "מעורב" and an empty field rather than the first font's answer */
      if (multi) {
        const names = keys.map(k => { const kf = state.byKey.get(k); return kf ? foundryOf(kf) : ''; });
        const mixed = names.some(n => n !== names[0]);
        h += '<div class="pop-sep"></div><div class="pop-h">חברה ל-' + keys.length + ' גופנים</div>';
        h += '<input class="pop-input" id="fndBulk" list="fndBulkList" placeholder="' + (mixed ? 'מעורב' : 'שם החברה') +
          '" value="' + (mixed ? '' : esc(names[0] || '')) + '" spellcheck="false">';
        h += '<datalist id="fndBulkList">' + knownFoundryNames().map(n => '<option value="' + esc(n) + '"></option>').join('') + '</datalist>';
        h += '<div class="pop-hint">השם יישמר לכל הגופנים הנבחרים. שדה ריק מחזיר אותם לזיהוי האוטומטי.</div>';
      }
      /* a redraw keeps the menu's scroll, so a click on an item further down does not
         throw the list back to the top with the tick out of sight */
      const sc = el.scrollTop;
      el.innerHTML = h;
      el.scrollTop = sc;
    };
    draw();
    el.addEventListener('click', ev => {
      const cat = ev.target.closest('[data-cat]');
      if (cat) {
        const v = cat.getAttribute('data-cat');
        const wasOn = multi ? groupHas(v) : false;
        keys.forEach(k => {
          const kf = state.byKey.get(k);
          if (!kf) return;
          if (v === '__auto') { delete state.overrides[k]; return; }
          const cur = cleanCats(catsOf(kf).slice());
          const i = cur.indexOf(v);
          if (multi ? wasOn : i !== -1) { if (i !== -1) cur.splice(i, 1); }
          else cur.push(v);
          const done = cleanCats(cur);
          if (!done.length) delete state.overrides[k];
          else state.overrides[k] = done;
        });
        scheduleSave();
        keys.forEach(rerender);
        renderPills(); renderCount();
        if (multi) toast('הקטגוריות עודכנו ל-' + keys.length + ' גופנים');
        /* the menu is redrawn where it stands, not closed and reopened: reopening moved it
           under a fresh anchor, reset its scroll and replayed its open animation, which is
           what made a tick look like it had not registered */
        draw();
        return;
      }
      const tg = ev.target.closest('[data-tag]');
      if (tg) {
        const t = tg.getAttribute('data-tag');
        const wasOn = multi ? groupHasTag(t) : false;
        keys.forEach(k => {
          const arr = state.tagsByFamily[k] || (state.tagsByFamily[k] = []);
          const i = arr.indexOf(t);
          if (multi ? wasOn : i !== -1) { if (i !== -1) arr.splice(i, 1); }
          else if (i === -1) arr.push(t);
          if (!arr.length) delete state.tagsByFamily[k];
        });
        scheduleSave(); keys.forEach(rerender); renderPills(); renderCount(); draw();
        if (multi) toast('התגיות עודכנו ל-' + keys.length + ' גופנים');
        return;
      }
      const cl = ev.target.closest('[data-coll]');
      if (cl) {
        const id = cl.getAttribute('data-coll');
        const coll = state.collections.find(c => c.id === id);
        if (!coll) return;
        const wasOn = multi && keys.every(k => coll.keys.indexOf(k) !== -1);
        keys.forEach(k => {
          const i = coll.keys.indexOf(k);
          if (multi ? wasOn : i !== -1) { if (i !== -1) coll.keys.splice(i, 1); }
          else if (i === -1) coll.keys.push(k);
        });
        scheduleSave(); keys.forEach(rerender); renderPills(); renderCount(); draw();
        if (multi) toast('האוסף עודכן ל-' + keys.length + ' גופנים');
      }
    });
    el.addEventListener('keydown', ev => {
      if (ev.key !== 'Enter') return;
      const inp = ev.target.closest('#tagInput');
      if (!inp) return;
      const t = inp.value.trim();
      if (!t) return;
      if (state.tagNames.indexOf(t) === -1) state.tagNames.push(t);
      keys.forEach(k => {
        const arr = state.tagsByFamily[k] || (state.tagsByFamily[k] = []);
        if (arr.indexOf(t) === -1) arr.push(t);
      });
      scheduleSave(); keys.forEach(rerender); renderPills(); renderCount(); draw();
      if (multi) toast('התגית נוספה ל-' + keys.length + ' גופנים');
      const again = el.querySelector('#tagInput');
      if (again) again.focus();
    });
    el.addEventListener('keydown', ev => {
      if (ev.key !== 'Enter' || !ev.target.closest('#fndBulk')) return;
      ev.preventDefault();
      const v = ev.target.value.trim();
      if (!state.foundryByFamily) state.foundryByFamily = {};
      keys.forEach(k => {
        const kf = state.byKey.get(k);
        if (!kf) return;
        if (!v || v === (kf.foundry || '')) delete state.foundryByFamily[k];
        else state.foundryByFamily[k] = v;
      });
      scheduleSave(); keys.forEach(rerender); renderPills(); renderCount(); draw();
      toast(v ? 'החברה "' + v + '" נקבעה ל-' + keys.length + ' גופנים' : 'החברה חזרה לזיהוי האוטומטי ל-' + keys.length + ' גופנים');
    });
    el.addEventListener('keydown', ev => {
      if (ev.key !== 'Enter' || !ev.target.closest('#collInput')) return;
      const name = ev.target.value.trim();
      if (!name) return;
      const coll = { id: 'c' + Date.now().toString(36), name: name, keys: [] };
      keys.forEach(k => { if (coll.keys.indexOf(k) === -1) coll.keys.push(k); });
      state.collections.push(coll);
      scheduleSave(); draw(); renderPills(); renderPanel();
      toast(keys.length > 1 ? 'נוצר האוסף "' + name + '" עם ' + keys.length + ' גופנים' : 'נוצר האוסף "' + name + '"');
      const again2 = el.querySelector('#collInput');
      if (again2) again2.focus();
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
        '<span class="n">' + state.families.filter(f => hasFeature(f, c.id)).length + '</span></button>').join('');
      h += '<div class="pop-sep"></div><div class="pop-row"><button class="btn sm" data-clear>ניקוי</button></div>';
      /* a redraw keeps the menu's scroll, so a click on an item further down does not
         throw the list back to the top with the tick out of sight */
      const sc = el.scrollTop;
      el.innerHTML = h;
      el.scrollTop = sc;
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
      /* a redraw keeps the menu's scroll, so a click on an item further down does not
         throw the list back to the top with the tick out of sight */
      const sc = el.scrollTop;
      el.innerHTML = h;
      el.scrollTop = sc;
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
/* Adobe fonts are a source, not a tag the user writes: they live in one collection, and a
   tag named אדובי from an older profile moves its fonts here and goes away */
const ADOBE_NAMES = ['אדובי', 'adobe', 'adobe fonts', 'adobe fonts '];
const isAdobeName = (t) => ADOBE_NAMES.indexOf(String(t || '').trim().toLowerCase()) !== -1;
function adobeKeys() { return state.families.filter(f => f.source === 'adobe').map(f => f.key); }
function adobeCollection(create, name) {
  let coll = state.collections.find(c => c.id === 'adobe' || isAdobeName(c.name));
  if (!coll && create) { coll = { id: 'adobe', name: name || 'אדובי', keys: [] }; state.collections.push(coll); }
  return coll;
}
/* the collection exists because the fonts do: it is rebuilt from the scan, so a profile
   that never carried a tag named אדובי still gets it, and it survives updates */
const ADOBE_COLL_NAME = 'Adobe Fonts';
function ensureAdobeCollection() {
  if (state.adobeNo) return false;
  const keys = adobeKeys();
  if (!keys.length) return false;
  const coll = adobeCollection(true, ADOBE_COLL_NAME);
  let changed = false;
  keys.forEach(k => { if (coll.keys.indexOf(k) === -1) { coll.keys.push(k); changed = true; } });
  return changed;
}
/* a tag named Adobe or אדובי from an older profile becomes the collection, under the name
   the user gave it, with exactly its fonts, and the tag goes away */
function migrateAdobeTag() {
  const keys = [];
  let hitName = '';
  for (const k in state.tagsByFamily) {
    const arr = state.tagsByFamily[k] || [];
    const hit = arr.filter(t => isAdobeName(t) || t === ADOBE_TAG);
    if (!hit.length) continue;
    if (!hitName && hit[0] !== ADOBE_TAG) hitName = hit[0];
    keys.push(k);
    const rest = arr.filter(t => hit.indexOf(t) === -1);
    if (rest.length) state.tagsByFamily[k] = rest; else delete state.tagsByFamily[k];
  }
  state.tagNames = state.tagNames.filter(t => !isAdobeName(t) && t !== ADOBE_TAG);
  if (!keys.length) return false;
  const coll = adobeCollection(true, hitName || 'אדובי');
  keys.forEach(k => { if (coll.keys.indexOf(k) === -1) coll.keys.push(k); });
  return true;
}
function facetItems(kind) {
  if (kind === 'cats') return allCats().map(c => ({ id: c.id, label: c.label, color: c.color, n: catCount(c.id) })).sort(byLabel);
  if (kind === 'langs') return SCRIPTS.map(s => ({ id: s.id, label: s.label, color: '', n: state.families.filter(f => f.scripts.indexOf(s.id) !== -1).length })).sort(byLabel);
  if (kind === 'foundries') return foundryList().map(([name, n]) => ({ id: name, label: name, n: n })).sort(byLabel);
  if (kind === 'tags') {
    return tagList().map(([name, n]) => ({ id: name, label: name, n: n, color: '' })).sort(byLabel);
  }
  if (kind === 'colls') return state.collections.map(c => ({ id: c.id, label: c.name, n: c.keys.length, color: '' })).sort(byLabel);
  return [];
}
/* every filter that holds named things can make one right there: collections, tags, categories */
const NEW_LABEL = { colls: 'שם אוסף חדש + Enter', tags: 'תגית חדשה + Enter', cats: 'קטגוריה חדשה + Enter' };
function facetPop(anchor, kind) {
  openPop(anchor, el => {
    let q = '';
    const itemHTML = (it, cur) => '<button class="pop-item ' + (cur.indexOf(it.id) !== -1 ? 'on' : '') + (EX_KINDS.indexOf(kind) !== -1 && excludedIn(kind, it.id) ? ' ex' : '') + '" data-id="' + esc(it.id) + '">' +
      '<span class="box">' + (cur.indexOf(it.id) !== -1 ? CHECK : '') + '</span>' +
      (it.color ? '<span class="dot" style="background:' + it.color + '"></span>' : '') +
      '<span style="overflow:hidden;text-overflow:ellipsis">' + esc(it.label) + '</span>' +
      '<span class="n">' + (it.n || '') + '</span></button>';
    const drawList = () => {
      const all = facetItems(kind);
      const items = q
        ? all.filter(it => nameScore(it.label, q) > 0)
          .sort((a, b) => (isHebrewQuery(q) ? nameScore(b.label, q) - nameScore(a.label, q) : 0))
        : all;
      const cur = state[kind];
      const list = el.querySelector('.pop-list');
      if (!list) return;
      list.innerHTML = items.length
        ? items.map(it => itemHTML(it, cur)).join('')
        : '<div class="pop-empty">' + (all.length ? 'אין התאמה לחיפוש' : (kind === 'colls' ? 'עוד אין אוספים. אפשר ליצור כאן.' : 'אין מה לבחור עדיין')) + '</div>';
    };
    const draw = () => {
      /* two values inside one filter can mean either one of them or both, and the switch for
         that belongs here, next to the values it acts on, not in the toolbar */
      const modeOn = (state.facetMode || {})[kind] === 'and';
      const modeHTML = state[kind].length >= 2
        ? '<div class="pop-mode" role="group" aria-label="איך משולבים הערכים שסומנו">' +
            '<button type="button" data-fmode="or" class="' + (!modeOn ? 'on' : '') + '">או</button>' +
            '<button type="button" data-fmode="and" class="' + (modeOn ? 'on' : '') + '">וגם</button>' +
          '</div>'
        : '';
      el.innerHTML = '<div class="pop-hrow"><div class="pop-h">' + FACETS[kind].title + '</div>' + modeHTML + '</div>' +
        '<div class="pop-sw"><input class="pop-search" type="search" placeholder="חיפוש ברשימה" aria-label="חיפוש ברשימה" autocomplete="off" spellcheck="false"></div>' +
        '<div class="pop-list"></div>' +
        (NEW_LABEL[kind] ? '<div class="pop-sep"></div><input class="pop-input" id="popNew" placeholder="' + NEW_LABEL[kind] + '">' : '') +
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
      const fm = ev.target.closest('[data-fmode]');
      if (fm) {
        state.facetMode[kind] = fm.getAttribute('data-fmode');
        scheduleSave(); draw(); renderList(); renderPills();
        return;
      }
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
    el.addEventListener('contextmenu', ev => {
      if (EX_KINDS.indexOf(kind) === -1) return;
      const item = ev.target.closest('[data-id]');
      if (!item) return;
      ev.preventDefault();
      toggleEx(kind, item.getAttribute('data-id'));
      draw();
    });
    el.addEventListener('keydown', ev => {
      if (ev.key !== 'Enter' || !ev.target.closest('#popNew')) return;
      const name = ev.target.value.trim();
      if (!name) return;
      if (kind === 'colls') {
        const coll = { id: 'c' + Date.now().toString(36), name: name, keys: [] };
        state.collections.push(coll);
        toast('נוצר האוסף "' + name + '"');
      } else if (kind === 'tags') {
        if (state.tagNames.indexOf(name) === -1) state.tagNames.push(name);
        if (state.tags.indexOf(name) === -1) state.tags.push(name);
        toast('נוצרה התגית "' + name + '"');
      } else if (kind === 'cats') {
        const id = 'u' + Date.now().toString(36);
        state.customCats.push({ id: id, label: name, color: '#8ab4f8' });
        if (state.cats.indexOf(id) === -1) state.cats.push(id);
        toast('נוצרה הקטגוריה "' + name + '"');
      }
      scheduleSave(); draw(); renderList(); renderPills();
      /* a name made in a filter popover belongs in the management panel too, right away */
      if (!$('#sidePanel').hidden) renderPanel();
    });
  });
  const inp = popEl && popEl.querySelector('#popNew');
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
      '<div class="cmp-sample" data-ps="' + esc(f.active) + '">' + pvCell(f, pvText()) + pvTag(f, pvText()) + '</div>' +
      '<div class="cmp-line" data-ps="' + esc(f.active) + '">' + pvCell(f, 'אבגדהוזחט · ABC abc 123') + pvTag(f, 'אבגדהוזחט · ABC abc 123') + '</div>' +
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
  /* the windowed list follows the scrollbar */
  scroller.addEventListener('scroll', onListScroll, { passive: true });
  window.addEventListener('resize', () => { clearTimeout(window.__rzT); window.__rzT = setTimeout(renderList, 120); });
  /* nothing runs while the window is hidden: a pending save is written now, and the
     previews are re-observed when the window comes back */
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = 0; try { window.gopniya.setState(serialize()); } catch (e) {} }
      if (toastTimer) { clearTimeout(toastTimer); toastTimer = 0; }
    } else {
      observe();
      onListScroll();
    }
  });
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
  $('#list').addEventListener('contextmenu', e => {
    const chip = e.target.closest('.chip.tag[data-tag]');
    if (!chip) return;
    e.preventDefault();
    toggleEx('tags', chip.getAttribute('data-tag'));
  });
  $('#sortBtn').addEventListener('click', () => {
    if (state.viewedView) { toast('בתצוגת "נצפו לאחרונה" הסדר הוא לפי זמן הצפייה'); return; }
    state.dir = state.dir === 'asc' ? 'desc' : 'asc';
    scheduleSave(); renderList();
  });
  $('#bulkToggle').addEventListener('click', toggleBulk);
  const rv = $('#resetView');
  if (rv) rv.addEventListener('click', resetView);
  wireGlyphScreen();
  wirePanel();
  wireIntro();
  $('#themeToggle').addEventListener('click', toggleTheme);
  const gt = $('#gTheme');
  if (gt) gt.addEventListener('click', toggleTheme);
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
      /* the weights stay on the row's line while they fit; only when the row is too crowded
         do they drop to a line of their own, so the name and the badges keep their columns.
         the last chip closes it again: an expansion always has a way back */
      box.innerHTML = f.faces.map(face => '<button class="sty' + (face.ps === f.active ? ' on' : '') + '" data-act="style" data-ps="' + esc(face.ps) + '">' + esc(face.style || 'Regular') + '</button>').join('') +
        '<button class="sty less" data-act="less" title="הסתרת רשימת המשקלים">הסתר</button>';
      box.classList.add('open');
      const fits = box.scrollWidth <= box.clientWidth + 1;
      if (fits) openStyles.set(key, 'open');
      else { box.classList.remove('open'); box.classList.add('expanded'); openStyles.set(key, 'expanded'); }
      markViewed(key);
    }
    else if (name === 'less') {
      const box = row.querySelector('.styles');
      const f = state.byKey.get(key);
      openStyles.delete(key);
      box.classList.remove('expanded');
      box.classList.remove('open');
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

  /* one menu for the whole group: the three buttons that used to sit here all opened the
     same combined popover, so they became one "תיוג" button */
  $('#bulkEdit').addEventListener('click', e => { const k = bulkKeys(); if (k.length) editPop(e.currentTarget, k); });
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
    const pv = el.querySelector('.row-pv');
    if (f && pv) pv.innerHTML = pvLine(f, pvText());
    const m = el.querySelector('.meta');
    if (f && m) m.innerHTML = metaHTML(f);
    const cc = el.querySelector('.chip.edit');
    if (f && cc) cc.outerHTML = catChipHTML(f);
  });
  $$('.cmp-sample').forEach(el => {
    const f = state.byKey.get(state.compare[0] || '');
    el.innerHTML = pvCell(f, pvText());
  });
  /* the line and the badges were rebuilt, so the new nodes have no face on them yet: the
     observer is pointed at them again and hydrates the ones on screen. without this every
     row drops to the interface font the moment the sample text changes */
  observe();
  if (!$('#compare').hidden) renderCompare();
}
function applySize() {
  document.documentElement.style.setProperty('--pv', state.size + 'px');
  /* the sample size decides every row's height, so the windowed list has to measure again */
  invalidateHeights();
  if (listItems.length) renderList();
  $('#sizeVal').textContent = state.size + 'px';
  const el = $('#size');
  el.style.setProperty('--fill', ((state.size - 18) / 46 * 100) + '%');
  el.value = state.size;
  syncResetBtn();
}


/* ---------- first run and what's new ----------
   The onboarding screens are the app's own screenshots: real ones, taken from the app
   itself, so nothing here is a mock-up. WHATS_NEW is the only thing to edit per release:
   three lines and a link, keyed by the version they belong to. */
const ONBOARD = [
  /* the welcome screen is drawn by the markup itself: no step number, no bottom strip */
  { welcome: true },
  { img: 'assets/onboard-2.jpg', imgLight: 'assets/onboard-2-light.jpg', title: 'סינון שמתאים לעבודה',
    text: 'מסננים לפי קטגוריה, שפה וחברת פונטים. אפשר לשלב כמה מסננים ביחד: "וגם" מציג רק גופן שעונה על כולם, "או" מציג כל גופן שעונה על אחד מהם.',
    hints: ['כפתור "איפוס תצוגה" מחזיר את המיון, הסינון והטקסט לברירת המחדל.',
      'תפריט הניהול נפתח מהכפתור עם שלושת הקווים, מימין לחיפוש.'] },
  { img: 'assets/onboard-3.jpg', imgLight: 'assets/onboard-3-light.jpg', title: 'קטגוריות, תגיות ואוספים',
    text: 'לחיצה על הקטגוריה שליד הגופן קובעת לאיזה שימוש הוא מתאים.',
    hint: 'בחירה מרובה מתייגת או מסמנת קטגוריה להרבה גופנים בבת אחת.' },
  { img: 'assets/onboard-4.jpg', imgLight: 'assets/onboard-4-light.jpg', title: 'מסך הגליפים',
    text: 'כל תו שיש בגופן, עם החלופות והסוואשים שלו.',
    hint: 'לחיצה על תו פותחת הגדלה והעתקה, ואפשר להעתיק גם אותיות חלופיות שיש להן תו משלהן' }
];

const WHATS_NEW = {
  '0.8.4': {
    title: 'מה חדש ב־0.8.4',
    items: [
      'שיפור התיוג בבחירה מרובה',
      'עכשיו החלוקה האוטומטית לקטגוריות נתונה לבחירתכם בתפריט הניהול',
      'או/וגם בכל מסנן בנפרד, משפט דוגמה חדש ותיקוני באגים ותצוגה'
    ],
    url: 'https://harhallel.github.io/fonat/versions.html'
  },
  '0.8.3': {
    title: 'מה חדש ב־0.8.3',
    items: [
      'סרגל הסינון נשבר לשתי שורות כשאין מקום, ושורת הגופן נשברת רק כשבאמת אין לה מקום.',
      'רשימה מהירה בהרבה: פחות צמתים, פחות פאות, ואפס עבודה כשהחלון מוסתר.',
      'מצב בהיר מדויק יותר, וצ׳יפ Adobe חזר לאשכול הסימונים עם עמודות מיושרות בכל השורות.'
    ],
    url: 'https://harhallel.github.io/fonat/versions.html'
  },
  '0.8.2': {
    title: 'מה חדש ב־0.8.2',
    items: [
      'מצב בהיר מסודר בכל מקום: מסך הפתיחה, הסיור, חלון מה חדש והטוסטים. ערכת הנושא גם נשמרת בין הפעלות.',
      'אוסף "Adobe Fonts" נבנה לבד מהגופנים שמגיעים מאדובי, בלי תגית ידנית.',
      'בהגדרות: "מה חדש" ו"עדכונים" ליד "סיור", ובדיקת עדכון ידנית שמראה גרסה חדשה בלי לסגור את התוכנה.'
    ],
    url: 'https://harhallel.github.io/fonat/versions.html'
  },
  '0.8.0': {
    title: 'מה חדש ב־0.8.0',
    items: [
      'סיור קצר בפעם הראשונה: סינון, קטגוריות ותגיות, ומסך הגליפים.',
      'החלון הזה: שלושה שינויים בולטים אחרי כל עדכון, עם קישור לכל הרשימה.',
      'ייצוא וייבוא של ההגדרות שלכם לקובץ, כדי להעביר אותן למחשב אחר.'
    ],
    url: 'https://harhallel.github.io/fonat/versions.html'
  }
};

function vnum(v) { return String(v || '').split('.').map(n => parseInt(n, 10) || 0); }
function vcmp(a, b) {
  const x = vnum(a), y = vnum(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d;
  }
  return 0;
}
/* the notes for this version, or the newest set that is not newer than it */
function notesFor(ver) {
  if (WHATS_NEW[ver]) return WHATS_NEW[ver];
  const older = Object.keys(WHATS_NEW).filter(k => vcmp(k, ver) <= 0).sort(vcmp);
  return older.length ? WHATS_NEW[older[older.length - 1]] : null;
}

let obStep = 0;
function renderObStep() {
  const st = ONBOARD[obStep];
  /* screen 0 is the welcome: it fills the card and has no step counter and no bottom strip */
  const isWelcome = !!st.welcome;
  const w = $('#obWelcome'), steps = $('#obSteps');
  if (w) w.hidden = !isWelcome;
  if (steps) steps.hidden = isWelcome;
  if (isWelcome) return;
  const img = $('#obImg');
  /* the tour shows the app the way the person is looking at it: each screen has a
     light shot and a dark one, and the theme picks */
  if (img) {
    const light = document.documentElement.getAttribute('data-theme') === 'light';
    img.src = (light && st.imgLight) ? st.imgLight : st.img;
    img.alt = st.title;
  }
  /* numbering starts at the filters screen: 1 of 3 */
  $('#obStep').textContent = 'ברוכים הבאים לפונאט · ' + obStep + ' מתוך ' + (ONBOARD.length - 1);
  $('#obTitle').textContent = st.title;
  $('#obText').textContent = st.text;
  const hints = st.hints || (st.hint ? [st.hint] : []);
  $('#obHint').innerHTML = hints.map(esc).join('<br>');
  $('#obDots').innerHTML = ONBOARD.slice(1).map((_, i) => '<span class="ov-dot' + (i === obStep - 1 ? ' on' : '') + '"></span>').join('');
  $('#obNext').textContent = obStep === ONBOARD.length - 1 ? 'מתחילים' : 'הבא';
}
function showOnboard() {
  const ov = $('#onboard');
  if (!ov) return;
  obStep = 0;
  ov.hidden = false;
  renderObStep();
}
/* the tour and the release notes are two different things: someone who just upgraded
   sees the tour first, and the notes open when the tour closes */
let pendingNotes = '';
function closeOnboard() {
  const ov = $('#onboard');
  if (ov) ov.hidden = true;
  /* the classification question comes right after the tour, and also for someone who skipped
     it: it is the first decision about the list, not part of the tour */
  if (!state.clsAsked) { showClsAsk(); return; }
  if (pendingNotes) { const v = pendingNotes; pendingNotes = ''; state.seenVersion = v; scheduleSave(); showWhatsNew(v); }
}

function showClsAsk() {
  const ov = $('#clsAsk');
  if (!ov) return;
  ov.hidden = false;
}
function answerClsAsk(auto) {
  state.autoClassify = !!auto;
  state.clsAsked = true;
  const ov = $('#clsAsk');
  if (ov) ov.hidden = true;
  scheduleSave();
  renderList(); renderPills(); renderPanel();
  if (pendingNotes) { const v = pendingNotes; pendingNotes = ''; state.seenVersion = v; scheduleSave(); showWhatsNew(v); }
}

function showWhatsNew(ver) {
  const note = notesFor(ver);
  const ov = $('#whatsnew');
  if (!note || !ov) return;
  $('#wnTitle').textContent = note.title || ('מה חדש ב־' + ver);
  $('#wnList').innerHTML = (note.items || []).slice(0, 3).map(t => '<li>' + esc(t) + '</li>').join('');
  const link = $('#wnLink');
  link.hidden = !note.url;
  link.onclick = () => { if (note.url) window.gopniya.openUrl(note.url); };
  ov.hidden = false;
}
function closeWhatsNew() { const ov = $('#whatsnew'); if (ov) ov.hidden = true; }

/* runs once the list is on screen: the tour first, then the release notes */
function introAfterBoot() {
  if (!state.onboarded) {
    state.onboarded = true;
    const v = state.appVersion || '';
    if (v && state.seenVersion !== v) pendingNotes = v;
    scheduleSave();
    showOnboard();
    return;
  }
  const v = state.appVersion;
  if (v && state.seenVersion !== v) {
    state.seenVersion = v;
    scheduleSave();
    showWhatsNew(v);
  }
}

/* ---------- the settings file: export and import ----------
   the same payload the sync work needs: everything the user made, keyed by family, and
   nothing about this machine. records for fonts that are not installed here are kept and
   simply wait until that font appears. */
function settingsPayload() {
  return {
    app: 'fonat',
    kind: 'settings',
    format: 1,
    exported: new Date().toISOString(),
    version: state.appVersion || '',
    data: {
      favorites: state.favorites,
      customCats: state.customCats,
      ratings: state.ratings,
      overrides: state.overrides,
      tags: state.tagsByFamily,
      tagNames: state.tagNames,
      collections: state.collections,
      foundries: state.foundryByFamily || {}
    }
  };
}
function applySettings(pack) {
  const d = pack && pack.kind === 'settings' && pack.data;
  if (!d || typeof d !== 'object') return { ok: false };
  const here = new Set(state.byKey.keys());
  let touched = 0, dormant = 0;
  const touch = (k) => { touched++; if (!here.has(k)) dormant++; };
  if (!state.foundryByFamily) state.foundryByFamily = {};
  if (Array.isArray(d.favorites)) d.favorites.forEach(k => {
    if (typeof k === 'string' && state.favorites.indexOf(k) === -1) state.favorites.push(k);
  });
  if (Array.isArray(d.customCats)) d.customCats.forEach(c => {
    if (!c || !c.id || !c.label || MERGED_CATS[c.id]) return;
    if (!state.customCats.some(x => x.id === c.id)) state.customCats.push({ id: c.id, label: c.label, color: c.color });
  });
  if (d.ratings && typeof d.ratings === 'object') for (const k in d.ratings) { state.ratings[k] = d.ratings[k]; touch(k); }
  if (d.overrides && typeof d.overrides === 'object') for (const k in d.overrides) {
    const v = cleanCats((d.overrides[k] || []).slice());
    if (v.length) { state.overrides[k] = v; touch(k); }
  }
  if (d.tags && typeof d.tags === 'object') for (const k in d.tags) {
    const arr = state.tagsByFamily[k] || (state.tagsByFamily[k] = []);
    (d.tags[k] || []).forEach(t => {
      if (typeof t !== 'string') return;
      if (arr.indexOf(t) === -1) arr.push(t);
      if (state.tagNames.indexOf(t) === -1) state.tagNames.push(t);
    });
    touch(k);
  }
  if (Array.isArray(d.tagNames)) d.tagNames.forEach(t => {
    if (typeof t === 'string' && state.tagNames.indexOf(t) === -1) state.tagNames.push(t);
  });
  if (d.foundries && typeof d.foundries === 'object') for (const k in d.foundries) {
    if (d.foundries[k]) { state.foundryByFamily[k] = d.foundries[k]; touch(k); }
  }
  if (Array.isArray(d.collections)) d.collections.forEach(c => {
    if (!c || !c.id || !c.name) return;
    let cur = state.collections.find(x => x.id === c.id);
    if (!cur) { cur = { id: c.id, name: c.name, keys: [] }; state.collections.push(cur); }
    (c.keys || []).forEach(k => { if (cur.keys.indexOf(k) === -1) cur.keys.push(k); });
  });
  rebuildCatIndex();
  return { ok: true, touched, dormant };
}
async function exportSettings() {
  try {
    const res = await window.gopniya.exportState(settingsPayload());
    if (res && res.ok) toast('ההגדרות נשמרו לקובץ');
    else if (!(res && res.canceled)) toast('הייצוא לא הצליח');
  } catch (e) { toast('הייצוא לא הצליח'); }
}
async function importSettings() {
  try {
    const res = await window.gopniya.importState();
    if (!res || !res.ok) {
      if (!(res && res.canceled)) toast(res && res.error ? 'הייבוא לא הצליח' : 'הקובץ אינו קובץ הגדרות של פונאט');
      return;
    }
    const out = applySettings(res.data);
    if (!out.ok) { toast('הקובץ אינו קובץ הגדרות של פונאט'); return; }
    scheduleSave();
    renderList(); renderPills(); renderCount(); renderPanel();
    toast('יובאו הגדרות של ' + out.touched + ' גופנים' + (out.dormant ? ' · ' + out.dormant + ' מהם לא מותקנים כאן' : ''));
  } catch (e) { toast('הייבוא לא הצליח'); }
}

function wireIntro() {
  const ob = $('#onboard');
  if (!ob) return;
  $('#obNext').addEventListener('click', () => {
    if (obStep < ONBOARD.length - 1) { obStep++; renderObStep(); } else closeOnboard();
  });
  $('#obSkip').addEventListener('click', closeOnboard);
  $('#clsYes').addEventListener('click', () => answerClsAsk(true));
  $('#clsNo').addEventListener('click', () => answerClsAsk(false));
  $('#obwSkip').addEventListener('click', closeOnboard);
  $('#obwNext').addEventListener('click', () => { obStep = 1; renderObStep(); });
  $('#wnClose').addEventListener('click', closeWhatsNew);
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (!$('#onboard').hidden) closeOnboard();
    else if (!$('#whatsnew').hidden) closeWhatsNew();
  });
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
  if (ensureAdobeCollection()) scheduleSave();
  detectNewFonts();
  renderList();
  /* the list is on screen: the first-run tour, or the notes for this version. it comes
     before the ink check below, which can take a few seconds on a big library */
  introAfterBoot();
  /* the badges and the "contains" filters are corrected once the real ink is checked */
  verifyMarks();
}
async function boot() {
  try {
    const info = await window.gopniya.info();
    if (info && info.platform === 'win32') document.body.classList.add('win');
    const bv = document.querySelector('.brand-ver');
    if (info && info.version) { bv && (bv.textContent = info.version); state.appVersion = info.version; }
  } catch (e) {}
  try {
    const saved = await window.gopniya.getState();
    applySaved(saved);
    if (migrateAdobeTag()) scheduleSave();
    applyTheme();
  } catch (e) {}
  $('#previewText').value = state.preview;
  applySize();
  wire();
  renderPills();
  checkUpdateNotice();
  await refresh();
}

let updInfo = null;

async function checkUpdateNotice(manual) {
  let r = null;
  try { r = await window.gopniya.checkUpdate(); } catch (e) { if (manual) toast('לא הצלחתי לבדוק עכשיו'); return false; }
  if (!r) { if (manual) toast('לא הצלחתי לבדוק עכשיו'); return false; }
  if (!r.newer) { if (manual) toast('הגרסה הזו היא האחרונה'); return false; }
  updInfo = r;
  const host = document.querySelector('.top-right');
  if (!host || document.getElementById('updBtn')) { if (manual) toast('גרסה ' + r.latest + ' מחכה, אפשר לעדכן מהכפתור למעלה'); return true; }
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
  if (manual) toast('גרסה ' + r.latest + ' זמינה, אפשר לעדכן מהכפתור למעלה');
  return true;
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

/* progress arrives many times a second; rebuilding the buttons each time replaces the one
   under the cursor, so a click on "הסתר" lands on a button that no longer exists */
let updShown = '';
function updPhase(phase, data) {
  if (!updInfo) return;
  const title = $('#updTitle'), text = $('#updText'), bar = $('#updBar'), fill = $('#updFill'), acts = $('#updActions');
  if (!title) return;
  const rebuild = updShown !== phase;
  updShown = phase;
  if (rebuild) acts.innerHTML = '';
  const add = (label, primary, fn) => {
    if (!rebuild) return;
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
  liga: 'ליגטורות סטנדרטיות', dlig: 'ליגטורות משניות', calt: 'חלופות קונטקסטואליות', salt: 'חלופות סטיליסטיות',
  swsh: 'חלופות סוואש', cswh: 'סוואש קונטקסטואלי', jalt: 'חלופות יישור', titl: 'חלופות כותרת'
};
for (let i = 1; i <= 20; i++) FEATURE_LABELS['ss' + (i < 10 ? '0' + i : i)] = 'סט סטייליסטי ' + i;
function featLabel(tag) {
  if (FEATURE_LABELS[tag]) return FEATURE_LABELS[tag];
  if (/^cv\d\d$/.test(tag)) return 'וריאציית תו ' + Number(tag.slice(2));
  return tag;
}
/* how a person switches the alternate on, and a short label for the cell */
function featureHow(tag) {
  if (/^ss\d\d$/.test(tag)) return 'סט סטייליסטי ' + Number(tag.slice(2)) + ' (OpenType)';
  if (tag === 'swsh') return 'סוואש (OpenType)';
  if (tag === 'cswh') return 'סוואש קונטקסטואלי (OpenType)';
  if (tag === 'salt') return 'חלופה סטיליסטית (OpenType)';
  if (tag === 'dlig') return 'ליגטורה משנית (OpenType)';
  if (tag === 'liga') return 'ליגטורה (OpenType)';
  if (tag === 'calt') return 'חלופה קונטקסטואלית (OpenType)';
  if (tag === 'jalt') return 'חלופות יישור (OpenType)';
  if (tag === 'titl') return 'חלופות כותרת (OpenType)';
  if (/^cv\d\d$/.test(tag)) return 'וריאציית תו ' + Number(tag.slice(2)) + ' (OpenType)';
  return 'תג פרטי בגופן: ' + tag;
}
/* where the alternate can actually be switched on: Word exposes stylistic sets and
   ligatures, and nothing else, so a swash or a justification alternate cannot be
   turned on there and the person needs a program with real OpenType control. */
function wordHow(tag) {
  if (/^ss\d\d$/.test(tag)) return 'אפשר להדליק את זה ב־Word מחלון הגופן, לשונית מתקדם (סטים סטיליסטיים)';
  if (tag === 'liga' || tag === 'dlig' || tag === 'calt') return 'Word מדליק את זה לבד או דרך אפשרויות הליגטורות בחלון הגופן';
  if (tag === 'jalt') return 'זה נכנס לפעולה כשהמילה נמתחת ליישור, ואין מתג לזה ב־Word';
  return 'אין מתג לזה ב־Word; זה עובד בתוכנה עם שליטה ב־OpenType (אינדיזיין, אילוסטרייטור, דפדפן)';
}
function featureShort(tag) {
  if (/^ss\d\d$/.test(tag)) return 'סט ' + Number(tag.slice(2));
  if (tag === 'swsh') return 'סוואש';
  if (tag === 'cswh') return 'סוואש';
  if (tag === 'salt') return 'חלופה';
  if (tag === 'dlig') return 'ליגטורה';
  if (tag === 'liga') return 'ליגטורה';
  if (tag === 'calt') return 'קונטקסט';
  if (tag === 'jalt') return 'יישור';
  if (tag === 'titl') return 'כותרת';
  if (/^cv\d\d$/.test(tag)) return 'וריאציה ' + Number(tag.slice(2));
  return tag;
}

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
  /* the slider sizes the map itself, not only the sample line: the squares grow with it */
  const body = $('#gBody');
  if (body) body.style.setProperty('--gcell', Math.round(30 + (size - 16) / 104 * 54) + 'px');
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
  const shown = data.alt.filter(a => data.paths[a.gid]).length;
  const blocks = order.map(tag => {
    const live = groups[tag].filter(a => data.paths[a.gid]);
    const items = live.map(a => {
      const g = data.paths[a.gid];
      const from = (a.cps || []).map(cp => String.fromCodePoint(cp)).join('');
      const also = (a.tags || []).filter(t => t !== tag).map(featureShort);
      const title = featLabel(tag) + (from ? ' · ' + from : '') + (also.length ? ' · גם: ' + also.join(' / ') : '');
      return '<button class="gcell alt" data-gid="' + a.gid + '" data-cp="' + ((a.cps && a.cps[0]) || '') + '" data-tag="' + tag + '" data-from="' + esc(from) + '" title="' + esc(title) + '">' + glyphSVG(g, 'gsvg', altFrame) + '</button>';
    }).join('');
    if (!items) return '';
    return '<div class="galt-group"><div class="galt-head">' + esc(featLabel(tag)) + ' <b>' + live.length + '</b><span class="galt-how">' + esc(featureHow(tag)) + '</span></div><div class="ggrid alts">' + items + '</div></div>';
  }).filter(Boolean).join('');
  const altHTML = blocks || '<div class="galts-empty">בגופן הזה אין חלופות וליגטורות.</div>';

  body.innerHTML =
    '<section class="gsec"><h3>תווים <b>' + data.cmap.length + '</b></h3><div class="ggrid">' + cells + '</div></section>' +
    '<section class="gsec"><h3>חלופות וליגטורות <b>' + shown + '</b></h3>' + altHTML + '</section>';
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
  const frame = frameFor([g], data.frame || null);
  /* every alternate that can stand for this character, whichever feature carries it */
  const alts = (data.alt || []).filter(a => a.gid !== gid && cp && (a.cps || []).indexOf(cp) !== -1);
  const altFrame = alts.length ? frameFor(alts.map(a => data.paths[a.gid]).filter(Boolean), data.frame) : null;
  const altHTML = alts.length
    ? '<div class="gzoom-alts"><div class="gzoom-alts-head">חלופות לתו הזה <b>' + alts.length + '</b></div><div class="ggrid alts">' +
      alts.map(a => {
        const pg = data.paths[a.gid];
        if (!pg) return '';
        const f = (a.cps || []).map(x => String.fromCodePoint(x)).join('');
        return '<button class="gcell alt labelled" data-altgid="' + a.gid + '" data-gid="' + a.gid + '" data-cp="' + cp + '" data-tag="' + esc(a.tag) + '" data-from="' + esc(f) + '" title="' + esc(featureHow(a.tag)) + (f ? ' · ' + esc(f) : '') + '">' + glyphSVG(pg, 'gsvg', altFrame) + '<span class="gcell-tag">' + esc((a.tags || [a.tag]).map(featureShort).join(' · ')) + '</span></button>';
      }).join('') + '</div></div>'
    : '';
  /* the alternate is its own character when the font gives it a codepoint: that
     pastes as itself. otherwise the source character goes out with the feature named. */
  const ownCp = (data.alt.find(a => a.gid === gid) || {}).cp || 0;
  const how = tag ? featureHow(tag) : '';
  const z = $('#gZoom');
  z.hidden = false;
  z.innerHTML = '<div class="gzoom-box">' +
    '<button class="gzoom-x" data-gz="close" aria-label="סגירה">×</button>' +
    '<div class="gzoom-glyph">' + glyphSVG(g, 'gbig', frame) + '</div>' +
    '<div class="gzoom-info">' + (tag
      ? (from ? 'חלופה של ' + esc(from) : 'חלופה') + (cp ? ' · ' + cpLabel(cp) : '') + (ownCp ? ' · ' + cpLabel(ownCp) : '')
      : (cp ? cpLabel(cp) : '')) + (tag ? ' · ' + esc(featLabel(tag)) : '') + '</div>' +
    (how ? '<div class="gzoom-how">' + esc(how) + (ownCp ? ' · לחלופה הזו יש תו משלה, ולכן היא נדבקת כמו שהיא' : ' · ' + esc(wordHow(tag))) + '</div>' : '') +
    '<div class="gzoom-acts">' +
      (ownCp ? '<button class="btn sm primary" data-gz="copy" data-copy="' + ownCp + '" data-feat="' + esc(tag) + '">העתקת החלופה</button>' : '') +
      (from && from.length > 1
        ? '<button class="btn sm' + (ownCp ? '' : ' primary') + '" data-gz="copytext" data-text="' + esc(from) + '" data-feat="' + esc(tag) + '">העתקת הצירוף</button>'
        : (cp ? '<button class="btn sm' + (ownCp ? '' : ' primary') + '" data-gz="copy" data-copy="' + cp + '" data-feat="' + esc(tag) + '">העתקת התו</button>' : '')) +
      (from && from.length > 1 && cp ? '<button class="btn sm" data-gz="copy" data-copy="' + cp + '" data-feat="' + esc(tag) + '">העתקת התו הראשון</button>' : '') +
    '</div>' + altHTML + '</div>';
}

/* ---------- glyph screen wiring ---------- */
/* a copy carries the font, not only the letters: the clipboard gets plain text plus
   html and rtf that name the family, so a paste into Word or Pages keeps the face. */
function rtfEsc(t) {
  let out = '';
  for (const ch of String(t)) {
    const cp = ch.codePointAt(0);
    if (ch === '\\' || ch === '{' || ch === '}') out += '\\' + ch;
    else if (cp < 128) out += ch;
    else if (cp > 0xFFFF) {
      const s = cp - 0x10000;
      out += '\\u' + (0xD800 + (s >> 10)) + '?' + '\\u' + (0xDC00 + (s & 0x3FF)) + '?';
    } else out += '\\u' + cp + '?';
  }
  return out;
}
/* word writes mso-ligatures into the html it produces, so a paste back into word has a
   chance of carrying the ligature choice. the values follow the word/ooxml names.
   there is no equivalent property for stylistic sets, so those carry the feature only. */
function msoLig(tag) {
  const map = { liga: 'standard', calt: 'contextual', dlig: 'discretional', hlig: 'historical' };
  return map[tag] ? ';mso-ligatures:' + map[tag] : '';
}
function copyRichPayload(text, family, feature) {
  const fam = String(family || '').replace(/["\\]/g, '');
  const feat = feature && /^[a-z0-9]{4}$/.test(feature)
    ? ';font-feature-settings:' + "'" + feature + "'" + ' 1' + msoLig(feature) : '';
  const html = '<span style="font-family:' + "'" + fam + "'" + feat + '">' +
    String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</span>';
  const rtf = '{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 ' + rtfEsc(fam) + ';}}\\f0 ' + rtfEsc(text) + '}';
  return { text: String(text), html, rtf };
}
/* the web clipboard takes plain text and html in one write, which is what keeps the font */
function copyRichWrite(payload) {
  const nav = navigator.clipboard;
  if (!nav || !nav.write || typeof ClipboardItem === 'undefined') return Promise.resolve(false);
  try {
    const item = new ClipboardItem({
      'text/plain': new Blob([payload.text], { type: 'text/plain' }),
      'text/html': new Blob([payload.html], { type: 'text/html' })
    });
    return nav.write([item]).then(() => true).catch(() => false);
  } catch (e) {
    return Promise.resolve(false);
  }
}
function copyText(t, family, feature) {
  if (!t) return;
  const done = () => toast('הועתק');
  if (family) {
    const payload = copyRichPayload(t, family, feature);
    /* the main process goes first: it is the only side that can put rtf on the clipboard
       as well, and rtf is what makes Word and Pages keep the face. the web clipboard can
       carry plain text and html only. */
    const viaMain = window.gopniya && window.gopniya.copyRich
      ? window.gopniya.copyRich(payload).then(r => !!(r && r.ok)).catch(() => false)
      : Promise.resolve(false);
    viaMain.then(ok => {
      if (ok) { done(); return; }
      copyRichWrite(payload).then(web => { if (web) done(); else fallbackCopy(t, done); });
    });
    return;
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(t).then(done).catch(() => fallbackCopy(t, done));
  } else fallbackCopy(t, done);
}
function glyphFamily() {
  const f = state.glyphKey ? state.byKey.get(state.glyphKey) : null;
  return f ? f.name : '';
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
    const altBtn = e.target.closest('[data-altgid]');
    if (altBtn) { showGlyphZoom(altBtn); return; }
    const b = e.target.closest('[data-gz]');
    if (!b) return;
    const kind = b.getAttribute('data-gz');
    if (kind === 'close') { $('#gZoom').hidden = true; return; }
    if (kind === 'copy') {
      const cp = Number(b.getAttribute('data-copy'));
      copyText(String.fromCodePoint(cp), glyphFamily(), b.getAttribute('data-feat') || '');
      $('#gZoom').hidden = true;
      return;
    }
    if (kind === 'copytext') { copyText(b.getAttribute('data-text'), glyphFamily(), b.getAttribute('data-feat') || ''); $('#gZoom').hidden = true; }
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
  const customIds = new Set(state.customCats.map(c => c.id));
  const cats = allCats().map(c => ({ id: c.id, label: c.label, color: c.color, n: catCount(c.id), on: state.cats.indexOf(c.id) !== -1, del: customIds.has(c.id) }));
  const tags = tagList().map(([name, n]) => ({ id: name, label: name, n, on: state.tags.indexOf(name) !== -1 }));
  const colls = state.collections.map(c => ({ id: c.id, label: c.name, n: collCount(c.id), on: state.colls.indexOf(c.id) !== -1 }));

  const section = (title, rows, kind, addLabel, extra) => {
    let h = '<div class="psec"><h4>' + title + '</h4>';
    h += rows.length ? rows.map(r =>
      '<div class="prowline">' +
        '<button class="prow' + (r.on ? ' on' : '') + '" data-pkind="' + kind + '" data-pval="' + esc(r.id) + '">' +
          (r.color ? '<span class="dot" style="background:' + r.color + '"></span>' : '') +
          '<span class="plabel">' + esc(r.label) + '</span><span class="pn">' + r.n + '</span></button>' +
        (r.del === false ? '' : '<button class="pdel" data-pdel="' + kind + '" data-pdelval="' + esc(r.id) + '" title="מחיקה" aria-label="מחיקת ' + esc(r.label) + '">×</button>') +
      '</div>').join('')
      : '<div class="pempty">אין עדיין</div>';
    if (addLabel) h += '<input class="pop-input padd" data-padd="' + kind + '" placeholder="' + addLabel + '">';
    if (extra) h += extra;
    h += '</div>';
    return h;
  };

  el.innerHTML =
    '<div class="phead"><b>ניהול</b><button class="pclose" id="panelClose" aria-label="סגירה">×</button></div>' +
    '<div class="pbody">' +
      section('קטגוריות', cats, 'cats', 'קטגוריה חדשה + Enter',
        '<div class="pcatreset"><button class="btn sm" id="autoClsBtn" title="' +
        (state.autoClassify === false
          ? 'מחזיר את החלוקה האוטומטית לקטגוריות. שיוכים שקבעתם ביד לא משתנים.'
          : 'מכבה את החלוקה האוטומטית. שיוכים שקבעתם ביד, חברה, תגיות ואוספים לא משתנים.') +
        '">' + (state.autoClassify === false ? 'הפעל חלוקה אוטומטית' : 'אפס חלוקה אוטומטית') + '</button></div>') +
      section('תגיות', tags, 'tags', 'תגית חדשה + Enter') +
      section('אוספים', colls, 'colls', 'אוסף חדש + Enter') +
      '<div class="psec pfoot">' +
        '<h4>ההגדרות שלי</h4>' +
        '<div class="pacts">' +
          '<button class="btn sm" id="expState">ייצוא לקובץ</button>' +
          '<button class="btn sm" id="impState">ייבוא מקובץ</button>' +
        '</div>' +
        '<div class="plinks">' +
          '<button class="plink" id="replayTour">סיור</button>' +
          '<button class="plink" id="wnOpen">מה חדש</button>' +
          '<button class="plink" id="chkUpd">עדכונים</button>' +
        '</div>' +
        '<button class="plink" id="contactBtn">משהו לא עובד? כתבו לנו</button>' +
        '<div class="pnote">ההגדרות נשמרות במחשב הזה בלבד. אפשר להעביר אותן למחשב אחר בקובץ.</div>' +
      '</div>' +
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
    if (state.tagNames.indexOf(v) === -1) state.tagNames.push(v);
    scheduleSave();
  } else if (kind === 'colls') {
    state.collections.push({ id: 'c' + Date.now().toString(36), name: v, keys: [] });
    scheduleSave();
  }
  renderPanel();
}

function deletePanelValue(kind, id) {
  if (!kind || !id) return;
  if (kind === 'cats') {
    const i = state.customCats.findIndex(c => c.id === id);
    if (i === -1) return;
    const label = state.customCats[i].label;
    state.customCats.splice(i, 1);
    state.cats = state.cats.filter(x => x !== id);
    if (state.exclusions) state.exclusions.cats = (state.exclusions.cats || []).filter(x => x !== id);
    for (const k in state.overrides) {
      const v = cleanCats(state.overrides[k]);
      if (!Array.isArray(v)) continue;
      const rest = v.filter(x => x !== id);
      if (rest.length) state.overrides[k] = rest; else delete state.overrides[k];
    }
    rebuildCatIndex();
    toast('הקטגוריה "' + label + '" נמחקה');
  } else if (kind === 'tags') {
    state.tagNames = state.tagNames.filter(t => t !== id);
    for (const k in state.tagsByFamily) {
      const arr = (state.tagsByFamily[k] || []).filter(t => t !== id);
      if (arr.length) state.tagsByFamily[k] = arr; else delete state.tagsByFamily[k];
    }
    state.tags = state.tags.filter(t => t !== id);
    if (state.exclusions) state.exclusions.tags = (state.exclusions.tags || []).filter(t => t !== id);
    toast('התגית "' + id + '" נמחקה');
  } else if (kind === 'colls') {
    const i = state.collections.findIndex(c => c.id === id);
    if (i === -1) return;
    const name = state.collections[i].name;
    if (id === 'adobe' || isAdobeName(name)) state.adobeNo = true;
    state.collections.splice(i, 1);
    state.colls = state.colls.filter(x => x !== id);
    if (state.exclusions) state.exclusions.colls = (state.exclusions.colls || []).filter(x => x !== id);
    toast('האוסף "' + name + '" נמחק');
  }
  scheduleSave(); renderPanel(); renderPills(); renderList();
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
    if (e.target.closest('#expState')) { exportSettings(); return; }
    if (e.target.closest('#replayTour')) { closePanel(); showOnboard(); return; }
    if (e.target.closest('#wnOpen')) { closePanel(); showWhatsNew(state.appVersion || ''); return; }
    if (e.target.closest('#chkUpd')) { closePanel(); checkUpdateNotice(true); return; }
    if (e.target.closest('#impState')) { importSettings(); return; }
    if (e.target.closest('#autoClsBtn')) {
      state.autoClassify = state.autoClassify === false;
      state.clsAsked = true;
      scheduleSave(); renderList(); renderPills(); renderPanel();
      toast(state.autoClassify === false
        ? 'החלוקה האוטומטית כבויה. גופנים שקבעתם ביד נשארו כמו שהם'
        : 'החלוקה האוטומטית חזרה לפעול');
      return;
    }
    if (e.target.closest('#contactBtn')) { window.gopniya.openUrl('https://harhallel.github.io/fonat/contact.html'); return; }
    const del = e.target.closest('[data-pdel]');
    if (del) {
      if (del.classList.contains('arm')) {
        deletePanelValue(del.getAttribute('data-pdel'), del.getAttribute('data-pdelval'));
        return;
      }
      const side = del.closest('#sidePanel');
      side.querySelectorAll('.pdel.arm').forEach(b => { b.classList.remove('arm'); b.textContent = '×'; });
      del.classList.add('arm'); del.textContent = 'למחוק?';
      clearTimeout(window.__pdelTimer);
      window.__pdelTimer = setTimeout(() => { del.classList.remove('arm'); del.textContent = '×'; }, 3200);
      return;
    }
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
