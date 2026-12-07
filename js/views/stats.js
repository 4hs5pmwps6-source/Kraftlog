// Statistik (Tab 4): Übersicht mit Zeitraum, Kennzahlen, Volumen, Trainingskalender,
// Sätze pro Muskelgruppe, Rekorden, Körpergewicht und Ernährung – plus Übungsdetail
// (#/stats/exercise/<id>) und Übungsliste (#/stats/exercises).

import { store } from '../store.js';
import {
  h, icon, mount, header, section, emptyState, sheet, confirmDialog, actionSheet, toast, stepper, segmented, navigate, iconButton,
} from '../ui.js';
import {
  fmtNum, dateKey, todayKey, parseDateKey, addDays, weekStartKey, formatRelativeDay, formatDateShort, formatDate,
  e1rm, workoutVolume, workoutSetCount, nutritionTargets, normalize,
} from '../util.js';
import { workoutsSorted, exerciseHistory } from '../history.js';
import { getExercise, MUSCLES, MUSCLE_COLORS, EQUIPMENT } from '../data/exercises.js';
import { lineChart, barChart, heatmap, hBars } from '../charts.js';

const DAY = 86400000;
const RANGES = [
  { value: '4w', label: '4 Wochen', weeks: 4 },
  { value: '3m', label: '3 Monate', weeks: 13 },
  { value: '1y', label: '1 Jahr', weeks: 52 },
  { value: 'all', label: 'Alles', weeks: null },
];
const HEAT_WEEKS = 16;

let rangeKey = null;          // vom Nutzer gewählt; bleibt während der Sitzung erhalten
let prevHash = null;          // für „Zurück“ im Übungsdetail
let ANIM = true;              // Diagramme beim Zeichnen einblenden (nicht bei Daten-Aktualisierungen)

const fmtMonthShort = new Intl.DateTimeFormat('de-DE', { month: 'short' });
const fmtMonthLong = new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric' });
const fmtWd = new Intl.DateTimeFormat('de-DE', { weekday: 'short' });

// ===========================================================================
// Einstieg
// ===========================================================================

export function init() {
  let cur = location.hash;
  window.addEventListener('hashchange', () => { prevHash = cur; cur = location.hash; });
}

export function render(root, ctx) {
  const [sub, id] = ctx.parts;
  if (sub === 'exercise' && id) return renderExercise(root, id);
  if (sub === 'exercises') return renderExerciseList(root);
  return renderOverview(root);
}

// ===========================================================================
// Formatierung & kleine Helfer
// ===========================================================================

/** kg → { value, unit } – ab 10 t in Tonnen (darunter „1.958 kg“ lesbarer als „2 t“). */
function volParts(kg) {
  if (kg >= 10000) return { value: fmtNum(kg / 1000, kg >= 1000000 ? 0 : 1), unit: 't' };
  return { value: fmtNum(kg, 0), unit: 'kg' };
}
/** Achsenbeschriftung für kg-Werte (ab 10 t in Tonnen). */
function volAxis(max) {
  const useT = max >= 10000;
  return (v) => (v === 0 ? '0' : useT ? `${fmtNum(v / 1000, v % 1000 ? 1 : 0)} t` : fmtNum(v, 0));
}
/** Kennzahl-Kachel: ab 1 t in Tonnen. */
function volPartsT(kg) {
  return kg >= 1000 ? { value: fmtNum(kg / 1000, kg >= 1000000 ? 0 : 1), unit: 't' } : volParts(kg);
}
function fmtKg(v) { return fmtNum(v, 2); }
function durParts(sec) {
  const min = Math.round(sec / 60);
  if (min < 100) return { value: String(min), unit: 'Min.' };
  return { value: `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`, unit: 'Std.' };
}
/** Sekunden (Halteübungen) → { value, unit } */
function secParts(sec) {
  if (sec < 120) return { value: fmtNum(sec, 0), unit: 's' };
  return { value: `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`, unit: 'Min.' };
}
const nfKg1 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
/** Körpergewicht immer mit einer Nachkommastelle: 84,0 */
function fmtBw(v) { return nfKg1.format(Number(v) || 0); }
function plural(n, one, many) { return `${fmtNum(n, 0)} ${n === 1 ? one : many}`; }

function weekRangeLabel(mondayKey) {
  const a = parseDateKey(mondayKey);
  const b = parseDateKey(addDays(mondayKey, 6));
  const y = b.getFullYear() !== new Date().getFullYear() ? ` ${b.getFullYear()}` : '';
  if (a.getMonth() === b.getMonth()) return `${a.getDate()}.–${formatDateShort(b)}${y}`;
  return `${formatDateShort(a)} – ${formatDateShort(b)}${y}`;
}

function dateWithYear(ms) {
  const d = new Date(ms);
  const base = formatDateShort(d);
  return d.getFullYear() !== new Date().getFullYear() ? `${base} ${d.getFullYear()}` : base;
}

function exDot(exerciseId) {
  const ex = getExercise(exerciseId);
  return h('span.st-dot', { style: `--st-c:${MUSCLE_COLORS[ex.muscle] || 'var(--accent)'}` }, (ex.name || '?').slice(0, 1));
}

/** Kartenkopf mit Wert, der beim Antippen des Diagramms den gewählten Punkt zeigt (wie Apple Health). */
function chartCard({ title, value, unit, note, chart, footer, cls = '', color }) {
  const titleEl = h('h3.st-cc-title');
  const valueEl = h('div.st-cc-value');
  const noteEl = h('div.st-cc-note');
  const card = h('div.card.st-cc' + cls, { style: color ? `--st-pick:${color}` : null }, h('div.st-cc-head', titleEl, valueEl, noteEl));
  const setDefault = () => {
    titleEl.textContent = title;
    mount(valueEl, value, unit ? h('span.st-cc-unit', unit) : null);
    mount(noteEl, note || '\u00a0');
    card.classList.remove('st-picked');
  };
  const onSelect = (d) => {
    if (!d) { setDefault(); return; }
    titleEl.textContent = d.title || '';
    mount(valueEl, d.valueText, d.unit ? h('span.st-cc-unit', d.unit) : null);
    mount(noteEl, d.note || '\u00a0');
    card.classList.add('st-picked');
  };
  const chartEl = chart(onSelect);
  card.append(chartEl);
  if (footer) card.append(footer);
  setDefault();
  return card;
}

function deltaChip(diff, unit, { digits = 1, goodUp = true, suffix = '' } = {}) {
  if (!Number.isFinite(diff)) return null;
  if (Math.abs(diff) < Math.pow(10, -digits) / 2) return h('span.st-delta.flat', `±0 ${unit}${suffix}`);
  const up = diff > 0;
  const cls = goodUp === null ? '.flat' : up === goodUp ? '.good' : '.flat';
  return h('span.st-delta' + cls,
    icon(up ? 'chevronUp' : 'chevronDown', { size: 12, stroke: 3 }),
    `${fmtNum(Math.abs(diff), digits)} ${unit}${suffix}`.trim());
}

// ===========================================================================
// Berechnungen
// ===========================================================================

