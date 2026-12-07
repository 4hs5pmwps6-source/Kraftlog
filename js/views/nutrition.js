// Ernährung (Tab 3)
//
// Routen:
//   #/nutrition               Tagesansicht (optional ?d=YYYY-MM-DD)
//   #/nutrition/foods         eigene Lebensmittel verwalten
//
// Inhalt: Datumsumschalter, Kalorienring + Makro-Balken, Mahlzeiten-Karten (Bearbeiten/Verschieben/Löschen,
// „Gestern wiederholen“), Hinzufügen-Sheet (Suche, Zuletzt gegessen, Portionen, Live-Vorschau),
// Schnelleintrag, eigene Lebensmittel, Tagesziele (automatisch/manuell), Wochenübersicht und – nur mit
// API-Schlüssel – „Mit Claude schätzen“.
//
// Datenmodell siehe SPEC: FoodLog-Einträge speichern die berechneten Werte (Schnappschuss).
// Zusätzliche optionale Felder: portion {label, amount, count}, quick (Schnelleintrag), source:'claude'.

import { store } from '../store.js';
import {
  h, icon, mount, header, iconButton, section, emptyState, navigate, sheet, confirmDialog, toast, stepper,
  segmented, field, spinner, listGroup, listRow,
} from '../ui.js';
import {
  todayKey, addDays, parseDateKey, formatRelativeDay, fmtNum, parseNum,
  nutritionTargets as profileTargets, ACTIVITY_LEVELS, GOALS, normalize, deepClone, sum, clamp, uid,
} from '../util.js';
import { hasApiKey, callClaude, responseJson, AiError, logAiError } from '../ai.js';
import { FOODS, FOOD_CATEGORIES, getBuiltinFood } from '../data/foods.js';

// ===========================================================================
// Konstanten
// ===========================================================================

const SVG = {
  coffee: '<path d="M4.5 9.5h11v4.5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5V9.5Z"/><path d="M15.5 11h1.25a2.5 2.5 0 0 1 0 5H15"/><path d="M8 3.5c-.7.9-.7 1.9 0 2.8M11.5 3.5c-.7.9-.7 1.9 0 2.8"/>',
  sun: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.8v2M12 19.2v2M5.5 5.5l1.4 1.4M17.1 17.1l1.4 1.4M2.8 12h2M19.2 12h2M5.5 18.5l1.4-1.4M17.1 6.9l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z"/>',
  cookie: '<path d="M20.9 12.6A9 9 0 1 1 11.4 3.1a3 3 0 0 0 3.5 3.5 3 3 0 0 0 3.5 3.5 3 3 0 0 0 2.5 2.5Z"/><path d="M8.5 9.5h.01M15.5 15h.01M9.5 15.5h.01M12 12h.01" stroke-width="2.6"/>',
};

const MEALS = [
  { key: 'fruehstueck', label: 'Frühstück', short: 'Frühstück', color: '#f5a524', svg: 'coffee' },
  { key: 'mittag', label: 'Mittagessen', short: 'Mittag', color: '#ff6a2b', svg: 'sun' },
  { key: 'abend', label: 'Abendessen', short: 'Abend', color: '#5b63e6', svg: 'moon' },
  { key: 'snack', label: 'Snacks', short: 'Snacks', color: '#2fb35a', svg: 'cookie' },
];
const MEAL_BY_KEY = Object.fromEntries(MEALS.map((m) => [m.key, m]));
const mealOf = (key) => MEAL_BY_KEY[key] || MEAL_BY_KEY.snack;

const MACROS = [
  { key: 'protein', label: 'Eiweiß', color: 'var(--protein)' },
  { key: 'carbs', label: 'Kohlenhydrate', color: 'var(--carbs)' },
  { key: 'fat', label: 'Fett', color: 'var(--fat)' },
];

const PLURALS = {
  Scheibe: 'Scheiben', Tasse: 'Tassen', Portion: 'Portionen', Packung: 'Packungen', Dose: 'Dosen', Flasche: 'Flaschen',
  Kugel: 'Kugeln', Schale: 'Schalen', Glas: 'Gläser', Tafel: 'Tafeln', Rippe: 'Rippen', Tüte: 'Tüten', Hälfte: 'Hälften',
  Stange: 'Stangen', Filet: 'Filets', Pizza: 'Pizzen', Brezel: 'Brezeln',
};

const fmtLongDay = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
const fmtWd = new Intl.DateTimeFormat('de-DE', { weekday: 'short' });
const fmtMonthShort = new Intl.DateTimeFormat('de-DE', { month: 'short' });

const AI_SYSTEM = [
  'Du bist ein erfahrener Ernährungsberater. Schätze die Nährwerte einer beschriebenen Mahlzeit so realistisch wie möglich,',
  'auf Basis deutscher Nährwerttabellen (BLS) und in Deutschland üblicher Portionsgrößen.',
  'Zerlege die Mahlzeit in sinnvolle Bestandteile (z. B. Nudeln, Soße, Käse, Getränk) – höchstens 8.',
  'Gib für jeden Bestandteil die gegessene Menge (zubereitet) in g oder ml an sowie kcal, Eiweiß, Kohlenhydrate und Fett in Gramm für genau diese Menge.',
  'Fehlen Mengenangaben, nimm eine typische Portion an. Namen kurz und auf Deutsch (z. B. „Spaghetti, gekocht“).',
  'In "note" fasst du in höchstens zwei kurzen Sätzen (Du-Form) die wichtigsten Annahmen zusammen.',
  'Ist die Beschreibung kein Essen oder Getränk, gib eine leere Liste zurück und erkläre es in "note".',
].join(' ');

const AI_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['items', 'note'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'amount', 'unit', 'kcal', 'protein', 'carbs', 'fat'],
        properties: {
          name: { type: 'string' },
          amount: { type: 'number' },
          unit: { type: 'string', enum: ['g', 'ml'] },
          kcal: { type: 'number' },
          protein: { type: 'number' },
          carbs: { type: 'number' },
          fat: { type: 'number' },
        },
      },
    },
    note: { type: 'string' },
  },
};

// ===========================================================================
// Kleine Helfer
// ===========================================================================

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r1 = (n) => Math.round(num(n) * 10) / 10;
const fmtKcal = (n) => fmtNum(Math.round(num(n)), 0);
function fmtG(n) { const v = num(n); return fmtNum(v >= 10 ? Math.round(v) : r1(v), 1); }
function fmtAmount(n) { const v = num(n); return fmtNum(v >= 10 ? Math.round(v) : r1(v), 1); }
const fold = (s) => normalize(s).replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u');
const byCreated = (a, b) => (a.createdAt || 0) - (b.createdAt || 0);
const isDateKey = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const plural = (n, one, many) => `${fmtNum(n, 0)} ${n === 1 ? one : many}`;