function rangeInfo(key, workouts) {
  const def = RANGES.find((r) => r.value === key) || RANGES[1];
  const curMonday = weekStartKey(todayKey());
  let weeks = def.weeks;
  if (!weeks) {
    const oldest = workouts.length ? workouts[workouts.length - 1].startedAt : Date.now();
    const firstMonday = weekStartKey(new Date(oldest));
    weeks = Math.max(4, Math.round((parseDateKey(curMonday) - parseDateKey(firstMonday)) / (7 * DAY)) + 1);
  }
  const startKey = addDays(curMonday, -7 * (weeks - 1));
  const start = parseDateKey(startKey).getTime();
  const prevStart = parseDateKey(addDays(startKey, -7 * weeks)).getTime();
  const prevEndDate = new Date(); prevEndDate.setDate(prevEndDate.getDate() - 7 * weeks);
  // Für Durchschnitte nur die Wochen seit dem ersten Training zählen (die laufende Woche anteilig)
  const oldestAt = workouts.length ? workouts[workouts.length - 1].startedAt : Date.now();
  const firstMonday = weekStartKey(new Date(oldestAt));
  const effStart = firstMonday > startKey ? firstMonday : startKey;
  const fullWeeks = Math.max(0, Math.round((parseDateKey(curMonday) - parseDateKey(effStart)) / (7 * DAY)));
  const dayOfWeek = ((new Date().getDay() + 6) % 7) + 1; // Mo = 1 … So = 7
  const effWeeks = Math.max(1, fullWeeks + dayOfWeek / 7);
  return { key: def.value, weeks, startKey, start, curMonday, prevStart, prevEnd: prevEndDate.getTime(), isAll: !def.weeks, effWeeks };
}

function workingSets(ex) {
  return (ex.sets || []).filter((s) => s.done && s.type !== 'warmup' && Number(s.reps) > 0);
}

function durationSec(w) {
  const d = ((w.endedAt || w.startedAt) - w.startedAt) / 1000;
  return d >= 60 && d < 6 * 3600 ? d : null; // vergessene Trainings (z. B. 14 Std.) verfälschen den Schnitt nicht
}

function weekStreak(workouts) {
  const weeks = new Set(workouts.map((w) => weekStartKey(new Date(w.startedAt))));
  const thisWeek = weekStartKey(todayKey());
  let k = weeks.has(thisWeek) ? thisWeek : addDays(thisWeek, -7);
  let current = 0;
  while (weeks.has(k)) { current++; k = addDays(k, -7); }
  let best = 0, run = 0, prev = null;
  for (const wk of [...weeks].sort()) {
    run = prev && addDays(prev, 7) === wk ? run + 1 : 1;
    best = Math.max(best, run);
    prev = wk;
  }
  return { current, best, thisWeek: weeks.has(thisWeek) };
}

/** Übersicht je Übung (alle Zeiten). workouts: neueste zuerst. */
function exerciseSummaries(workouts) {
  const map = new Map();
  for (const w of workouts) {
    for (const ex of w.exercises || []) {
      const sets = workingSets(ex);
      if (!sets.length) continue;
      const info = getExercise(ex.exerciseId);
      const strength = !info.timed && !info.bw; // Körpergewicht/Halteübungen: Wdh. bzw. Sekunden statt 1RM
      let m = map.get(ex.exerciseId);
      if (!m) {
        m = { id: ex.exerciseId, sessions: 0, workouts: new Set(), last: w.startedAt, first: w.startedAt, bestE1rm: 0, bestSet: null, bestAt: 0, maxReps: 0, maxRepsAt: 0, maxWeight: 0 };
        map.set(ex.exerciseId, m);
      }
      if (!m.workouts.has(w.id)) { m.workouts.add(w.id); m.sessions++; }
      m.first = w.startedAt;
      for (const st of sets) {
        const wt = Number(st.weight) || 0, r = Number(st.reps) || 0;
        const est = strength ? e1rm(wt, r) : 0;
        // >= : bei Gleichstand gilt der früheste Zeitpunkt (Liste läuft von neu nach alt)
        if (est > 0 && est >= m.bestE1rm - 1e-9) { m.bestE1rm = est; m.bestSet = st; m.bestAt = w.startedAt; }
        if (r >= m.maxReps) { m.maxReps = r; m.maxRepsAt = w.startedAt; }
        if (wt > m.maxWeight) m.maxWeight = wt;
      }
    }
  }
  return map;
}

function bodyweightSorted() {
  return store.all('bodyweight')
    .filter((e) => e && /^\d{4}-\d{2}-\d{2}$/.test(e.date || '') && Number(e.kg) > 0)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.updatedAt || 0) - (b.updatedAt || 0)));
}

function currentTargets() {
  const meta = store.getMeta('nutritionTargets');
  if (meta && meta.auto === false && Number(meta.kcal) > 0) return meta;
  return nutritionTargets(store.profile());
}

// ===========================================================================
// Übersicht #/stats
// ===========================================================================

function renderOverview(root) {
  function draw(anim = true) {
    ANIM = anim !== false;
    const workouts = workoutsSorted();
    // Standard: 3 Monate – wer erst seit Kurzem trainiert, sieht zuerst 4 Wochen (sonst wirkt alles leer)
    const fallback = workouts.length && workouts[workouts.length - 1].startedAt > Date.now() - 28 * DAY ? '4w' : '3m';
    const r = rangeInfo(rangeKey || fallback, workouts);
    const blocks = [];
    blocks.push(header({
      title: 'Statistik',
      actions: workouts.length ? [iconButton('search', { label: 'Übung suchen', onclick: () => navigate('#/stats/exercises') })] : [],
    }));

    if (!workouts.length) {
      blocks.push(emptyHero());
    } else {
      blocks.push(h('div.st-range', segmented({
        options: RANGES.map(({ value, label }) => ({ value, label })),
        value: r.key,
        onchange: (v) => { rangeKey = v; draw(true); },
      })));
      const inRange = workouts.filter((w) => w.startedAt >= r.start);
      blocks.push(kpiTiles(workouts, inRange, r));
      blocks.push(section('Volumen', volumeCard(inRange, r)));
      blocks.push(section('Sätze pro Muskelgruppe', muscleCard(inRange, r)));
      blocks.push(section('Trainingskalender', calendarCard(workouts)));
      blocks.push(recordsSection(workouts));
    }
    blocks.push(h('section.section',
      h('h2.section-title', 'Körpergewicht',
        bodyweightSorted().length ? h('button.st-title-link', { type: 'button', onclick: () => openWeightList() }, 'Einträge') : null),
      bodyweightCard(r, !workouts.length)));
    blocks.push(section('Ernährung', nutritionCard()));
    mount(root, h('div.st-page' + (ANIM ? '' : '.st-noanim'), blocks));
  }

  draw(true);
  const update = () => draw(false);
  const unsubs = [
    store.on('workouts', update),
    store.on('bodyweight', update),
    store.on('foodLog', update),
    store.on('exercises', update),
    store.on('meta:profile', update),
    store.on('meta:nutritionTargets', update),
  ];
  return () => unsubs.forEach((u) => u());
}

function emptyHero() {
  // Dekorative „Vorschau“ eines Diagramms
  const ghost = h('div.st-ghost', { 'aria-hidden': 'true' },
    [0.35, 0.55, 0.45, 0.7, 0.6, 0.85, 0.75, 1].map((v, i) => h('span', { style: `height:${v * 100}%;--st-i:${i}` })));
  return h('div.card.st-empty-hero',
    ghost,
    h('h3', 'Hier entsteht deine Statistik'),
    h('p', 'Sobald du dein erstes Training beendest, siehst du hier, wie sich deine Kraft entwickelt.'),
    h('ul.st-empty-list',
      h('li', icon('chart', { size: 18, stroke: 2.2 }), 'Volumen & Trainingskalender'),
      h('li', icon('target', { size: 18, stroke: 2.2 }), 'Sätze pro Muskelgruppe'),
      h('li', icon('trophy', { size: 18, stroke: 2.2 }), 'Persönliche Rekorde je Übung')),
    h('button.btn.btn-primary.btn-block', { type: 'button', onclick: () => navigate('#/training') },
      icon('dumbbell', { size: 20 }), 'Zum Training'));
}

// ---------------------------------------------------------------- Kennzahlen

function kpiTiles(all, inRange, r) {
  const prev = r.isAll ? [] : all.filter((w) => w.startedAt >= r.prevStart && w.startedAt < r.prevEnd);
  const count = inRange.length;
  const vol = inRange.reduce((a, w) => a + workoutVolume(w), 0);
  const prevVol = prev.reduce((a, w) => a + workoutVolume(w), 0);
  const durs = inRange.map(durationSec).filter((d) => d != null);
  const avgDur = durs.length ? durs.reduce((a, b) => a + b, 0) / durs.length : 0;
  const totalDur = durs.reduce((a, b) => a + b, 0);
  const streak = weekStreak(all);
  const perWeek = count / r.effWeeks;

  const pct = (cur, before) => (before > 0 ? Math.round(((cur - before) / before) * 100) : null);
  const pctChip = (p) => (p == null ? null : h('span.st-kpi-delta' + (p > 0 ? '.good' : ''),
    icon(p >= 0 ? 'chevronUp' : 'chevronDown', { size: 11, stroke: 3 }), `${Math.abs(p)} %`));

  const v = volPartsT(vol);
  const pv = volPartsT(prevVol);
  const d = durParts(avgDur);
  const tile = (ic, label, value, unit, sub, chip) => h('div.stat-tile.st-kpi',
    h('span.stat-label', icon(ic, { size: 14, stroke: 2.4 }), h('span.st-kpi-label', label), chip || null),
    h('span.stat-value', value, unit ? h('span.stat-unit', unit) : null),
    h('span.stat-sub', sub));

  return h('div.grid-2.st-kpis',
    tile('calendar', 'Trainings', fmtNum(count, 0), null,
      count ? `Ø ${fmtNum(perWeek, 1)} pro Woche` : 'Keine in diesem Zeitraum', pctChip(pct(count, prev.length))),
    tile('dumbbell', 'Volumen', v.value, v.unit,
      !r.isAll && prevVol > 0 ? `davor: ${pv.value} ${pv.unit}` : 'bewegtes Gewicht', pctChip(pct(vol, prevVol))),
    tile('clock', 'Ø Dauer', durs.length ? d.value : '–', durs.length ? d.unit : null,
      durs.length ? `insgesamt ${durParts(totalDur).value} ${durParts(totalDur).unit}` : 'noch keine Daten'),
    tile('flame', 'Wochen-Serie', fmtNum(streak.current, 0), streak.current === 1 ? 'Woche' : 'Wochen',
      streak.current && !streak.thisWeek ? 'Diese Woche noch offen'
        : streak.best > streak.current ? `Rekord: ${plural(streak.best, 'Woche', 'Wochen')}` : streak.current > 1 ? 'Dein Rekord – weiter so!' : 'in Folge mit Training'),
  );
}

// ---------------------------------------------------------------- Volumen

function volumeCard(inRange, r) {
  const monthly = r.weeks > 60;
  const buckets = [];
  if (monthly) {
    const first = parseDateKey(r.startKey);
    const now = new Date();
    for (let d = new Date(first.getFullYear(), first.getMonth(), 1); d <= now; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
      buckets.push({ key: `${d.getFullYear()}-${d.getMonth()}`, label: d.getMonth() === 0 ? String(d.getFullYear()) : fmtMonthShort.format(d), title: fmtMonthLong.format(d), value: 0, count: 0 });
    }
    const idx = new Map(buckets.map((b, i) => [b.key, i]));
    for (const w of inRange) {
      const d = new Date(w.startedAt);
      const i = idx.get(`${d.getFullYear()}-${d.getMonth()}`);
      if (i != null) { buckets[i].value += workoutVolume(w); buckets[i].count++; }
    }
  } else {
    for (let i = 0; i < r.weeks; i++) {
      const k = addDays(r.startKey, i * 7);
      // Lange Zeiträume: Monatsnamen an der Woche mit dem Monatsersten, sonst Datum des Montags
      let label = formatDateShort(parseDateKey(k));
      if (r.weeks > 16) {
        label = '';
        for (let d = 0; d < 7; d++) {
          const dt = parseDateKey(addDays(k, d));
          if (dt.getDate() === 1) { label = dt.getMonth() === 0 ? String(dt.getFullYear()) : fmtMonthShort.format(dt); break; }
        }
      }
      buckets.push({ key: k, label, title: i === r.weeks - 1 ? `Diese Woche · ${weekRangeLabel(k)}` : weekRangeLabel(k), value: 0, count: 0 });
    }
    const idx = new Map(buckets.map((b, i) => [b.key, i]));
    for (const w of inRange) {
      const i = idx.get(weekStartKey(new Date(w.startedAt)));
      if (i != null) { buckets[i].value += workoutVolume(w); buckets[i].count++; }
    }
  }
  const total = buckets.reduce((a, b) => a + b.value, 0);
  const max = Math.max(0, ...buckets.map((b) => b.value));
  const yFormat = volAxis(max);
  const avg = total / (monthly ? r.effWeeks / (365.25 / 12 / 7) : r.effWeeks);
  const a = volParts(avg);
  const data = buckets.map((b) => {
    const p = volParts(b.value);
    return { label: b.label, value: b.value, valueText: b.value ? p.value : '0', unit: b.value ? p.unit : 'kg', title: b.title, note: b.count ? plural(b.count, 'Training', 'Trainings') : 'Kein Training' };
  });
  const rangeNote = `${dateWithYear(r.start)} – Heute`;
  return chartCard({
    title: monthly ? 'Ø pro Monat' : 'Ø pro Woche',
    value: a.value, unit: a.unit,
    note: rangeNote,
    chart: (onSelect) => barChart({
      data, yFormat, onSelect, animate: ANIM, height: 176, label: 'Volumen pro ' + (monthly ? 'Monat' : 'Woche'),
      empty: 'Kein Volumen in diesem Zeitraum',
    }),
    footer: h('p.st-cc-foot', 'Volumen = Gewicht × Wiederholungen aller Arbeitssätze. Tipp: Tippe auf einen Balken.'),
  });
}

// ---------------------------------------------------------------- Muskeln