function svgIcon(name, size = 20, stroke = 2) {
  const span = document.createElement('span');
  span.className = 'icon';
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${SVG[name] || ''}</svg>`;
  return span;
}

/** "Scheibe" → "Scheiben" (Mengen ≠ 1); Zusätze nach Komma bleiben erhalten. */
function portionWord(label, count) {
  const s = String(label || 'Portion');
  if (count === 1) return s;
  const i = s.indexOf(',');
  const head = i >= 0 ? s.slice(0, i) : s;
  const rest = i >= 0 ? s.slice(i) : '';
  return (PLURALS[head] || head) + rest;
}

function calcFor(food, amount) {
  const k = num(amount) / 100;
  return { kcal: Math.round(num(food.kcal) * k), protein: r1(num(food.protein) * k), carbs: r1(num(food.carbs) * k), fat: r1(num(food.fat) * k) };
}

function totalsOf(list) {
  return { kcal: sum(list, (e) => e.kcal), protein: sum(list, (e) => e.protein), carbs: sum(list, (e) => e.carbs), fat: sum(list, (e) => e.fat) };
}

/** Offene Sheets dieses Bereichs – werden geschlossen, wenn die Route wechselt. */
const openSheets = new Set();
function nuSheet(opts) {
  let s = null;
  const onClose = opts.onClose;
  s = sheet({ ...opts, onClose: (r) => { openSheets.delete(s); onClose && onClose(r); } });
  s.panel.classList.add('nu-sheet'); // einheitliche Eingabefelder (weiß auf grauem Sheet) für alle Ernährungs-Sheets
  openSheets.add(s);
  return s;
}
function closeAllSheets() {
  for (const s of [...openSheets]) { try { s.close(); } catch { /* egal */ } }
  openSheets.clear();
}

/** Eine Toast-Meldung zur Zeit (beim schnellen Hinzufügen nicht stapeln). */
let lastToast = null;
function notify(msg, opts = {}) {
  if (lastToast) { try { lastToast(); } catch { /* egal */ } }
  lastToast = toast(msg, { type: 'success', duration: 1800, ...opts });
}

/** Zahlenfeld im Stepper so breit wie sein Inhalt (Zahl + Einheit mittig als Gruppe). */
function fitInput(input) {
  const len = Math.max(1, String(input.value || '').length);
  input.style.width = `calc(${len}ch + 6px)`;
}

function selectOnFocus(input) {
  input.addEventListener('focus', () => setTimeout(() => { try { input.select(); } catch { /* egal */ } }, 0));
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
  return input;
}

// ===========================================================================
// Lebensmittel & Suche
// ===========================================================================

function customFoods() { return store.all('foods').filter((f) => f && f.name); }
function isCustom(food) { return !!(food && (food.custom || String(food.id || '').startsWith('cf_') || !String(food.id || '').startsWith('f_'))); }
function getFood(id) { if (!id) return null; return getBuiltinFood(id) || store.get('foods', id); }
function catOf(food) {
  if (food && food.id && isCustom(food)) return FOOD_CATEGORIES.eigene;
  return FOOD_CATEGORIES[food && food.category] || FOOD_CATEGORIES.eigene;
}

const INDEX = FOODS.map((f) => indexFood(f));
function indexFood(f) {
  const name = fold(f.name);
  return { food: f, name, words: name.split(/[\s,()/\-–.%]+/).filter(Boolean), tags: fold(f.tags || '').split(/\s+/).filter(Boolean) };
}

/** Wie oft wurde ein Lebensmittel eingetragen? (für die Sortierung) */
function usageCounts() {
  const m = new Map();
  for (const e of store.all('foodLog')) {
    if (e.foodId) m.set(e.foodId, (m.get(e.foodId) || 0) + 1);
  }
  return m;
}

const STOPWORDS = new Set(['mit', 'und', 'ohne', 'von', 'vom', 'der', 'die', 'das', 'den', 'dem', 'ein', 'eine', 'einen', 'einem',
  'im', 'in', 'auf', 'aus', 'zum', 'zur', 'a', 'la', 'al', 'alles', 'allem', 'ca', 'etwa', 'g', 'ml', 'gramm', 'stueck', 'stuck', 'portion']);

function tokenScore(x, t) {
  const exact = x.words.includes(t) ? 20 : 0;
  if (x.name.startsWith(t)) return 100 + exact;
  if (x.words.some((w) => w.startsWith(t))) return 70 + exact;
  if (x.name.includes(t)) return 40;
  const ti = x.tags.findIndex((w) => w.startsWith(t));
  if (ti >= 0) return 30 - Math.min(ti, 5);
  if (x.tags.some((w) => w.includes(t))) return 15;
  const stem = t.replace(/(en|er|n|e|s)$/, '');
  if (stem.length >= 3 && (x.name.includes(stem) || x.tags.some((w) => w.includes(stem)))) return 10;
  return 0;
}

/**
 * Suche in eingebauten + eigenen Lebensmitteln. Alle Suchwörter müssen passen; findet das nichts,
 * reichen einzelne Wörter („Döner mit Soße“ → Döner Kebab). Rückgabe: { foods, partial }.
 */
function searchFoods(query, cat, usage) {
  const all = fold(query).split(/[\s,;+&/]+/).filter((t) => t && !/^\d+([.,]\d+)?$/.test(t));
  const tokens = all.filter((t) => !STOPWORDS.has(t));
  const pool = [...customFoods().map(indexFood), ...INDEX].filter((x) => !cat || catKeyOf(x.food) === cat);
  if (!tokens.length) {
    return { foods: all.length ? [] : pool.map((x) => x.food).sort((a, b) => a.name.localeCompare(b.name, 'de')), partial: false };
  }
  const bonus = (x) => Math.min(40, (usage.get(x.food.id) || 0) * 8) + (isCustom(x.food) ? 6 : 0);
  const sortOut = (out) => out
    .sort((a, b) => b.score - a.score || a.food.name.length - b.food.name.length || a.food.name.localeCompare(b.food.name, 'de'))
    .map((x) => x.food);
  const strict = [];
  const loose = [];
  for (const x of pool) {
    let score = 0;
    let hits = 0;
    for (const t of tokens) {
      const s = tokenScore(x, t);
      if (s) { hits++; score += s; }
    }
    if (!hits) continue;
    if (hits === tokens.length) strict.push({ score: score + bonus(x), food: x.food });
    else if (tokens.length > 1) loose.push({ score: hits * 100 + score + bonus(x), food: x.food });
  }
  if (strict.length) return { foods: sortOut(strict), partial: false };
  return { foods: sortOut(loose), partial: loose.length > 0 };
}

function catKeyOf(food) { return isCustom(food) ? 'eigene' : food.category; }

/** Exakter Namensabgleich (für alte Einträge ohne foodId → Portionen anbieten). */
function matchFoodByName(name) {
  const n = fold(name);
  return customFoods().find((f) => fold(f.name) === n) || FOODS.find((f) => fold(f.name) === n) || null;
}

/**
 * Lebensmittel zu einem Eintrag: das gespeicherte Lebensmittel, sonst ein aus dem Eintrag abgeleitetes
 * (Werte je 100 g/ml aus dem Schnappschuss). null bei Schnelleinträgen ohne Menge.
 */
function foodFromEntry(e) {
  if (!e) return null;
  if (e.foodId) {
    const f = getFood(e.foodId);
    if (f) return f;
  }
  if ((e.unit === 'g' || e.unit === 'ml') && num(e.amount) > 0 && !e.quick) {
    const k = 100 / num(e.amount);
    const m = matchFoodByName(e.name);
    return {
      id: null, derived: true, name: e.name, unit: e.unit,
      kcal: num(e.kcal) * k, protein: num(e.protein) * k, carbs: num(e.carbs) * k, fat: num(e.fat) * k,
      portions: m && m.unit === e.unit ? m.portions || [] : [],
      category: m ? m.category : 'eigene',
    };
  }
  return null;
}

/** Zuletzt gegessene Einträge (eindeutig je Lebensmittel/Name), neueste zuerst. */
function recentEntries(limit = 12) {
  const log = store.all('foodLog').sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0) || (b.date > a.date ? 1 : -1));
  const seen = new Set();
  const out = [];
  for (const e of log) {
    const key = e.foodId || 'n:' + fold(e.name);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(e);
    if (out.length >= limit) break;
  }
  return out;
}

/** Zuletzt genutzte Menge eines Lebensmittels. */
function lastUseOf(food) {
  if (!food || !food.id) return null;
  let best = null;
  for (const e of store.all('foodLog')) {
    if (e.foodId !== food.id) continue;
    if (!best || (e.createdAt || 0) > (best.createdAt || 0)) best = e;
  }
  return best ? { amount: best.amount, portion: best.portion || null } : null;
}

function defaultInitial(food) {
  const last = lastUseOf(food);
  if (last && num(last.amount) > 0) return last;
  const p = (food.portions || [])[0];
  if (p) return { amount: p.amount, portion: { label: p.label, amount: p.amount, count: 1 } };
  return { amount: 100 };
}

function entryAmountLabel(e) {
  if (e.quick || e.unit === 'portion') return num(e.amount) > 1 ? `${fmtAmount(e.amount)} Portionen` : 'Schnelleintrag';
  const base = `${fmtAmount(e.amount)} ${e.unit || 'g'}`;
  if (e.portion && num(e.portion.count) > 0) return `${fmtNum(e.portion.count, 1)} ${portionWord(e.portion.label, e.portion.count)} · ${base}`;
  if (e.source === 'claude') return `≈ ${base} · geschätzt`;
  return base;
}

// ===========================================================================
// Ziele
// ===========================================================================

/** Aktuelle Tagesziele { kcal, protein, carbs, fat, mode:'auto'|'manual' } oder null (Profil unvollständig). */
export function getTargets() {
  const m = store.getMeta('nutritionTargets');
  if (m && m.auto === false && num(m.kcal) > 0) {
    return { kcal: num(m.kcal), protein: num(m.protein), carbs: num(m.carbs), fat: num(m.fat), mode: 'manual' };
  }
  const t = profileTargets(store.profile());
  return t ? { ...t, mode: 'auto' } : null;
}

function missingProfileFields() {
  const p = store.profile();
  const miss = [];
  if (!p.birthYear) miss.push('Geburtsjahr');
  if (!p.heightCm) miss.push('Größe');
  if (!p.weightKg) miss.push('Gewicht');
  return miss;
}

// ===========================================================================
// Datum (bleibt beim Tab-Wechsel erhalten; „Heute“ wandert über Mitternacht mit)
// ===========================================================================

const dayState = { date: null, sticky: true, touchedAt: 0 };

function currentDate() {
  const today = todayKey();
  if (!dayState.date || dayState.sticky || Date.now() - dayState.touchedAt > 20 * 60 * 1000 || dayState.date > today) {
    dayState.date = today;
    dayState.sticky = true;
  }
  return dayState.date;
}

function setDate(d) {
  const today = todayKey();
  const key = isDateKey(d) && d <= today ? d : today;
  dayState.date = key;
  dayState.sticky = key === today;
  dayState.touchedAt = Date.now();
}

// Neu hinzugefügte Einträge kurz hervorheben
const freshIds = new Set();
function markFresh(entries) {
  for (const e of entries) if (e && e.id) freshIds.add(e.id);
  setTimeout(() => { for (const e of entries) if (e) freshIds.delete(e.id); }, 2200);
}

// Für sanfte Animation von Ring & Balken: zuletzt angezeigte Werte
const lastViz = { date: null, ring: 0, macros: {} };

// ===========================================================================
// Einstieg
// ===========================================================================

export function render(root, ctx) {
  if (ctx.parts[0] === 'foods') return renderCustomFoods(root);
  return renderDay(root, ctx);
}

// ===========================================================================
// Tagesansicht
// ===========================================================================

function renderDay(root, ctx) {
  const qd = ctx.query.get('d');
  if (isDateKey(qd)) setDate(qd);

  let raf = 0;
  const draw = () => {
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    const anims = [];
    mount(root, buildDay(draw, anims));
    if (anims.length) requestAnimationFrame(() => requestAnimationFrame(() => anims.forEach((fn) => fn())));
  };
  const schedule = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); };
  draw();

  const offs = [
    store.on('foodLog', schedule),
    store.on('foods', schedule),
    store.on('meta:nutritionTargets', schedule),
    store.on('meta:profile', schedule),
    store.on('meta:settings', schedule),
    store.on('*', (d) => { if (d && (d.type === 'import' || d.type === 'clear')) schedule(); }),
  ];
  const onVisible = () => { if (document.visibilityState === 'visible') schedule(); };
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    offs.forEach((off) => off());
    document.removeEventListener('visibilitychange', onVisible);
    if (raf) cancelAnimationFrame(raf);
    closeAllSheets();
  };
}

function buildDay(redraw, anims) {
  const today = todayKey();
  const date = currentDate();
  const all = store.all('foodLog');
  const entries = all.filter((e) => e.date === date).sort(byCreated);
  const prevDate = addDays(date, -1);
  const prevEntries = all.filter((e) => e.date === prevDate).sort(byCreated);
  const targets = getTargets();
  const tot = totalsOf(entries);

  const go = (d) => { setDate(d); redraw(); };

  // Datumsauswahl (natives Picker-Feld über dem Kalender-Knopf)
  const dateInput = h('input.nu-date-input', { type: 'date', value: date, max: today, 'aria-label': 'Datum wählen' });
  dateInput.addEventListener('change', () => { if (isDateKey(dateInput.value)) go(dateInput.value); });
  const calBtn = h('span.icon-btn.nu-cal-btn', { title: 'Datum wählen' }, icon('calendar', { size: 20 }), dateInput);

  return [
    header({
      title: 'Ernährung',
      actions: [calBtn, iconButton('target', { label: 'Tagesziele', onclick: () => openTargetsSheet() })],
    }),
    dateBar(date, today, go),
    summaryCard(date, tot, targets, anims),
    !targets ? profileHintCard() : null,
    section('Mahlzeiten',
      MEALS.map((meal) => mealCard(meal, date, entries.filter((e) => mealOf(e.meal) === meal), prevEntries.filter((e) => mealOf(e.meal) === meal)))),
    weekSection(date, today, all, targets, go),
    settingsSection(targets),
  ];
}

function dateBar(date, today, go) {
  const isToday = date === today;
  const isRelative = isToday || date === addDays(today, -1);
  return h('div.nu-datebar',
    h('button.nu-date-arrow', { type: 'button', 'aria-label': 'Vorheriger Tag', onclick: () => go(addDays(date, -1)) }, icon('chevronLeft', { size: 22, stroke: 2.4 })),
    h('button.nu-date-center', {
      type: 'button',
      'aria-label': isToday ? 'Heute' : 'Zurück zu heute',
      onclick: () => { if (!isToday) go(today); },
    },
      h('span.nu-date-main', isRelative ? formatRelativeDay(date) : fmtLongDay.format(parseDateKey(date))),
      isToday
        ? h('span.nu-date-sub', fmtLongDay.format(parseDateKey(date)))
        : h('span.nu-date-sub.link', icon('history', { size: 13, stroke: 2.4 }), 'Zu heute springen')),
    h('button.nu-date-arrow', { type: 'button', 'aria-label': 'Nächster Tag', disabled: isToday, onclick: () => go(addDays(date, 1)) }, icon('chevronRight', { size: 22, stroke: 2.4 })),
  );
}

// ---------------------------------------------------------------- Zusammenfassung

let ringSeq = 0;
function kcalRing(from, size = 132, strokeW = 14) {
  const r = (size - strokeW) / 2;
  const c = 2 * Math.PI * r;
  const id = 'nu-rg-' + (++ringSeq);
  const off = (v) => (c * (1 - clamp(v, 0, 1))).toFixed(2);
  const half = size / 2;
  const wrap = h('div.nu-ring', { style: `width:${size}px;height:${size}px` });
  wrap.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffa64d"/><stop offset="1" stop-color="#ff4d1f"/></linearGradient></defs>
    <circle class="nu-ring-track" cx="${half}" cy="${half}" r="${r}" fill="none" stroke-width="${strokeW}"/>
    <circle class="nu-ring-prog" cx="${half}" cy="${half}" r="${r}" fill="none" stroke="url(#${id})" stroke-width="${strokeW}" stroke-linecap="round"
      stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${off(from)}" transform="rotate(-90 ${half} ${half})"/>
    <circle class="nu-ring-over" cx="${half}" cy="${half}" r="${r}" fill="none" stroke-width="${strokeW}" stroke-linecap="round"
      stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${off(from - 1)}" transform="rotate(-90 ${half} ${half})"/>
  </svg>`;
  const prog = wrap.querySelector('.nu-ring-prog');
  const over = wrap.querySelector('.nu-ring-over');
  const apply = (v) => {
    prog.style.strokeDashoffset = off(v) + 'px';
    prog.style.opacity = v > 0.004 ? '1' : '0';
    over.style.strokeDashoffset = off(v - 1) + 'px';
    over.style.opacity = v > 1.004 ? '1' : '0';
  };
  apply(from);
  wrap.animateTo = apply;
  return wrap;
}