function muscleCard(inRange, r) {
  const counts = new Map();
  for (const w of inRange) {
    for (const ex of w.exercises || []) {
      const info = getExercise(ex.exerciseId);
      if (info.missing) continue;
      const n = workingSets(ex).length;
      if (!n) continue;
      counts.set(info.muscle, (counts.get(info.muscle) || 0) + n);
    }
  }
  const rows = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([m, n]) => ({
    label: MUSCLES[m] || m,
    sub: `Ø ${fmtNum(n / r.effWeeks, 1)} / Woche`,
    value: n,
    valueLabel: fmtNum(n, 0),
    color: MUSCLE_COLORS[m] || 'var(--accent)',
  }));
  if (!rows.length) {
    return h('div.card.st-mini-empty', icon('target', { size: 22, stroke: 2 }), h('span', 'Keine Sätze in diesem Zeitraum.'));
  }
  const total = rows.reduce((a, x) => a + x.value, 0);
  return h('div.card.st-muscles',
    h('div.st-muscle-head', h('span', 'Nach Hauptmuskel'), h('strong', `${plural(total, 'Arbeitssatz', 'Arbeitssätze')}`)),
    hBars({ rows }),
    h('p.st-cc-foot', 'Richtwert für Muskelaufbau: etwa 10–20 Sätze pro Muskelgruppe und Woche.'));
}

// ---------------------------------------------------------------- Kalender

function calendarCard(workouts) {
  const end = todayKey();
  const from = addDays(weekStartKey(end), -7 * (HEAT_WEEKS - 1));
  const days = new Map();
  for (const w of workouts) {
    const k = dateKey(new Date(w.startedAt));
    if (k < from || k > end) continue;
    const d = days.get(k) || { sets: 0, volume: 0, workouts: [] };
    d.sets += workoutSetCount(w);
    d.volume += workoutVolume(w);
    d.workouts.push(w);
    days.set(k, d);
  }
  const maxSets = Math.max(1, ...[...days.values()].map((d) => d.sets));
  const cells = new Map();
  for (const [k, d] of days) {
    cells.set(k, {
      level: d.sets ? Math.max(1, Math.ceil((d.sets / maxSets) * 4)) : 1,
      label: `${formatRelativeDay(k)}: ${d.workouts.map((w) => w.name || 'Training').join(', ')}`,
    });
  }
  const trainedDays = days.size;
  const sessionCount = [...days.values()].reduce((a, d) => a + d.workouts.length, 0);
  const info = h('div.st-heat-info');
  const defaultInfo = () => mount(info,
    h('span.st-heat-sum', h('strong', plural(sessionCount, 'Training', 'Trainings')), ` an ${plural(trainedDays, 'Tag', 'Tagen')}`),
    h('span.st-heat-hint', 'Tippe auf einen Tag'));
  const hm = heatmap({
    weeks: HEAT_WEEKS, end, days: cells,
    onSelect: (k) => {
      if (!k) { defaultInfo(); return; }
      const d = days.get(k);
      if (!d) {
        mount(info, h('span.st-heat-day.st-heat-none', h('strong', relOrDate(k)), h('span', ' · kein Training')));
        return;
      }
      const w = d.workouts[0];
      const v = volParts(d.volume);
      mount(info, h('button.st-heat-day.st-heat-link', {
        type: 'button', onclick: () => navigate('#/training/history/' + encodeURIComponent(w.id)),
      },
      h('span.st-heat-day-text',
        h('span.st-heat-day-main',
          h('strong', relOrDate(k)), ' · ',
          d.workouts.length > 1 ? d.workouts.map((x) => x.name || 'Training').join(' + ') : (w.name || 'Training')),
        h('span.st-heat-day-meta', `${plural(d.sets, 'Satz', 'Sätze')} · ${v.value} ${v.unit} Volumen`)),
      icon('chevronRight', { size: 16, stroke: 2.4 })));
    },
  });
  defaultInfo();
  return h('div.card.st-cal',
    h('div.st-cal-head', h('span', `Letzte ${HEAT_WEEKS} Wochen`)),
    hm, info);
}

// ---------------------------------------------------------------- Rekorde

function recordsSection(workouts) {
  const sums = [...exerciseSummaries(workouts).values()];
  const weighted = sums.filter((m) => m.bestE1rm > 0).sort((a, b) => b.bestE1rm - a.bestE1rm);
  const bw = sums.filter((m) => !(m.bestE1rm > 0)).sort((a, b) => b.maxReps - a.maxReps);
  const top = [...weighted, ...bw].slice(0, 5);
  const recent = Date.now() - 14 * DAY;
  const title = h('h2.section-title', 'Persönliche Rekorde',
    sums.length ? h('a.section-link', { href: '#/stats/exercises' }, 'Alle') : null);
  if (!top.length) {
    return h('section.section', title, h('div.card.st-mini-empty', icon('trophy', { size: 22, stroke: 2 }), h('span', 'Noch keine Rekorde – hake Sätze mit Gewicht und Wiederholungen ab.')));
  }
  const rows = top.map((m) => {
    const isNew = m.sessions > 1 && (m.bestE1rm > 0 ? m.bestAt : m.maxRepsAt) >= recent;
    return exerciseRow(m, { isNew });
  });
  return h('section.section', title,
    h('div.list-group.st-rec-group', rows,
      sums.length > top.length ? h('button.st-rec-more', { type: 'button', onclick: () => navigate('#/stats/exercises') },
        h('span', `Alle ${sums.length} Übungen ansehen`), icon('chevronRight', { size: 18, cls: 'list-row-chevron' })) : null),
    weighted.length ? h('p.caption', '1RM = geschätztes Maximalgewicht für eine Wiederholung, berechnet aus deinem besten Satz.') : null);
}

// ---------------------------------------------------------------- Körpergewicht

function shortDay(ms) {
  const rel = formatRelativeDay(ms);
  return rel === 'Heute' || rel === 'Gestern' ? rel : dateWithYear(ms);
}

/** Zeile für Rekorde und Übungsliste. */
function exerciseRow(m, { isNew = false, list = false } = {}) {
  const info = getExercise(m.id);
  let sub, right;
  if (m.bestE1rm > 0 && m.bestSet) {
    sub = `${fmtKg(Number(m.bestSet.weight))} × ${m.bestSet.reps} · ${shortDay(m.bestAt)}`;
    right = h('span.st-rec-val', h('strong', fmtNum(m.bestE1rm, 1), h('small', ' kg')), h('span', '1RM'));
  } else {
    const best = info.timed ? secParts(m.maxReps) : { value: fmtNum(m.maxReps, 0), unit: 'Wdh.' };
    sub = `${info.timed ? 'Längste Zeit' : 'Meiste Wdh.'} · ${shortDay(m.maxRepsAt)}`;
    right = h('span.st-rec-val', h('strong', best.value, h('small', ' ' + best.unit)), h('span', 'bester Satz'));
  }
  if (list) sub = `${plural(m.sessions, 'Training', 'Trainings')} · zuletzt ${shortDay(m.last)}`;
  return h('button.st-rec-row', { type: 'button', onclick: () => navigate('#/stats/exercise/' + encodeURIComponent(m.id)) },
    exDot(m.id),
    h('span.st-rec-main',
      h('span.st-rec-name', info.name),
      h('span.st-rec-sub', isNew ? h('span.badge.accent.st-new', icon('trophy', { size: 11, stroke: 2.6 }), 'Neu') : null, sub)),
    right,
    icon('chevronRight', { size: 18, cls: 'list-row-chevron' }));
}