function summaryCard(date, tot, targets, anims) {
  const goal = targets ? targets.kcal : 0;
  const eaten = Math.round(tot.kcal);
  const ratio = goal ? eaten / goal : 0;
  const remaining = goal - eaten;
  const over = goal > 0 && remaining < 0;
  const same = lastViz.date === date;

  const narrow = window.innerWidth < 360;
  const ring = kcalRing(same ? lastViz.ring : 0, narrow ? 112 : 132, narrow ? 12 : 14);
  ring.appendChild(h('div.nu-ring-center',
    h('strong', fmtKcal(eaten)),
    h('span', 'kcal gegessen')));
  anims.push(() => ring.animateTo(ratio));

  const main = goal
    ? h('div.nu-sum-main',
        h('div.nu-sum-label' + (over ? '.over' : ''), over ? 'Drüber' : 'Noch übrig'),
        h('div.nu-sum-big' + (over ? '.over' : ''), fmtKcal(Math.abs(remaining)), h('small', 'kcal')),
        h('button.nu-goal-chip', { type: 'button', onclick: () => openTargetsSheet(), 'aria-label': 'Tagesziele anpassen' },
          icon('target', { size: 15, stroke: 2.2 }), h('span', h('span.nu-narrow-hide', 'Ziel '), `${fmtKcal(goal)} kcal`), icon('chevronRight', { size: 14, stroke: 2.4, cls: 'nu-narrow-hide' })))
    : h('div.nu-sum-main',
        h('div.nu-sum-label', 'Kein Tagesziel'),
        h('p.nu-sum-text', 'Mit einem Kalorienziel siehst du hier, wie viel noch übrig ist.'),
        h('button.nu-goal-chip.accent', { type: 'button', onclick: () => openTargetsSheet() },
          icon('target', { size: 15, stroke: 2.2 }), h('span', 'Ziel festlegen'), icon('chevronRight', { size: 14, stroke: 2.4 })));

  const macroEls = MACROS.map((m) => {
    const val = num(tot[m.key]);
    const tgt = targets ? num(targets[m.key]) : 0;
    const pct = tgt ? clamp(val / tgt, 0, 1) * 100 : 0;
    const fromPct = same && lastViz.macros[m.key] != null ? lastViz.macros[m.key] : 0;
    const fill = h('span', { style: `width:${fromPct}%` });
    anims.push(() => { fill.style.width = pct + '%'; });
    return h('div.nu-macro', { style: `--c:${m.color}` },
      h('div.nu-macro-head', h('span', m.label)),
      h('div.nu-macro-val', h('strong', fmtG(val)), tgt ? ` / ${fmtG(tgt)} g` : ' g'),
      h('div.nu-bar', fill));
  });

  anims.push(() => {
    lastViz.date = date;
    lastViz.ring = ratio;
    lastViz.macros = Object.fromEntries(MACROS.map((m) => [m.key, targets && targets[m.key] ? clamp(num(tot[m.key]) / targets[m.key], 0, 1) * 100 : 0]));
  });

  return h('div.card.nu-summary',
    h('div.nu-sum-top', ring, main),
    h('div.nu-macros', macroEls));
}

function profileHintCard() {
  const miss = missingProfileFields();
  return h('div.card.nu-hint-card',
    h('div.nu-hint-head',
      h('span.nu-hint-icon', icon('target', { size: 22 })),
      h('div',
        h('h3', 'Profil vervollständigen, um dein Kalorienziel zu berechnen'),
        h('p', (miss.length ? `Es fehlt: ${miss.join(', ')}. ` : '') + 'Oder leg dein Ziel einfach selbst fest.'))),
    h('div.nu-hint-actions',
      h('button.btn.btn-tinted.btn-small', { type: 'button', onclick: () => navigate('#/profile') }, 'Zum Profil'),
      h('button.btn.btn-secondary.btn-small', { type: 'button', onclick: () => openTargetsSheet({ mode: 'manual' }) }, 'Ziel selbst festlegen')));
}

// ---------------------------------------------------------------- Mahlzeiten

function mealCard(meal, date, entries, prevEntries) {
  const tot = totalsOf(entries);
  const today = todayKey();
  const prevLabel = date === today ? 'Gestern' : 'Vortag';

  // „Gestern wiederholen“ nur anbieten, wenn vom Vortag noch etwas fehlt (und nur das Fehlende übernehmen)
  const missing = missingFromPrev(prevEntries, entries);
  const canRepeat = missing.length > 0;

  return h('div.card.nu-meal', { style: `--meal:${meal.color}`, dataset: { meal: meal.key } },
    h('div.nu-meal-head',
      h('span.nu-meal-icon', svgIcon(meal.svg, 20, 2)),
      h('div.nu-meal-title',
        h('h3', meal.label),
        h('span.nu-meal-sub', entries.length
          ? `E ${fmtG(tot.protein)} g · K ${fmtG(tot.carbs)} g · F ${fmtG(tot.fat)} g`
          : 'Noch nichts eingetragen')),
      entries.length ? h('span.nu-meal-kcal', fmtKcal(tot.kcal), h('small', 'kcal')) : null),
    entries.length ? h('div.nu-entries', entries.map((e) => entryRow(e))) : null,
    h('div.nu-meal-foot',
      h('button.nu-add-btn', { type: 'button', onclick: () => openAddSheet({ meal: meal.key, date }) },
        icon('plus', { size: 18, stroke: 2.6 }), h('span', 'Hinzufügen')),
      canRepeat
        ? h('button.nu-repeat-btn', {
            type: 'button',
            'aria-label': `${prevLabel} wiederholen: ${plural(missing.length, 'Eintrag', 'Einträge')}`,
            onclick: () => repeatMeal(meal, missing, date),
          }, icon('repeat', { size: 15, stroke: 2.2 }), h('span', `${prevLabel} wiederholen`))
        : null),
  );
}

function entryRow(e) {
  return h('button.nu-entry' + (freshIds.has(e.id) ? '.nu-entry-new' : ''), { type: 'button', onclick: () => openEntrySheet(e) },
    h('span.nu-entry-main',
      h('span.nu-entry-name', e.name || 'Eintrag'),
      h('span.nu-entry-sub', `${entryAmountLabel(e)} · ${fmtG(e.protein)} g Eiweiß`)),
    h('span.nu-entry-kcal', fmtKcal(e.kcal), h('small', ' kcal')));
}

/** Einträge des Vortags, die (gleicher Name, Menge, kcal) im aktuellen Tag noch fehlen – mengenbewusst. */
function missingFromPrev(prevEntries, entries) {
  const sig = (e) => `${fold(e.name)}|${Math.round(num(e.amount))}|${Math.round(num(e.kcal))}`;
  const have = new Map();
  for (const e of entries) have.set(sig(e), (have.get(sig(e)) || 0) + 1);
  const out = [];
  for (const e of prevEntries) {
    const k = sig(e);
    if (have.get(k) > 0) have.set(k, have.get(k) - 1);
    else out.push(e);
  }
  return out;
}