function bodyweightCard(r, noWorkouts) {
  const entries = bodyweightSorted();
  const addBtn = h('button.btn.btn-tinted.btn-block.st-bw-add', { type: 'button', onclick: () => openWeightSheet() },
    icon('plus', { size: 18, stroke: 2.6 }), 'Gewicht eintragen');
  if (!entries.length) {
    return h('div.card.st-bw-empty',
      h('div.st-bw-empty-icon', icon('scale', { size: 26, stroke: 2 })),
      h('h3', 'Noch kein Gewicht eingetragen'),
      h('p', 'Wieg dich am besten morgens vor dem Frühstück – hier siehst du dann deinen Verlauf.'),
      h('button.btn.btn-tinted.btn-block', { type: 'button', onclick: () => openWeightSheet() }, icon('plus', { size: 18, stroke: 2.6 }), 'Gewicht eintragen'));
  }
  const latest = entries[entries.length - 1];
  const inRange = noWorkouts ? entries : entries.filter((e) => e.date >= r.startKey);
  const shown = inRange.length >= 2 ? inRange : entries;
  const first = shown[0];
  const diff = latest.kg - first.kg;
  const goal = store.profile().goal;
  const goodUp = goal === 'definition' ? false : goal === 'aufbau' || goal === 'kraft' ? true : null;
  const footer = h('div.st-bw-actions', addBtn);

  if (entries.length < 2) {
    return h('div.card.st-cc.st-bw',
      h('div.st-cc-head',
        h('h3.st-cc-title', 'Aktuell'),
        h('div.st-cc-value', fmtBw(latest.kg), h('span.st-cc-unit', 'kg')),
        h('div.st-cc-note', formatRelativeDay(latest.date))),
      h('div.st-bw-hint', icon('chart', { size: 18, stroke: 2.2 }), h('span', 'Ab dem zweiten Eintrag siehst du hier deinen Verlauf als Diagramm.')),
      footer);
  }
  const note = h('span.st-bw-note',
    shown.length >= 2 && first.date !== latest.date ? deltaChip(diff, 'kg', { goodUp }) : null,
    h('span', first.date !== latest.date ? ` seit ${formatRelativeDay(first.date)}` : ''),
    inRange.length < 2 && !noWorkouts ? h('span', ' · alle Einträge') : null);
  return chartCard({
    title: `Aktuell · ${formatRelativeDay(latest.date)}`,
    value: fmtBw(latest.kg), unit: 'kg',
    note,
    cls: '.st-bw',
    color: 'var(--st-bw)',
    chart: (onSelect) => lineChart({
      animate: ANIM,
      data: shown.map((e) => ({ x: parseDateKey(e.date).getTime() + 12 * 3600000, y: Number(e.kg), valueText: fmtBw(e.kg), unit: 'kg', title: relOrDate(e.date) })),
      color: 'var(--st-bw)', minSpan: 2, height: 170, onSelect,
      yFormat: (v) => fmtNum(v, 1), label: 'Körpergewicht im Verlauf',
    }),
    footer,
  });
}

function openWeightSheet(entry = null) {
  const entries = bodyweightSorted();
  const last = entries[entries.length - 1];
  const start = entry ? Number(entry.kg) : last ? Number(last.kg) : Number(store.profile().weightKg) || 75;
  let date = entry ? entry.date : todayKey();
  const today = todayKey();
  const st = stepper({ value: Math.round(start * 10) / 10, step: 0.1, min: 20, max: 300, digits: 1, unit: 'kg', label: 'Gewicht in kg' });
  st.classList.add('st-bw-stepper');
  const hint = h('p.st-sheet-hint');
  const dateInput = h('input.input.st-date-input', {
    type: 'date', value: date, max: today, 'aria-label': 'Datum',
    onchange: (e) => { date = e.target.value || today; updateHint(); },
  });
  function updateHint() {
    const other = entries.find((e) => e.date === date && (!entry || e.id !== entry.id));
    if (date > today) { mount(hint, icon('info', { size: 16 }), h('span', 'Das Datum liegt in der Zukunft.')); return; }
    if (other) mount(hint, icon('info', { size: 16 }), h('span', `Für ${formatRelativeDay(date) === 'Heute' ? 'heute' : formatRelativeDay(date) === 'Gestern' ? 'gestern' : formatRelativeDay(date)} gibt es schon einen Eintrag (${fmtBw(other.kg)} kg) – er wird ersetzt.`));
    else if (last && !entry) mount(hint, h('span', `Letzter Eintrag: ${fmtBw(last.kg)} kg · ${formatRelativeDay(last.date)}`));
    else mount(hint);
  }
  updateHint();

  const save = () => {
    const v = st.getValue();
    if (v == null || !(v >= 20 && v <= 300)) { toast('Bitte gib ein Gewicht zwischen 20 und 300 kg ein.', { type: 'error' }); return; }
    if (!date || date > today) { toast('Bitte wähle ein Datum bis heute.', { type: 'error' }); return; }
    const kg = Math.round(v * 10) / 10;
    const other = entries.find((e) => e.date === date && (!entry || e.id !== entry.id));
    let saved;
    if (entry) {
      if (other) store.remove('bodyweight', other.id);
      saved = store.put('bodyweight', { ...entry, date, kg });
    } else if (other) {
      saved = store.put('bodyweight', { ...other, kg });
    } else {
      saved = store.put('bodyweight', { date, kg });
    }
    const newest = bodyweightSorted().pop();
    if (newest && newest.id === saved.id) store.updateProfile({ weightKg: kg });
    s.close();
    toast(entry ? 'Eintrag aktualisiert' : 'Gewicht gespeichert', { type: 'success' });
  };
  st.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') setTimeout(save, 0); });

  const s = sheet({
    title: entry ? 'Eintrag bearbeiten' : 'Gewicht eintragen',
    content: h('div.st-bw-form',
      st,
      h('label.field', h('span.field-label', 'Datum'), dateInput),
      hint),
    actions: [
      h('button.btn.btn-secondary', { type: 'button', onclick: () => s.close() }, 'Abbrechen'),
      h('button.btn.btn-primary', { type: 'button', onclick: save }, 'Speichern'),
    ],
  });
}

function openWeightList() {
  const listEl = h('div.st-bw-entries');
  function draw() {
    const entries = bodyweightSorted().reverse();
    if (!entries.length) {
      mount(listEl, emptyState({ icon: 'scale', title: 'Keine Einträge', text: 'Trag dein Gewicht ein, um deinen Verlauf zu sehen.' }));
      return;
    }
    mount(listEl, h('div.list-group', entries.map((e, i) => {
      const older = entries[i + 1];
      const diff = older ? e.kg - older.kg : null;
      return h('button.list-row.st-bw-row', { type: 'button', onclick: () => entryActions(e) },
        h('span.list-row-main',
          h('span.list-row-title', `${fmtBw(e.kg)} kg`),
          h('span.list-row-subtitle', relOrDate(e.date))),
        diff != null ? h('span.st-bw-diff' + (Math.abs(diff) < 0.05 ? '' : diff > 0 ? '.up' : '.down'),
          Math.abs(diff) < 0.05 ? '±0' : `${diff > 0 ? '+' : '−'}${fmtNum(Math.abs(diff), 1)}`) : null,
        icon('more', { size: 18, cls: 'list-row-chevron' }));
    })));
  }
  async function entryActions(e) {
    const v = await actionSheet({
      title: `${fmtBw(e.kg)} kg · ${relOrDate(e.date)}`,
      options: [
        { label: 'Bearbeiten', value: 'edit', icon: 'edit' },
        { label: 'Löschen', value: 'delete', icon: 'trash', danger: true },
      ],
    });
    if (v === 'edit') openWeightSheet(e);
    if (v === 'delete') {
      const ok = await confirmDialog({
        title: 'Eintrag löschen?',
        text: `${fmtBw(e.kg)} kg vom ${formatDate(e.date)} wird gelöscht.`,
        confirmLabel: 'Löschen', danger: true,
      });
      if (!ok) return;
      const wasNewest = bodyweightSorted().pop()?.id === e.id;
      store.remove('bodyweight', e.id);
      const newest = bodyweightSorted().pop();
      if (wasNewest && newest) store.updateProfile({ weightKg: Number(newest.kg) });
      toast('Eintrag gelöscht');
    }
  }
  draw();
  const unsub = store.on('bodyweight', draw);
  const s = sheet({
    title: 'Gewichtseinträge',
    content: listEl,
    full: bodyweightSorted().length > 7,
    onClose: unsub,
    actions: [h('button.btn.btn-primary', { type: 'button', onclick: () => openWeightSheet() }, icon('plus', { size: 18, stroke: 2.6 }), 'Neuer Eintrag')],
  });
  return s;
}

function relOrDate(key) {
  const rel = formatRelativeDay(key);
  const d = parseDateKey(key);
  return rel === 'Heute' || rel === 'Gestern' ? `${rel} · ${formatDateShort(d)}` : (d.getFullYear() !== new Date().getFullYear() ? formatDate(d) : rel);
}

// ---------------------------------------------------------------- Ernährung

function nutritionCard() {
  const today = todayKey();
  const from = addDays(today, -6);
  const log = store.all('foodLog').filter((e) => e && e.date >= from && e.date <= today);
  const days = new Set(log.map((e) => e.date));
  if (!days.size) {
    return h('div.card.st-nu-empty',
      h('div.st-nu-empty-icon', icon('apple', { size: 24, stroke: 2 })),
      h('div.st-nu-empty-text',
        h('strong', 'Noch keine Mahlzeiten erfasst'),
        h('span', 'Trag ein, was du isst – hier siehst du dann deinen Wochenschnitt.')),
      h('button.btn.btn-tinted.btn-small', { type: 'button', onclick: () => navigate('#/nutrition') }, 'Öffnen'));
  }
  const n = days.size;
  const kcal = log.reduce((a, e) => a + (Number(e.kcal) || 0), 0) / n;
  const protein = log.reduce((a, e) => a + (Number(e.protein) || 0), 0) / n;
  const t = currentTargets();
  const meter = (label, value, target, unit, color) => {
    const pct = target ? value / target : null;
    return h('div.st-nu-row',
      h('div.st-nu-line',
        h('span.st-nu-label', h('span.st-nu-swatch', { style: `background:${color}` }), label),
        h('span.st-nu-val', h('strong', fmtNum(value, 0)), target ? ` / ${fmtNum(target, 0)} ${unit}` : ` ${unit}`)),
      target ? h('div.st-nu-track', h('span', { style: `width:${Math.min(100, Math.round(pct * 100))}%;background:${color}` })) : null,
      target ? h('span.st-nu-pct', pct > 1.05 ? `${Math.round(pct * 100)} % – über dem Ziel` : `${Math.round(pct * 100)} % vom Ziel`) : null);
  };
  return h('button.card.card-pressable.st-nu', { type: 'button', onclick: () => navigate('#/nutrition') },
    h('div.st-nu-head',
      h('span', 'Ø pro Tag · letzte 7 Tage'),
      icon('chevronRight', { size: 18, cls: 'list-row-chevron' })),
    meter('Kalorien', kcal, t && t.kcal, 'kcal', 'var(--accent)'),
    meter('Eiweiß', protein, t && t.protein, 'g', 'var(--st-protein)'),
    h('p.st-cc-foot', `An ${n} von 7 Tagen erfasst – nur diese Tage zählen zum Schnitt.`,
      t ? null : ' Vervollständige dein Profil, um Ziele zu sehen.'));
}

// ===========================================================================
// Übungsdetail #/stats/exercise/<id>
// ===========================================================================

function backInfo() {
  const p = prevHash || '';
  if (p && p.startsWith('#/') && !p.startsWith('#/stats/exercise/') && p !== location.hash && p !== '#/welcome') {
    if (p === '#/stats' || p.startsWith('#/stats?')) return { back: () => history.back(), backLabel: 'Statistik' };
    if (p.startsWith('#/stats/exercises')) return { back: () => history.back(), backLabel: 'Übungen' };
    return { back: () => history.back(), backLabel: 'Zurück' };
  }
  return { back: '#/stats', backLabel: 'Statistik' };
}