function repeatMeal(meal, prevEntries, date) {
  const copies = prevEntries.map((e) => {
    const c = deepClone(e);
    delete c.id; delete c.createdAt; delete c.updatedAt;
    c.date = date;
    return c;
  });
  const saved = store.putMany('foodLog', copies);
  markFresh(saved);
  notify(`${plural(saved.length, 'Eintrag', 'Einträge')} zu ${meal.label} übernommen`, {
    duration: 5000,
    action: { label: 'Rückgängig', onclick: () => saved.forEach((x) => store.remove('foodLog', x.id)) },
  });
}

// ---------------------------------------------------------------- Woche

/** Ganze Tage zwischen zwei Datumsschlüsseln (b − a). */
function daysBetween(a, b) { return Math.round((parseDateKey(b) - parseDateKey(a)) / 864e5); }

function weekSection(date, today, all, targets, go) {
  // Stabile 7-Tage-Blöcke, die mit heute enden: Antippen eines Tages verschiebt die Grafik nicht.
  const block = Math.max(0, Math.floor(daysBetween(date, today) / 7));
  const end = addDays(today, -7 * block);
  const start = addDays(end, -6);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const byDay = new Map(days.map((d) => [d, { kcal: 0, protein: 0, n: 0 }]));
  for (const e of all) {
    const v = byDay.get(e.date);
    if (!v) continue;
    v.kcal += num(e.kcal); v.protein += num(e.protein); v.n++;
  }
  const goal = targets ? targets.kcal : 0;
  const vals = days.map((d) => byDay.get(d));
  const maxV = Math.max(goal, ...vals.map((v) => v.kcal)) * 1.15 || 1;
  const BAR_H = 112;
  const logged = days.filter((d, i) => vals[i].n > 0 && d <= today);
  const avgK = logged.length ? sum(logged, (d) => byDay.get(d).kcal) / logged.length : null;
  const avgP = logged.length ? sum(logged, (d) => byDay.get(d).protein) / logged.length : null;

  const s = parseDateKey(start), e = parseDateKey(end);
  const range = s.getMonth() === e.getMonth()
    ? `${s.getDate()}.–${e.getDate()}. ${fmtMonthShort.format(e)}`
    : `${s.getDate()}. ${fmtMonthShort.format(s)} – ${e.getDate()}. ${fmtMonthShort.format(e)}`;

  const bars = days.map((d, i) => {
    const v = vals[i];
    const future = d > today;
    const hPct = v.kcal > 0 ? Math.max(4, (v.kcal / maxV) * 100) : 0;
    const overGoal = goal && v.kcal > goal * 1.1;
    return h('button.nu-wday' + (d === date ? '.sel' : '') + (future ? '.future' : '') + (d === today ? '.today' : ''), {
      type: 'button', disabled: future,
      'aria-label': `${fmtLongDay.format(parseDateKey(d))}: ${fmtKcal(v.kcal)} kcal`,
      onclick: () => go(d),
    },
      h('span.nu-wcol', { style: `height:${BAR_H}px` },
        d === date && v.kcal > 0 ? h('span.nu-wval', { style: `bottom:calc(${hPct}% + 4px)` }, fmtKcal(v.kcal)) : null,
        h('span.nu-wfill' + (overGoal ? '.over' : ''), { style: `height:${hPct}%` })),
      h('span.nu-wlabel', fmtWd.format(parseDateKey(d)).replace('.', '')));
  });

  const goalLine = goal
    ? h('div.nu-wgoal', { style: `top:${(BAR_H * (1 - goal / maxV)).toFixed(1)}px` })
    : null;

  const stat = (label, value, unit) => h('div.nu-wstat',
    h('span.nu-wstat-label', label),
    h('span.nu-wstat-value', value, unit ? h('small', unit) : null));

  return h('section.section',
    h('h2.section-title', block === 0 ? 'Letzte 7 Tage' : 'Woche', h('span.nu-week-range', range)),
    h('div.card.nu-week',
      goal ? h('div.nu-wlegend', h('i'), `Ziel ${fmtKcal(goal)} kcal`) : null,
      h('div.nu-wchart', goalLine, h('div.nu-wdays', bars)),
      h('div.nu-wstats',
        stat('Ø Kalorien', avgK != null ? fmtKcal(avgK) : '–', avgK != null ? 'kcal' : ''),
        stat('Ø Eiweiß', avgP != null ? fmtG(avgP) : '–', avgP != null ? 'g' : ''),
        stat('Erfasst', `${logged.length}/7`, 'Tage')),
      goal ? null : h('p.nu-week-note', 'Leg ein Tagesziel fest, um die Ziellinie zu sehen.')));
}

function settingsSection(targets) {
  const cf = customFoods().length;
  return section('Einstellungen',
    listGroup(
      listRow({
        title: 'Tagesziele',
        subtitle: targets
          ? `${fmtKcal(targets.kcal)} kcal · ${targets.mode === 'manual' ? 'eigene Werte' : 'automatisch berechnet'}`
          : 'Noch nicht festgelegt',
        iconName: 'target', iconColor: 'var(--accent)',
        onclick: () => openTargetsSheet(),
      }),
      listRow({
        title: 'Eigene Lebensmittel',
        subtitle: cf ? null : 'Produkte mit eigenen Nährwerten',
        value: cf ? String(cf) : null,
        iconName: 'edit', iconColor: '#2fb35a',
        onclick: () => navigate('#/nutrition/foods'),
      }),
    ));
}

// ===========================================================================
// Mengen-Editor (Portionen + Stepper + Live-Vorschau) – fürs Hinzufügen und Bearbeiten
// ===========================================================================

function amountEditor(food, init, onChange) {
  const unit = food.unit === 'ml' ? 'ml' : 'g';
  const portions = (food.portions || []).filter((p) => p && num(p.amount) > 0);
  let mode = -1; // -1 = Gramm/Milliliter, sonst Index der Portion
  let count = 1;
  let base = num(init && init.amount) > 0 ? r1(init.amount) : 100;
  if (init && init.portion) {
    const i = portions.findIndex((p) => p.label === init.portion.label && num(p.amount) === num(init.portion.amount));
    if (i >= 0) { mode = i; count = num(init.portion.count) || 1; }
  }
  const smallStep = num(portions[0] && portions[0].amount) > 0 && num(portions[0].amount) <= 20;

  const chipsEl = h('div.chips.nu-portion-chips');
  const stepWrap = h('div.nu-step-wrap');
  const equiv = h('div.nu-equiv');
  const preview = h('div.nu-preview');
  let stepEl = null;

  const amount = () => (mode >= 0 ? num(portions[mode].amount) * count : base);
  function result() {
    const a = r1(amount());
    const p = mode >= 0 ? { label: portions[mode].label, amount: num(portions[mode].amount), count } : null;
    return { amount: a, unit, portion: p, ...calcFor(food, a) };
  }

  function renderChips() {
    const chip = (i, label) => h('button.chip' + (mode === i ? '.active' : ''), {
      type: 'button',
      onclick: () => {
        if (mode === i) return;
        if (i === -1) base = r1(amount());
        else count = 1;
        mode = i;
        renderChips(); renderStepper(); update();
      },
    }, label);
    mount(chipsEl,
      chip(-1, unit === 'ml' ? 'Milliliter' : 'Gramm'),
      portions.map((p, i) => chip(i, `1 ${p.label} (${fmtAmount(p.amount)} ${unit})`)));
  }

  function renderStepper() {
    const isP = mode >= 0;
    stepEl = stepper({
      value: isP ? count : base,
      step: isP ? 0.5 : (smallStep ? 5 : 10),
      min: isP ? 0.5 : 0,
      max: isP ? 50 : 5000,
      digits: 1,
      unit: isP ? portionWord(portions[mode].label, count) : unit,
      label: 'Menge',
      onchange: (v) => { if (isP) count = v == null ? 0 : v; else base = v == null ? 0 : v; update(); },
    });
    stepEl.classList.add('nu-stepper');
    fitInput(stepEl.input);
    stepEl.input.addEventListener('input', () => {
      const v = parseNum(stepEl.input.value);
      const val = Number.isNaN(v) || v < 0 ? 0 : Math.min(isP ? 50 : 5000, v);
      if (isP) count = val; else base = val;
      update();
    });
    mount(stepWrap, stepEl);
  }

  function update() {
    const r = result();
    if (stepEl) fitInput(stepEl.input);
    if (mode >= 0 && stepEl) {
      const u = stepEl.querySelector('.stepper-unit');
      if (u) u.textContent = portionWord(portions[mode].label, count);
    }
    mount(equiv, mode >= 0 ? `= ${fmtAmount(r.amount)} ${unit}` : `${fmtKcal(food.kcal)} kcal je 100 ${unit}`);
    const targets = getTargets();
    const pct = targets && targets.kcal ? Math.round((r.kcal / targets.kcal) * 100) : null;
    mount(preview,
      h('div.nu-pv-top',
        h('div.nu-pv-kcal', h('strong', fmtKcal(r.kcal)), h('span', 'kcal')),
        pct != null ? h('div.nu-pv-pct', `${pct} % deines Tagesziels`) : null),
      h('div.nu-pv-macros', MACROS.map((m) => h('div.nu-pv-macro', { style: `--c:${m.color}` },
        h('span.nu-pv-val', `${fmtG(r[m.key])} g`),
        h('span.nu-pv-label', m.label)))));
    onChange && onChange(r);
  }

  renderChips(); renderStepper(); update();
  const el = h('div.nu-amount-editor',
    portions.length ? chipsEl : null,
    stepWrap,
    equiv,
    preview);
  return { el, result, focus: () => stepEl && stepEl.input.focus() };
}

function foodHead(food) {
  const cat = catOf(food);
  return h('div.nu-food-head',
    h('span.nu-dot.nu-dot-l', { style: `--c:${cat.color}` }, (food.name || '?').slice(0, 1).toUpperCase()),
    h('div.nu-food-head-main',
      h('h3', food.name),
      h('p', food.derived ? 'Aus deinem Eintrag' : cat.label),
      // Geschützte Leerzeichen: Zahl und Einheit bleiben beim Umbruch zusammen.
      h('p.nu-food-head-per', `${fmtKcal(food.kcal)}\u00a0kcal · E\u00a0${fmtG(food.protein)}\u00a0g · K\u00a0${fmtG(food.carbs)}\u00a0g · F\u00a0${fmtG(food.fat)}\u00a0g je\u00a0100\u00a0${food.unit === 'ml' ? 'ml' : 'g'}`)));
}