function renderExercise(root, exerciseId) {
  const nav = backInfo();
  let showAll = false;

  function draw(anim = true) {
    ANIM = anim !== false;
    const info = getExercise(exerciseId);
    const hist = exerciseHistory(exerciseId); // neueste zuerst
    const subtitle = info.missing ? null : `${MUSCLES[info.muscle] || ''} · ${EQUIPMENT[info.equipment] || ''}`;
    const head = header({ title: info.name, subtitle, ...nav });

    if (!hist.length) {
      mount(root, h('div.st-page', head,
        h('div.card.st-ex-empty', info.missing
          ? emptyState({
            icon: 'info',
            title: 'Übung nicht gefunden',
            text: 'Diese Übung gibt es nicht (mehr) – vielleicht wurde sie gelöscht.',
            action: h('button.btn.btn-primary', { type: 'button', onclick: () => navigate('#/stats/exercises') }, 'Alle Übungen ansehen'),
          })
          : emptyState({
            icon: 'chart',
            title: 'Noch keine Daten',
            text: `Sobald du „${info.name}“ in einem Training abhakst, siehst du hier deinen Fortschritt – Bestwerte, Verlauf und alle Sätze.`,
            action: h('button.btn.btn-primary', { type: 'button', onclick: () => navigate('#/training') }, icon('dumbbell', { size: 20 }), 'Zum Training'),
          }))));
      return;
    }

    const chrono = [...hist].reverse();
    const timed = !!info.timed;
    const anyWeight = hist.some((x) => x.maxWeight > 0);
    const mode = timed ? 'time' : (info.bw || !anyWeight) ? 'reps' : 'weight';

    const blocks = [head, tilesFor(mode, hist)];
    if (hist.length < 2) {
      blocks.push(h('div.card.st-ex-single',
        h('div.st-ex-single-icon', icon('chart', { size: 22, stroke: 2.2 })),
        h('div',
          h('strong', 'Dein erster Eintrag ist gespeichert'),
          h('p', 'Ab dem zweiten Training mit dieser Übung siehst du hier Diagramme zu deinem Fortschritt.'))));
    } else {
      blocks.push(...chartsFor(mode, chrono));
    }
    blocks.push(sessionList(hist, info, mode));
    mount(root, h('div.st-page' + (ANIM ? '' : '.st-noanim'), blocks));
  }

  function tilesFor(mode, hist) {
    const count = hist.length;
    const firstAt = hist[hist.length - 1].startedAt;
    let bestE = 0, bestEAt = 0;
    let maxW = 0, maxWReps = 0, maxWAt = 0;
    let maxR = 0, maxRW = 0, maxRAt = 0;
    let bestTotal = 0, bestTotalAt = 0, totalSets = 0;
    for (const x of [...hist].reverse()) { // alt → neu: „>“ behält den ersten Zeitpunkt
      for (const st of x.sets) {
        const w = Number(st.weight) || 0, r = Number(st.reps) || 0;
        const est = e1rm(w, r);
        if (est > bestE) { bestE = est; bestEAt = x.startedAt; }
        if (w > maxW || (w === maxW && w > 0 && r > maxWReps)) { maxW = w; maxWReps = r; maxWAt = x.startedAt; }
        if (r > maxR || (r === maxR && w > maxRW)) { maxR = r; maxRW = w; maxRAt = x.startedAt; }
      }
      totalSets += x.sets.length;
      if (x.totalReps > bestTotal) { bestTotal = x.totalReps; bestTotalAt = x.startedAt; }
    }
    const tile = (ic, label, value, unit, sub) => h('div.stat-tile.st-kpi',
      h('span.stat-label', icon(ic, { size: 14, stroke: 2.4 }), h('span.st-kpi-label', label)),
      h('span.stat-value', value, unit ? h('span.stat-unit', unit) : null),
      h('span.stat-sub', sub));
    const since = `seit ${dateWithYear(firstAt)}`;
    let tiles;
    if (mode === 'weight') {
      tiles = [
        tile('trophy', 'Bestes 1RM', fmtNum(bestE, 1), 'kg', `geschätzt · ${shortDay(bestEAt)}`),
        tile('dumbbell', 'Schwerster Satz', fmtKg(maxW), 'kg', `× ${maxWReps} Wdh. · ${shortDay(maxWAt)}`),
        tile('repeat', 'Meiste Wdh.', fmtNum(maxR, 0), null, maxRW > 0 ? `mit ${fmtKg(maxRW)} kg · ${shortDay(maxRAt)}` : shortDay(maxRAt)),
        tile('calendar', 'Trainings', fmtNum(count, 0), null, since),
      ];
    } else if (mode === 'reps') {
      tiles = [
        tile('trophy', 'Meiste Wdh.', fmtNum(maxR, 0), null, `in einem Satz · ${shortDay(maxRAt)}`),
        tile('repeat', 'Bestes Training', fmtNum(bestTotal, 0), 'Wdh.', `gesamt · ${shortDay(bestTotalAt)}`),
        maxW > 0
          ? tile('dumbbell', 'Zusatzgewicht', fmtKg(maxW), 'kg', `× ${maxWReps} Wdh. · ${shortDay(maxWAt)}`)
          : tile('check', 'Sätze gesamt', fmtNum(totalSets, 0), null, 'Arbeitssätze'),
        tile('calendar', 'Trainings', fmtNum(count, 0), null, since),
      ];
    } else {
      const best = secParts(maxR);
      const tot = secParts(bestTotal);
      tiles = [
        tile('trophy', 'Längste Zeit', best.value, best.unit, `in einem Satz · ${shortDay(maxRAt)}`),
        tile('clock', 'Bestes Training', tot.value, tot.unit, `gesamt · ${shortDay(bestTotalAt)}`),
        tile('check', 'Sätze gesamt', fmtNum(totalSets, 0), null, 'Arbeitssätze'),
        tile('calendar', 'Trainings', fmtNum(count, 0), null, since),
      ];
    }
    return h('div.grid-2.st-kpis.st-ex-tiles', tiles);
  }

  function lineCard({ title, chrono, get, fmt, unit, color, digits = 1, goodUp = true, label, integer = false }) {
    const pts = chrono.map((x) => ({ x: x.startedAt, y: get(x), when: x.startedAt, wid: x.workoutId })).filter((p) => p.y > 0);
    if (pts.length < 2) return null;
    const lastP = pts[pts.length - 1], firstP = pts[0];
    const diff = lastP.y - firstP.y;
    return section(title, chartCard({
      title: `Zuletzt · ${formatRelativeDay(lastP.when)}`,
      value: fmt(lastP.y), unit, color,
      note: h('span.st-bw-note', deltaChip(diff, unit, { digits, goodUp }), h('span', ` seit ${dateWithYear(firstP.when)}`)),
      chart: (onSelect) => lineChart({
        data: pts.map((p) => ({ x: p.x, y: p.y, valueText: fmt(p.y), unit, title: relOrDate(dateKey(new Date(p.when))), note: workoutName(p.wid) })),
        color, onSelect, height: 176, yFormat: (v) => fmtNum(v, v % 1 ? 1 : 0), label, animate: ANIM,
        integer, minSpan: integer ? 4 : 0,
      }),
    }));
  }

  function barsCard({ title, chrono, get, fmtParts, label, foot }) {
    const recent = chrono.slice(-30);
    const vals = recent.map(get);
    const avg = vals.reduce((a, b) => a + b, 0) / (vals.length || 1);
    const a = fmtParts(avg);
    const max = Math.max(...vals);
    return section(title, chartCard({
      title: chrono.length > recent.length ? 'Ø pro Training · letzte 30' : 'Ø pro Training',
      value: a.value, unit: a.unit,
      note: `${shortDay(recent[0].startedAt)} – ${shortDay(recent[recent.length - 1].startedAt)}`,
      chart: (onSelect) => barChart({
        data: recent.map((x, i) => {
          const p = fmtParts(vals[i]);
          return { label: formatDateShort(new Date(x.startedAt)), value: vals[i], valueText: p.value, unit: p.unit, title: relOrDate(dateKey(new Date(x.startedAt))), note: workoutName(x.workoutId) };
        }),
        onSelect, height: 168, label: title, animate: ANIM,
        yFormat: label === 'vol' ? volAxis(max) : (v) => fmtNum(v, 0),
      }),
      footer: foot ? h('p.st-cc-foot', foot) : null,
    }));
  }

  function chartsFor(mode, chrono) {
    const out = [];
    if (mode === 'weight') {
      out.push(lineCard({ title: 'Geschätztes 1RM', chrono, get: (x) => x.bestE1rm, fmt: (v) => fmtNum(v, 1), unit: 'kg', color: 'var(--accent)', label: 'Geschätztes 1RM im Verlauf' }));
      out.push(lineCard({ title: 'Maximalgewicht', chrono, get: (x) => x.maxWeight, fmt: (v) => fmtKg(v), unit: 'kg', color: 'var(--st-weight)', digits: 2, label: 'Maximalgewicht im Verlauf' }));
      out.push(barsCard({ title: 'Volumen pro Training', chrono, get: (x) => x.volume, fmtParts: volParts, label: 'vol', foot: 'Gewicht × Wiederholungen aller Arbeitssätze dieser Übung.' }));
      const card = out[0];
      if (card) card.append(h('p.caption.st-ex-cap', 'Das 1RM wird aus deinem besten Satz geschätzt (Epley-Formel) – du musst es nie wirklich testen.'));
    } else if (mode === 'reps') {
      out.push(lineCard({ title: 'Meiste Wiederholungen', chrono, get: (x) => Math.max(...x.sets.map((st) => Number(st.reps) || 0)), fmt: (v) => fmtNum(v, 0), unit: 'Wdh.', color: 'var(--accent)', digits: 0, integer: true, label: 'Beste Wiederholungen pro Satz' }));
      out.push(barsCard({ title: 'Wiederholungen pro Training', chrono, get: (x) => x.totalReps, fmtParts: (v) => ({ value: fmtNum(v, 0), unit: 'Wdh.' }), label: 'reps' }));
      if (chrono.some((x) => x.maxWeight > 0)) {
        out.push(lineCard({ title: 'Zusatzgewicht', chrono, get: (x) => x.maxWeight, fmt: (v) => fmtKg(v), unit: 'kg', color: 'var(--st-weight)', digits: 2, label: 'Zusatzgewicht im Verlauf' }));
      }
    } else {
      out.push(lineCard({ title: 'Längste Zeit', chrono, get: (x) => Math.max(...x.sets.map((st) => Number(st.reps) || 0)), fmt: (v) => fmtNum(v, 0), unit: 's', color: 'var(--accent)', digits: 0, integer: true, label: 'Längste Haltezeit' }));
      out.push(barsCard({ title: 'Gesamtzeit pro Training', chrono, get: (x) => x.totalReps, fmtParts: (v) => ({ value: fmtNum(v, 0), unit: 's' }), label: 'time' }));
    }
    const list = out.filter(Boolean);
    if (!list.length) {
      list.push(h('div.card.st-ex-single',
        h('div.st-ex-single-icon', icon('chart', { size: 22, stroke: 2.2 })),
        h('div', h('strong', 'Noch kein Verlauf'), h('p', 'Für Diagramme brauchst du mindestens zwei Trainings mit Werten.'))));
    }
    return list;
  }

  function sessionList(hist, info, mode) {
    const limit = 10;
    const shown = showAll ? hist : hist.slice(0, limit);
    const rows = shown.map((x) => {
      const w = store.get('workouts', x.workoutId);
      const d = new Date(x.startedAt);
      const best = x.bestSet;
      const setsEl = h('span.st-sess-sets', x.sets.map((st) => h('span.st-set' + (st === best && x.sets.length > 1 && mode === 'weight' ? '.best' : ''), fmtSetShort(st, info))));
      let right = null;
      if (mode === 'weight') right = h('span.st-sess-val', h('strong', fmtNum(x.bestE1rm, 1)), h('span', '1RM'));
      else if (mode === 'reps') right = h('span.st-sess-val', h('strong', fmtNum(x.totalReps, 0)), h('span', 'Wdh.'));
      else right = h('span.st-sess-val', h('strong', fmtNum(x.totalReps, 0)), h('span', 'Sek.'));
      return h('button.st-sess', { type: 'button', onclick: () => navigate('#/training/history/' + encodeURIComponent(x.workoutId)), disabled: !w },
        h('span.st-date-badge',
          h('span.st-date-wd', fmtWd.format(d).replace('.', '')),
          h('span.st-date-day', String(d.getDate()))),
        h('span.st-sess-main',
          h('span.st-sess-title', h('span.st-sess-name', (w && w.name) || 'Training'), h('span.st-sess-date', relOrDate(dateKey(d)))),
          setsEl),
        right,
        icon('chevronRight', { size: 16, cls: 'list-row-chevron' }));
    });
    const more = !showAll && hist.length > limit
      ? h('button.st-rec-more', { type: 'button', onclick: () => { showAll = true; draw(false); } },
        h('span', `Alle ${hist.length} Trainings anzeigen`), icon('chevronDown', { size: 18, cls: 'list-row-chevron' }))
      : null;
    return section('Verlauf', h('div.list-group.st-sess-group', rows, more));
  }

  draw(true);
  const unsubs = [store.on('workouts', () => draw(false)), store.on('exercises', () => draw(false))];
  return () => unsubs.forEach((u) => u());
}