function foodDot(food) {
  const cat = catOf(food);
  return h('span.nu-dot', { style: `--c:${cat.color}` }, (food.name || '?').slice(0, 1).toUpperCase());
}

function mealSegment(value, onchange) {
  return segmented({ options: MEALS.map((m) => ({ value: m.key, label: m.short })), value, onchange, cls: 'nu-meal-seg' });
}

// ===========================================================================
// Hinzufügen-Sheet
// ===========================================================================

function defaultMealNow() {
  const hr = new Date().getHours() + new Date().getMinutes() / 60;
  if (hr >= 4 && hr < 10.5) return 'fruehstueck';
  if (hr >= 10.5 && hr < 14.5) return 'mittag';
  if (hr >= 17 && hr < 21.5) return 'abend';
  return 'snack';
}

function openAddSheet({ meal = defaultMealNow(), date = todayKey() } = {}) {
  const st = { meal, query: '', cat: null, added: [], view: 'list', scroll: 0, food: null, editor: null };
  const usage = usageCounts();
  let recents = recentEntries(12);
  const ai = hasApiKey();

  // --- Kopf: Mahlzeit + Suche
  const mealSegList = mealSegment(st.meal, (v) => { st.meal = v; });
  const search = h('input.input.nu-search-input', {
    type: 'search', placeholder: 'Lebensmittel suchen', autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off',
    spellcheck: 'false', enterkeyhint: 'search', 'aria-label': 'Lebensmittel suchen',
  });
  const clearBtn = h('button.nu-search-clear', {
    type: 'button', 'aria-label': 'Suche leeren', hidden: true,
    onclick: () => { search.value = ''; st.query = ''; clearBtn.hidden = true; renderList(); search.focus(); },
  }, icon('x', { size: 13, stroke: 3 }));
  search.addEventListener('input', () => { st.query = search.value; clearBtn.hidden = !st.query; renderList(); });
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter') search.blur(); });

  const toolBtn = (ic, label, onclick, cls = '') => h('button.nu-tool' + cls, { type: 'button', onclick },
    h('span.nu-tool-icon', icon(ic, { size: 20, stroke: 2.2 })), h('span.nu-tool-label', label));
  const tools = h('div.nu-tools' + (ai ? '.three' : ''),
    toolBtn('bolt', 'Schnell­eintrag', () => quick()),
    toolBtn('plus', 'Eigenes Lebens­mittel', () => createFood()),
    ai ? toolBtn('sparkles', 'Mit Claude schätzen', () => claude(), '.ai') : null);

  const chips = h('div.chips.scroll.nu-cat-chips');
  const listEl = h('div.nu-list');
  const listView = h('div.nu-add',
    h('div.nu-add-top', mealSegList, h('div.search-field.nu-search', icon('search', { size: 18 }), search, clearBtn), chips),
    tools,
    listEl);

  const footer = h('div.nu-add-footer');
  const title = date === todayKey() ? 'Hinzufügen' : `Hinzufügen · ${formatRelativeDay(date)}`;
  const s = nuSheet({ title, full: true, content: listView, actions: [footer] });
  s.panel.classList.add('nu-add-sheet');
  const actionsBar = footer.parentElement;

  function quick(name = st.query.trim()) {
    openQuickSheet({ meal: st.meal, date, name, onSaved: (e) => { registerAdded([e]); if (st.view === 'list') showList(true); } });
  }
  function createFood(name = st.query.trim()) {
    openFoodEditor({ name, onSaved: (food) => showAmount(food) });
  }
  function claude(text = st.query.trim()) {
    openClaudeSheet({ meal: st.meal, date, text, onAdded: (list) => { registerAdded(list); showList(true); } });
  }

  function registerAdded(list) {
    st.added.push(...list);
    markFresh(list);
    updateFooter();
  }

  // --- Kategorien
  function renderChips() {
    const keys = Object.keys(FOOD_CATEGORIES).filter((k) => k !== 'eigene' || customFoods().length);
    mount(chips,
      h('button.chip' + (!st.cat ? '.active' : ''), { type: 'button', onclick: () => { st.cat = null; renderChips(); renderList(); } }, 'Alle'),
      keys.map((k) => h('button.chip' + (st.cat === k ? '.active' : ''), {
        type: 'button',
        onclick: () => { st.cat = st.cat === k ? null : k; renderChips(); renderList(); s.body.scrollTop = 0; },
      }, FOOD_CATEGORIES[k].label)));
  }

  // --- Liste
  const heading = (text, extra) => h('div.nu-list-heading', h('span', text), extra || null);

  function foodRow(food) {
    const p = (food.portions || [])[0];
    const meta = `${fmtKcal(food.kcal)} kcal / 100 ${food.unit === 'ml' ? 'ml' : 'g'}` + (p ? ` · 1 ${p.label} = ${fmtAmount(p.amount)} ${food.unit === 'ml' ? 'ml' : 'g'}` : '');
    return h('button.nu-food', { type: 'button', onclick: () => showAmount(food) },
      foodDot(food),
      h('span.nu-food-main', h('span.nu-food-name', food.name), h('span.nu-food-meta', meta)),
      icon('chevronRight', { size: 16, cls: 'nu-food-chev' }));
  }

  function recentRow(e) {
    const food = foodFromEntry(e);
    const dotFood = food || { name: e.name, category: 'eigene', id: e.foodId };
    const addBtn = h('button.nu-quick-add', {
      type: 'button', 'aria-label': `${e.name} hinzufügen (${entryAmountLabel(e)})`,
      onclick: (ev) => {
        ev.stopPropagation();
        const c = deepClone(e);
        delete c.id; delete c.createdAt; delete c.updatedAt;
        c.date = date; c.meal = st.meal;
        const saved = store.put('foodLog', c);
        registerAdded([saved]);
        notify(`${e.name} hinzugefügt`);
        addBtn.classList.add('done');
        mount(addBtn, icon('check', { size: 18, stroke: 3 }));
        setTimeout(() => { addBtn.classList.remove('done'); mount(addBtn, icon('plus', { size: 18, stroke: 2.6 })); }, 1400);
      },
    }, icon('plus', { size: 18, stroke: 2.6 }));
    return h('div.nu-food-row',
      h('button.nu-food', {
        type: 'button',
        onclick: () => (food ? showAmount(food, { amount: e.amount, portion: e.portion || null }) : quickFromEntry(e)),
      },
        foodDot(dotFood),
        h('span.nu-food-main', h('span.nu-food-name', e.name), h('span.nu-food-meta', `${entryAmountLabel(e)} · ${fmtKcal(e.kcal)} kcal`))),
      addBtn);
  }

  function quickFromEntry(e) {
    openQuickSheet({
      meal: st.meal, date, name: e.name, init: e,
      onSaved: (x) => { registerAdded([x]); },
    });
  }

  function noResults(q) {
    return h('div.nu-noresults',
      h('div.nu-noresults-icon', icon('search', { size: 26, stroke: 2 })),
      h('h3', `Nichts gefunden für „${q}“`),
      h('p', 'Trag es schnell mit Kalorien ein oder leg es mit den Werten von der Packung an.'));
  }

  function moreOptions(q) {
    return h('div.nu-more',
      h('div.nu-list-heading', h('span', 'Nicht dabei?')),
      h('div.nu-more-btns',
        h('button.nu-more-btn', { type: 'button', onclick: () => quick(q) }, icon('bolt', { size: 18 }), h('span', `„${q}“ schnell eintragen`)),
        h('button.nu-more-btn', { type: 'button', onclick: () => createFood(q) }, icon('plus', { size: 18 }), h('span', `„${q}“ als eigenes Lebensmittel anlegen`)),
        ai ? h('button.nu-more-btn.ai', { type: 'button', onclick: () => claude(q) }, icon('sparkles', { size: 18 }), h('span', `„${q}“ mit Claude schätzen`)) : null));
  }

  function renderList() {
    const q = st.query.trim();
    tools.hidden = !!q || !!st.cat;
    const parts = [];
    if (!q && !st.cat) {
      if (recents.length) parts.push(heading('Zuletzt gegessen'), ...recents.map(recentRow));
      const cf = customFoods().sort((a, b) => a.name.localeCompare(b.name, 'de'));
      if (cf.length) parts.push(heading('Eigene Lebensmittel'), ...cf.map(foodRow));
      for (const [key, cat] of Object.entries(FOOD_CATEGORIES)) {
        if (key === 'eigene') continue;
        const list = FOODS.filter((f) => f.category === key);
        if (list.length) parts.push(heading(cat.label), ...list.map(foodRow));
      }
    } else {
      const { foods: res, partial } = searchFoods(q, st.cat, usage);
      if (res.length) {
        parts.push(heading(!q ? FOOD_CATEGORIES[st.cat].label : partial ? 'Ähnliche Treffer' : (res.length === 1 ? '1 Treffer' : `${res.length} Treffer`)));
        parts.push(...res.slice(0, 80).map(foodRow));
      } else {
        parts.push(q ? noResults(q) : h('p.nu-empty-line', 'In dieser Kategorie ist noch nichts.'));
      }
      if (q) parts.push(moreOptions(q));
    }
    mount(listEl, parts);
  }

  // --- Mengenansicht
  function showAmount(food, initial) {
    if (st.view === 'list') st.scroll = s.body.scrollTop;
    st.view = 'amount';
    st.food = food;
    const mealSegAmount = mealSegment(st.meal, (v) => { st.meal = v; mealSegList.setValue(v); });
    st.editor = amountEditor(food, initial || defaultInitial(food), () => updateFooter());
    const view = h('div.nu-amount',
      h('button.nu-back', { type: 'button', onclick: () => showList(false) }, icon('chevronLeft', { size: 20, stroke: 2.4 }), h('span', 'Zurück')),
      foodHead(food),
      st.editor.el,
      h('div.nu-field-label', 'Mahlzeit'),
      mealSegAmount,
      isCustom(food) && food.id ? h('button.nu-link-btn', { type: 'button', onclick: () => openFoodEditor({ food, onSaved: (f) => showAmount(f), onDeleted: () => showList(false) }) }, icon('edit', { size: 16 }), 'Lebensmittel bearbeiten') : null);
    s.setContent(view);
    s.body.scrollTop = 0;
    updateFooter();
  }

  function submitAmount() {
    const food = st.food;
    const r = st.editor.result();
    if (!(r.amount > 0)) { toast('Bitte eine Menge eingeben', { type: 'error' }); return; }
    const entry = { date, meal: st.meal, name: food.name, amount: r.amount, unit: r.unit, kcal: r.kcal, protein: r.protein, carbs: r.carbs, fat: r.fat };
    if (food.id) entry.foodId = food.id;
    if (r.portion) entry.portion = r.portion;
    const saved = store.put('foodLog', entry);
    registerAdded([saved]);
    notify(`${food.name} hinzugefügt`);
    showList(true);
  }

  function showList(clear) {
    st.view = 'list';
    st.food = null;
    if (clear) {
      st.query = ''; search.value = ''; clearBtn.hidden = true;
      recents = recentEntries(12);
    }
    mealSegList.setValue(st.meal);
    s.setContent(listView);
    renderChips();
    renderList();
    s.body.scrollTop = clear ? 0 : st.scroll || 0;
    updateFooter();
  }

  function updateFooter() {
    if (st.view === 'amount') {
      const r = st.editor ? st.editor.result() : null;
      mount(footer, h('button.btn.btn-primary.btn-large.btn-block', { type: 'button', disabled: !r || !(r.amount > 0), onclick: submitAmount },
        icon('plus', { size: 20, stroke: 2.6 }), `Hinzufügen · ${fmtKcal(r ? r.kcal : 0)} kcal`));
      actionsBar.hidden = false;
    } else if (st.added.length) {
      const k = sum(st.added, (e) => e.kcal);
      mount(footer,
        h('div.nu-done-info',
          h('span.nu-done-check', icon('check', { size: 16, stroke: 3 })),
          h('span', h('strong', plural(st.added.length, 'Eintrag', 'Einträge')), h('span', ` · ${fmtKcal(k)} kcal`))),
        h('button.btn.btn-primary.nu-done-btn', { type: 'button', onclick: () => s.close() }, 'Fertig'));
      actionsBar.hidden = false;
    } else {
      mount(footer);
      actionsBar.hidden = true;
    }
  }

  renderChips();
  renderList();
  updateFooter();
  return s;
}