function workoutName(id) {
  const w = id ? store.get('workouts', id) : null;
  return (w && w.name) || 'Training';
}

/** "70 × 8", "12 Wdh.", "45 s" */
function fmtSetShort(st, info) {
  const w = Number(st.weight) || 0, r = Number(st.reps) || 0;
  if (info.timed) return w > 0 ? `+${fmtKg(w)} kg · ${r} s` : `${r} s`;
  if (!(w > 0)) return `${r} Wdh.`;
  return info.bw ? `+${fmtKg(w)} × ${r}` : `${fmtKg(w)} × ${r}`;
}

// ===========================================================================
// Übungsliste #/stats/exercises
// ===========================================================================

function renderExerciseList(root) {
  let query = '';
  const listWrap = h('div.st-exlist');
  const search = h('input.input', {
    type: 'search', placeholder: 'Übung suchen', autocomplete: 'off', enterkeyhint: 'search', 'aria-label': 'Übung suchen',
    oninput: (e) => { query = e.target.value; drawList(); },
  });
  let sums = [];

  function compute() {
    sums = [...exerciseSummaries(workoutsSorted()).values()].sort((a, b) => b.last - a.last);
  }

  function drawList() {
    if (!sums.length) {
      mount(listWrap, h('div.card.st-ex-empty', emptyState({
        icon: 'dumbbell', title: 'Noch keine Übungen trainiert',
        text: 'Hier erscheinen alle Übungen, die du schon gemacht hast – mit Bestwerten und Verlauf.',
        action: h('button.btn.btn-primary', { type: 'button', onclick: () => navigate('#/training') }, 'Zum Training'),
      })));
      return;
    }
    const q = normalize(query);
    const list = sums.filter((m) => !q || normalize(getExercise(m.id).name).includes(q) || normalize(MUSCLES[getExercise(m.id).muscle]).includes(q));
    if (!list.length) {
      mount(listWrap, h('p.st-exlist-none', `Keine trainierte Übung zu „${query}“ gefunden.`));
      return;
    }
    mount(listWrap, h('div.list-group.st-rec-group', list.map((m) => exerciseRow(m, { list: true }))),
      h('p.caption', '1RM = geschätztes Maximalgewicht für eine Wiederholung, berechnet aus deinem besten Satz.'));
  }

  function draw() {
    compute();
    mount(root, h('div.st-page',
      header({ title: 'Übungen', subtitle: sums.length ? `${plural(sums.length, 'trainierte Übung', 'trainierte Übungen')} · neueste zuerst` : null, back: '#/stats', backLabel: 'Statistik' }),
      sums.length > 3 ? h('div.search-field.st-exlist-search', icon('search', { size: 18 }), search) : null,
      listWrap));
    drawList();
  }

  draw();
  const unsub = store.on('workouts', () => { compute(); drawList(); });
  return () => unsub();
}