// ===========================================================================
// Schnelleintrag
// ===========================================================================

function numField(value, unit, { placeholder = '0', label } = {}) {
  const input = selectOnFocus(h('input.input.nu-num-input', {
    type: 'text', inputmode: 'decimal', enterkeyhint: 'done', autocomplete: 'off',
    value: num(value) > 0 ? fmtNum(value, 1).replace(/\./g, '') : '', placeholder, 'aria-label': label || unit,
  }));
  const el = h('div.nu-num', input, h('span.nu-num-unit', unit));
  el.input = input;
  el.get = () => { const v = parseNum(input.value); return Number.isNaN(v) ? null : v; };
  return el;
}

/** Felder für Name/kcal/Makros (Schnelleintrag & Bearbeiten). values() → Objekt oder null (mit Fehlermeldung). */
function quickFields(init = {}) {
  const name = h('input.input', { type: 'text', value: init.name && init.name !== 'Schnelleintrag' ? init.name : '', placeholder: 'z. B. Kantinenessen', maxlength: 80, autocomplete: 'off', enterkeyhint: 'next' });
  const kcal = numField(init.kcal, 'kcal', { label: 'Kalorien' });
  kcal.classList.add('nu-num-big');
  const mac = MACROS.map((m) => ({ m, f: numField(init[m.key], 'g', { label: m.label }) }));
  const hint = h('p.nu-calc-hint');
  const update = () => {
    const k = kcal.get();
    const fromMacros = 4 * (mac[0].f.get() || 0) + 4 * (mac[1].f.get() || 0) + 9 * (mac[2].f.get() || 0);
    if (k == null && fromMacros > 0) mount(hint, `Aus den Makros berechnet: ${fmtKcal(fromMacros)} kcal`);
    else if (k != null && fromMacros > 0 && Math.abs(fromMacros - k) > Math.max(60, k * 0.25)) mount(hint, `Hinweis: Die Makros ergeben ${fmtKcal(fromMacros)} kcal.`);
    else mount(hint);
  };
  [kcal, ...mac.map((x) => x.f)].forEach((f) => f.input.addEventListener('input', update));
  update();

  const el = h('div.nu-quick',
    field('Bezeichnung', name),
    h('label.field', h('span.field-label', 'Kalorien'), kcal),
    h('div.nu-field-label', 'Makros (optional)'),
    h('div.nu-macro-inputs', mac.map(({ m, f }) => h('label.nu-macro-input', { style: `--c:${m.color}` },
      h('span.nu-mi-label', h('i'), m.label), f))),
    hint);

  function values() {
    const p = mac[0].f.get(), c = mac[1].f.get(), f = mac[2].f.get();
    let k = kcal.get();
    if ([k, p, c, f].some((v) => v != null && v < 0)) { toast('Bitte keine negativen Werte', { type: 'error' }); return null; }
    if (k == null) k = 4 * (p || 0) + 4 * (c || 0) + 9 * (f || 0);
    if (!(k > 0)) { toast('Bitte die Kalorien eingeben', { type: 'error' }); kcal.input.focus(); return null; }
    if (k > 10000) { toast('Das sind sehr viele Kalorien – bitte prüfen', { type: 'error' }); return null; }
    return { name: name.value.trim() || 'Schnelleintrag', kcal: Math.round(k), protein: r1(p || 0), carbs: r1(c || 0), fat: r1(f || 0) };
  }
  return { el, values, name, kcal };
}

function openQuickSheet({ meal, date, name = '', init = null, onSaved } = {}) {
  let m = meal;
  const q = quickFields(init ? { ...init, name: init.name || name } : { name });
  const seg = mealSegment(m, (v) => { m = v; });
  const save = () => {
    const v = q.values();
    if (!v) return;
    const entry = store.put('foodLog', { date, meal: m, name: v.name, amount: 1, unit: 'portion', quick: true, kcal: v.kcal, protein: v.protein, carbs: v.carbs, fat: v.fat });
    s.close();
    notify(`${v.name} eingetragen`);
    onSaved && onSaved(entry);
  };
  const s = nuSheet({
    title: 'Schnelleintrag',
    content: h('div.nu-form',
      h('p.nu-sheet-intro', 'Für Gerichte ohne Nährwertangaben – trag einfach die Kalorien ein. Makros sind optional.'),
      q.el,
      h('div.nu-field-label', 'Mahlzeit'),
      seg),
    actions: [
      h('button.btn.btn-secondary', { type: 'button', onclick: () => s.close() }, 'Abbrechen'),
      h('button.btn.btn-primary', { type: 'button', onclick: save }, 'Eintragen'),
    ],
  });
  return s;
}

// ===========================================================================
// Eintrag bearbeiten / verschieben / löschen
// ===========================================================================

function openEntrySheet(entry) {
  const food = foodFromEntry(entry);
  let meal = mealOf(entry.meal).key;
  let editor = null, quick = null;
  const saveBtn = h('button.btn.btn-primary', { type: 'button', onclick: () => save() }, 'Speichern');
  if (food) editor = amountEditor(food, { amount: entry.amount, portion: entry.portion || null }, (r) => { saveBtn.disabled = !(r.amount > 0); });
  else quick = quickFields(entry);
  const seg = mealSegment(meal, (v) => { meal = v; });

  const delBtn = h('button.btn.btn-danger-tinted.nu-del-btn', { type: 'button', 'aria-label': 'Eintrag löschen', title: 'Löschen', onclick: () => del() }, icon('trash', { size: 20 }));

  const s = nuSheet({
    title: entry.name || 'Eintrag',
    content: h('div.nu-form.nu-edit',
      h('p.nu-edit-sub', `${formatRelativeDay(entry.date)} · ${mealOf(entry.meal).label}` + (entry.source === 'claude' ? ' · von Claude geschätzt' : '')),
      editor ? editor.el : quick.el,
      h('div.nu-field-label', 'Mahlzeit'),
      seg),
    actions: [delBtn, saveBtn],
  });
  s.panel.classList.add('nu-edit-sheet');

  function save() {
    const cur = store.get('foodLog', entry.id);
    if (!cur) { s.close(); return; }
    const next = deepClone(cur);
    next.meal = meal;
    let changed = false;
    if (editor) {
      const r = editor.result();
      if (!(r.amount > 0)) { toast('Bitte eine Menge eingeben', { type: 'error' }); return; }
      changed = r.amount !== num(cur.amount) || JSON.stringify(r.portion || null) !== JSON.stringify(cur.portion || null);
      Object.assign(next, { amount: r.amount, unit: r.unit, kcal: r.kcal, protein: r.protein, carbs: r.carbs, fat: r.fat });
      if (r.portion) next.portion = r.portion; else delete next.portion;
    } else {
      const v = quick.values();
      if (!v) return;
      changed = ['name', 'kcal', 'protein', 'carbs', 'fat'].some((k) => v[k] !== cur[k]);
      Object.assign(next, v);
    }
    const moved = meal !== mealOf(cur.meal).key;
    store.put('foodLog', next);
    s.close();
    notify(moved && !changed ? `Zu ${mealOf(meal).label} verschoben` : 'Gespeichert');
  }

  async function del() {
    const ok = await confirmDialog({
      title: 'Eintrag löschen?',
      text: `„${entry.name}“ wird aus deinem Ernährungstagebuch entfernt.`,
      confirmLabel: 'Löschen', danger: true,
    });
    if (!ok) return;
    const old = store.get('foodLog', entry.id);
    store.remove('foodLog', entry.id);
    s.close();
    if (old) notify('Eintrag gelöscht', { type: 'info', duration: 5000, action: { label: 'Rückgängig', onclick: () => store.put('foodLog', old) } });
  }
  return s;
}

// ===========================================================================
// Eigenes Lebensmittel anlegen / bearbeiten
// ===========================================================================

function openFoodEditor({ food = null, name = '', onSaved, onDeleted } = {}) {
  const isEdit = !!(food && food.id && isCustom(food));
  let unit = (food && food.unit) || 'g';
  const nameInput = h('input.input', { type: 'text', value: isEdit ? food.name : name, placeholder: 'z. B. Lieblingsmüsli', maxlength: 80, autocomplete: 'off' });
  const kcal = numField(isEdit ? food.kcal : null, 'kcal', { label: 'Kalorien' });
  kcal.classList.add('nu-num-big');
  const mac = MACROS.map((m) => ({ m, f: numField(isEdit ? food[m.key] : null, 'g', { label: m.label }) }));
  const p0 = isEdit && food.portions && food.portions[0];
  const pLabel = h('input.input', { type: 'text', value: p0 ? p0.label : '', placeholder: 'z. B. Riegel', maxlength: 30, autocomplete: 'off' });
  const pAmount = numField(p0 ? p0.amount : null, unit, { label: 'Portionsgröße' });
  const per = () => `je 100 ${unit}`;
  const perEl = h('span.nu-per', per());
  const seg = segmented({
    options: [{ value: 'g', label: 'Gramm (g)' }, { value: 'ml', label: 'Milliliter (ml)' }],
    value: unit,
    onchange: (v) => { unit = v; perEl.textContent = per(); pAmount.querySelector('.nu-num-unit').textContent = v; },
  });

  const content = h('div.nu-form',
    field('Name', nameInput),
    h('div.nu-field-label', 'Einheit'),
    seg,
    h('div.nu-field-label', 'Nährwerte ', perEl),
    h('label.field.mt-0', kcal),
    h('div.nu-macro-inputs', mac.map(({ m, f }) => h('label.nu-macro-input', { style: `--c:${m.color}` }, h('span.nu-mi-label', h('i'), m.label), f))),
    h('p.nu-calc-hint.muted', 'Die Werte stehen auf der Verpackung unter „Nährwerte pro 100 g“.'),
    h('div.nu-field-label', 'Portion (optional)'),
    h('div.nu-portion-row', pLabel, pAmount),
    isEdit ? h('button.btn.btn-danger-tinted.btn-block.nu-food-del', { type: 'button', onclick: () => del() }, icon('trash', { size: 18 }), 'Lebensmittel löschen') : null);

  const s = nuSheet({
    title: isEdit ? 'Lebensmittel bearbeiten' : 'Eigenes Lebensmittel',
    content,
    actions: [
      h('button.btn.btn-secondary', { type: 'button', onclick: () => s.close() }, 'Abbrechen'),
      h('button.btn.btn-primary', { type: 'button', onclick: () => save() }, 'Speichern'),
    ],
  });
  if (!nameInput.value) setTimeout(() => nameInput.focus(), 350);

  function save() {
    const n = nameInput.value.trim();
    if (!n) { toast('Bitte einen Namen eingeben', { type: 'error' }); nameInput.focus(); return; }
    const p = mac[0].f.get() || 0, c = mac[1].f.get() || 0, f = mac[2].f.get() || 0;
    let k = kcal.get();
    if ([k, p, c, f].some((v) => v != null && v < 0)) { toast('Bitte keine negativen Werte', { type: 'error' }); return; }
    if (k == null) k = Math.round(4 * p + 4 * c + 9 * f);
    if (k == null || (k === 0 && p + c + f === 0 && kcal.input.value.trim() === '')) { toast('Bitte die Kalorien je 100 ' + unit + ' eingeben', { type: 'error' }); kcal.input.focus(); return; }
    if (k > 950) { toast('Mehr als 950 kcal je 100 ' + unit + ' ist nicht möglich – bitte prüfen', { type: 'error' }); return; }
    if (p + c + f > 100.5) { toast('Eiweiß, Kohlenhydrate und Fett ergeben mehr als 100 g – bitte prüfen', { type: 'error' }); return; }
    const portions = [];
    const pa = pAmount.get();
    if (pa && pa > 0) portions.push({ label: pLabel.value.trim() || 'Portion', amount: r1(pa) });
    const obj = {
      ...(isEdit ? deepClone(food) : {}),
      id: isEdit ? food.id : uid('cf_'),
      name: n, unit, kcal: Math.round(k), protein: r1(p), carbs: r1(c), fat: r1(f),
      portions, category: 'eigene', custom: true,
    };
    const saved = store.put('foods', obj);
    s.close();
    notify(isEdit ? 'Lebensmittel gespeichert' : `„${n}“ angelegt`);
    onSaved && onSaved(saved);
  }

  async function del() {
    const ok = await confirmDialog({
      title: 'Lebensmittel löschen?',
      text: `„${food.name}“ wird aus deinen eigenen Lebensmitteln entfernt. Bereits eingetragene Mahlzeiten bleiben erhalten.`,
      confirmLabel: 'Löschen', danger: true,
    });
    if (!ok) return;
    store.remove('foods', food.id);
    s.close();
    notify('Lebensmittel gelöscht', { type: 'info' });
    onDeleted && onDeleted();
  }
  return s;
}

// ===========================================================================
// Mit Claude schätzen (nur mit API-Schlüssel)
// ===========================================================================

function sanitizeAiItems(items) {
  if (!Array.isArray(items)) return [];
  return items
    .filter((x) => x && typeof x.name === 'string' && x.name.trim())
    .slice(0, 12)
    .map((x) => ({
      name: x.name.trim().slice(0, 80),
      amount: Math.max(1, Math.round(num(x.amount)) || 100),
      unit: x.unit === 'ml' ? 'ml' : 'g',
      kcal: Math.max(0, Math.round(num(x.kcal))),
      protein: Math.max(0, r1(x.protein)),
      carbs: Math.max(0, r1(x.carbs)),
      fat: Math.max(0, r1(x.fat)),
      on: true,
    }));
}

function openClaudeSheet({ meal, date, text = '', onAdded } = {}) {
  let m = meal;
  let ac = null;
  let closed = false;
  let items = [];
  let note = '';
  const ta = h('textarea.input.nu-ai-input', {
    rows: 3, maxlength: 600, value: text,
    placeholder: 'z. B. Teller Spaghetti Bolognese, ca. 400 g, dazu ein Glas Apfelschorle',
    'aria-label': 'Mahlzeit beschreiben',
  });
  const body = h('div.nu-ai');
  const s = nuSheet({
    title: 'Mit Claude schätzen',
    content: body,
    onClose: () => { closed = true; if (ac) ac.abort(); },
  });
  s.panel.classList.add('nu-ai-sheet');

  function showInput(error) {
    mount(body,
      h('div.nu-ai-intro',
        h('span.nu-ai-badge', icon('sparkles', { size: 20 })),
        h('p', 'Beschreib, was du gegessen hast – Claude schätzt Kalorien und Makros für jeden Bestandteil. Je genauer die Mengen, desto besser.')),
      ta,
      error ? h('div.error-box.nu-ai-error', error) : null,
      h('button.btn.btn-ai.btn-block.btn-large.nu-ai-go', { type: 'button', onclick: run }, icon('sparkles', { size: 20 }), error ? 'Erneut versuchen' : 'Schätzen lassen'),
      h('p.caption.center', 'Deine Beschreibung wird an Claude (Anthropic) gesendet. Schätzungen können abweichen.'));
  }

  async function run() {
    const desc = ta.value.trim();
    if (desc.length < 3) { toast('Beschreib kurz, was du gegessen hast', { type: 'error' }); ta.focus(); return; }
    ac = new AbortController();
    mount(body, h('div.nu-ai-loading',
      h('div.nu-ai-orb', icon('sparkles', { size: 26 })),
      spinner('Claude schätzt die Nährwerte …'),
      h('p.nu-ai-desc', `„${desc}“`),
      h('button.btn.btn-secondary.btn-small', { type: 'button', onclick: () => ac && ac.abort() }, 'Abbrechen')));
    try {
      const res = await callClaude({
        system: AI_SYSTEM,
        messages: [{ role: 'user', content: `Mahlzeit: ${desc}` }],
        schema: AI_SCHEMA,
        effort: 'low',
        maxTokens: 8000, // Denkphase (immer adaptiv) + JSON – 4000 konnte bei langen Mahlzeiten abschneiden
        signal: ac.signal,
      });
      if (closed) return;
      const data = responseJson(res);
      items = sanitizeAiItems(data && data.items);
      note = data && typeof data.note === 'string' ? data.note.trim() : '';
      if (!items.length) throw new AiError(note || 'Claude konnte darin keine Lebensmittel erkennen. Beschreib die Mahlzeit bitte etwas genauer.');
      showResults();
    } catch (err) {
      if (closed) return;
      if (err && err.kind === 'aborted') { showInput(); return; }
      logAiError('Claude-Schätzung fehlgeschlagen', err);
      showInput((err && err.message) || 'Unbekannter Fehler. Bitte erneut versuchen.');
    }
  }

  function showResults() {
    const listEl = h('div.nu-ai-list');
    const totalEl = h('div.nu-ai-total');
    const addBtn = h('button.btn.btn-primary.btn-large', { type: 'button', onclick: addSelected });
    const draw = () => {
      mount(listEl, items.map((it) => h('button.nu-ai-item' + (it.on ? '.on' : ''), {
        type: 'button', 'aria-pressed': it.on ? 'true' : 'false',
        onclick: () => { it.on = !it.on; draw(); },
      },
        h('span.nu-check', it.on ? icon('check', { size: 15, stroke: 3 }) : null),
        h('span.nu-ai-main',
          h('span.nu-ai-name', it.name),
          h('span.nu-ai-meta', `≈ ${fmtAmount(it.amount)} ${it.unit} · E ${fmtG(it.protein)} · K ${fmtG(it.carbs)} · F ${fmtG(it.fat)} g`)),
        h('span.nu-ai-kcal', fmtKcal(it.kcal), h('small', ' kcal')))));
      const sel = items.filter((x) => x.on);
      const t = totalsOf(sel);
      mount(totalEl,
        h('span.nu-ai-total-label', 'Summe'),
        h('span.nu-ai-total-macros', `E ${fmtG(t.protein)} · K ${fmtG(t.carbs)} · F ${fmtG(t.fat)} g`),
        h('strong', `${fmtKcal(t.kcal)} kcal`));
      addBtn.disabled = !sel.length;
      mount(addBtn, sel.length ? `${plural(sel.length, 'Eintrag', 'Einträge')} übernehmen` : 'Nichts ausgewählt');
    };
    draw();
    mount(body,
      h('div.nu-ai-result-head', h('span.badge.ai', icon('sparkles', { size: 12 }), 'Geschätzt von Claude'), h('span.nu-ai-hint', 'Tippe zum Abwählen')),
      listEl,
      totalEl,
      note ? h('div.info-box.nu-ai-note', icon('info', { size: 18 }), h('span', note)) : null,
      h('div.nu-field-label', 'Mahlzeit'),
      mealSegment(m, (v) => { m = v; }),
      h('div.nu-ai-actions',
        h('button.btn.btn-secondary.btn-large', { type: 'button', onclick: () => showInput() }, 'Ändern'),
        addBtn));
  }

  function addSelected() {
    const sel = items.filter((x) => x.on);
    if (!sel.length) return;
    const saved = store.putMany('foodLog', sel.map((it) => ({
      date, meal: m, name: it.name, amount: it.amount, unit: it.unit,
      kcal: it.kcal, protein: it.protein, carbs: it.carbs, fat: it.fat, source: 'claude',
    })));
    s.close();
    notify(`${plural(saved.length, 'Eintrag', 'Einträge')} übernommen`);
    onAdded && onAdded(saved);
  }

  showInput();
  return s;
}

// ===========================================================================
// Tagesziele
// ===========================================================================

function openTargetsSheet({ mode: forceMode } = {}) {
  const meta = store.getMeta('nutritionTargets');
  const profile = store.profile();
  const auto = profileTargets(profile);
  let mode = forceMode || (meta && meta.auto === false && num(meta.kcal) > 0 ? 'manual' : 'auto');
  const manualStart = meta && meta.auto === false && num(meta.kcal) > 0 ? meta : (auto || { kcal: 2200, protein: 140, carbs: 250, fat: 70 });
  const vals = { kcal: num(manualStart.kcal), protein: num(manualStart.protein), carbs: num(manualStart.carbs), fat: num(manualStart.fat) };

  const body = h('div.nu-targets');
  const seg = segmented({
    options: [{ value: 'auto', label: 'Automatisch' }, { value: 'manual', label: 'Eigene Werte' }],
    value: mode,
    onchange: (v) => { mode = v; draw(); },
  });

  const trow = (label, value, unit, color, big = false) => h('div.nu-trow' + (big ? '.big' : ''), { style: color ? `--c:${color}` : null },
    h('span.nu-t-label', color ? h('i') : null, label),
    h('span.nu-trow-val', value, h('small', unit)));

  function autoView() {
    if (!auto) {
      const miss = missingProfileFields();
      return h('div.nu-t-auto',
        h('div.info-box', icon('info', { size: 18 }), h('span', `Für die automatische Berechnung brauchen wir dein Profil. ${miss.length ? 'Es fehlt: ' + miss.join(', ') + '.' : ''}`)),
        h('button.btn.btn-tinted.btn-block', { type: 'button', onclick: () => { s.close(); navigate('#/profile'); } }, icon('user', { size: 18 }), 'Profil vervollständigen'));
    }
    const age = profile.birthYear ? new Date().getFullYear() - profile.birthYear : null;
    const act = ACTIVITY_LEVELS.find((a) => a.key === profile.activity) || ACTIVITY_LEVELS[2];
    const goal = GOALS.find((g) => g.key === profile.goal) || GOALS[0];
    const delta = goal.kcalDelta ? ` (${goal.kcalDelta > 0 ? '+' : '−'}${fmtKcal(Math.abs(goal.kcalDelta))} kcal)` : '';
    return h('div.nu-t-auto',
      h('div.nu-t-list',
        trow('Kalorien', fmtKcal(auto.kcal), 'kcal', null, true),
        trow('Eiweiß', fmtG(auto.protein), 'g', 'var(--protein)'),
        trow('Kohlenhydrate', fmtG(auto.carbs), 'g', 'var(--carbs)'),
        trow('Fett', fmtG(auto.fat), 'g', 'var(--fat)')),
      h('p.nu-t-expl',
        `Berechnet aus deinem Profil: ${fmtNum(profile.weightKg)} kg, ${fmtNum(profile.heightCm, 0)} cm${age ? `, ${age} Jahre` : ''}. `,
        `Aktivität: ${act.label.replace(/\s*\(.*\)$/, '')} · Ziel: ${goal.label}${delta}. `,
        `Eiweiß ${goal.key === 'definition' ? '2,2' : '2'} g und Fett 0,9 g pro kg Körpergewicht, der Rest Kohlenhydrate.`),
      h('button.nu-link-btn', { type: 'button', onclick: () => { s.close(); navigate('#/profile'); } }, icon('user', { size: 16 }), 'Profil bearbeiten'));
  }

  function manualView() {
    const checkEl = h('div.nu-t-check');
    const updateCheck = () => {
      const fromMacros = vals.protein * 4 + vals.carbs * 4 + vals.fat * 9;
      const diff = fromMacros - vals.kcal;
      const perKg = profile.weightKg ? vals.protein / profile.weightKg : null;
      mount(checkEl,
        h('span', `Makros ergeben ${fmtKcal(fromMacros)} kcal`,
          Math.abs(diff) > Math.max(80, vals.kcal * 0.05) ? h('span.nu-t-warn', ` (${diff > 0 ? '+' : '−'}${fmtKcal(Math.abs(diff))})`) : null,
          perKg ? ` · Eiweiß ${fmtNum(perKg, 1)} g/kg` : ''),
        Math.abs(diff) > Math.max(80, vals.kcal * 0.05)
          ? h('button.nu-t-fix', {
              type: 'button',
              onclick: () => { vals.carbs = Math.max(0, Math.round((vals.kcal - vals.protein * 4 - vals.fat * 9) / 4)); draw(); },
            }, 'Kohlenhydrate anpassen')
          : null);
    };
    const row = (key, label, unit, step, min, max, color) => {
      const st = stepper({ value: vals[key], step, min, max, digits: 0, unit, label, onchange: (v) => { vals[key] = v == null ? 0 : v; updateCheck(); } });
      st.input.addEventListener('input', () => { const v = parseNum(st.input.value); if (!Number.isNaN(v)) { vals[key] = clamp(v, min, max); updateCheck(); } });
      return h('div.nu-t-row' + (key === 'kcal' ? '.big' : ''), { style: color ? `--c:${color}` : null },
        h('span.nu-t-label', color ? h('i') : null, label),
        st);
    };
    const v = h('div.nu-t-manual',
      row('kcal', 'Kalorien', 'kcal', 50, 800, 8000, null),
      row('protein', 'Eiweiß', 'g', 5, 0, 600, 'var(--protein)'),
      row('carbs', 'Kohlenhydrate', 'g', 5, 0, 1200, 'var(--carbs)'),
      row('fat', 'Fett', 'g', 5, 0, 500, 'var(--fat)'),
      checkEl,
      auto ? h('button.nu-link-btn', {
        type: 'button',
        onclick: () => { Object.assign(vals, { kcal: auto.kcal, protein: auto.protein, carbs: auto.carbs, fat: auto.fat }); draw(); },
      }, icon('repeat', { size: 16 }), 'Mit berechneten Werten füllen') : null);
    updateCheck();
    return v;
  }

  function draw() { mount(body, seg, mode === 'auto' ? autoView() : manualView()); }

  const s = nuSheet({
    title: 'Tagesziele',
    content: body,
    actions: [
      h('button.btn.btn-secondary', { type: 'button', onclick: () => s.close() }, 'Abbrechen'),
      h('button.btn.btn-primary', { type: 'button', onclick: save }, 'Speichern'),
    ],
  });
  draw();

  function save() {
    if (mode === 'auto') {
      store.setMeta('nutritionTargets', { auto: true });
      s.close();
      notify(auto ? 'Ziele werden automatisch berechnet' : 'Automatisch – bitte Profil vervollständigen');
      return;
    }
    if (!(vals.kcal >= 800)) { toast('Bitte mindestens 800 kcal als Tagesziel angeben', { type: 'error' }); return; }
    store.setMeta('nutritionTargets', { auto: false, kcal: Math.round(vals.kcal), protein: Math.round(vals.protein), carbs: Math.round(vals.carbs), fat: Math.round(vals.fat) });
    s.close();
    notify('Ziele gespeichert');
  }
  return s;
}

// ===========================================================================
// Eigene Lebensmittel (#/nutrition/foods)
// ===========================================================================

function renderCustomFoods(root) {
  const draw = () => {
    const list = customFoods().sort((a, b) => a.name.localeCompare(b.name, 'de'));
    mount(root,
      header({
        title: 'Eigene Lebensmittel', back: '#/nutrition', backLabel: 'Ernährung',
        actions: [iconButton('plus', { label: 'Neues Lebensmittel', onclick: () => openFoodEditor({}) })],
      }),
      list.length
        ? [
            h('p.nu-page-intro', 'Deine Produkte mit eigenen Nährwerten. Du findest sie beim Hinzufügen ganz oben.'),
            h('div.list-group.nu-cf-list', list.map((f) => h('button.list-row.nu-cf-row', { type: 'button', onclick: () => openFoodEditor({ food: f }) },
              foodDot(f),
              h('span.list-row-main',
                h('span.list-row-title', f.name),
                h('span.list-row-subtitle', `${fmtKcal(f.kcal)} kcal · E ${fmtG(f.protein)} · K ${fmtG(f.carbs)} · F ${fmtG(f.fat)} g je 100 ${f.unit === 'ml' ? 'ml' : 'g'}`)),
              icon('chevronRight', { size: 18, cls: 'list-row-chevron' })))),
            h('button.btn.btn-tinted.btn-block.mt-16', { type: 'button', onclick: () => openFoodEditor({}) }, icon('plus', { size: 20 }), 'Neues Lebensmittel'),
          ]
        : h('div.card.nu-empty-card', emptyState({
            icon: 'apple',
            title: 'Noch keine eigenen Lebensmittel',
            text: 'Leg Produkte an, die nicht in der Datenbank sind – z. B. dein Lieblingsmüsli. Die Werte stehen auf der Packung.',
            action: h('button.btn.btn-primary', { type: 'button', onclick: () => openFoodEditor({}) }, icon('plus', { size: 20 }), 'Lebensmittel anlegen'),
          })));
  };
  draw();
  const offs = [
    store.on('foods', draw),
    store.on('*', (d) => { if (d && (d.type === 'import' || d.type === 'clear')) draw(); }),
  ];
  return () => { offs.forEach((off) => off()); closeAllSheets(); };
}
