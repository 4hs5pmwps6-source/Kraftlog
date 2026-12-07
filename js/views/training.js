// Training (Tab 1): Startseite, laufendes Training, Verlauf (Liste/Detail/Bearbeiten), Timer-Seite,
// globales Banner für ein laufendes Training.
//
// Routen:
//   #/training                    Start
//   #/training/workout            laufendes Training (Tab-Leiste ausgeblendet)
//   #/training/history            alle Trainings nach Monat
//   #/training/history/<id>       Detail
//   #/training/history/<id>/edit  Bearbeiten
//   #/training/timer              Pausentimer & Stoppuhr
//
// Vertrag (SPEC): startWorkout({ name, planId, dayId, exercises }) → Promise<boolean>, isWorkoutActive().

import { store } from '../store.js';
import {
  h, icon, mount, header, iconButton, section, emptyState, navigate, sheet, confirmDialog, actionSheet,
  promptDialog, toast, stepper, unlockAudio,
} from '../ui.js';
import {
  uid, deepClone, fmtNum, parseNum, formatDuration, formatRelativeDay, formatWeekday, formatDateShort,
  formatTime, formatDate, workoutVolume, workoutSetCount, weekStartKey, parseDateKey, e1rm, setVolume, dateKey, clamp,
} from '../util.js';
import { getExercise, MUSCLE_COLORS } from '../data/exercises.js';
import { workoutsSorted, lastPerformance, exerciseHistory, detectRecords } from '../history.js';
import { getActivePlan, nextPlanDay, formatSetsReps } from '../plan-utils.js';
import { pickExercises } from '../exercise-picker.js';
import { restTimer, renderTimerPage, fmtClock } from './timer.js';

// ===========================================================================
// Konstanten & kleine Helfer
// ===========================================================================

const SET_TYPES = {
  normal: { label: 'Normaler Satz', short: '', icon: 'dumbbell' },
  warmup: { label: 'Aufwärmsatz', short: 'A', icon: 'flame' },
  drop: { label: 'Dropsatz', short: 'D', icon: 'chevronDown' },
  failure: { label: 'Bis Versagen', short: 'V', icon: 'bolt' },
};
const REST_PRESETS = [45, 60, 90, 120, 150, 180, 240];
const fmtMonth = new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric' });
const fmtDayLong = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });

const exName = (id) => getExercise(id).name;
const isNum = (v) => typeof v === 'number' && !Number.isNaN(v);
const restOf = (ex) => ex.restSec || store.settings().defaultRest || 90;

/** Zahl für Eingabefelder: "62,5" ohne Tausenderpunkt. */
function inputValue(v) { return isNum(v) ? fmtNum(v, 2).replace(/\./g, '') : ''; }
function fmtKg(v) { return fmtNum(v, 2); }

/** Volumen → { value, unit } */
function volParts(kg) {
  if (kg >= 1000) return { value: fmtNum(kg / 1000, 1), unit: 't' };
  return { value: fmtNum(kg, 0), unit: 'kg' };
}
function fmtVolume(kg) { const p = volParts(kg); return `${p.value} ${p.unit}`; }

/** Dauer in Sekunden → { value, unit } für Kacheln */
function durParts(sec) {
  const min = Math.round(sec / 60);
  if (min < 60) return { value: String(min), unit: 'Min.' };
  return { value: `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`, unit: 'Std.' };
}
function fmtDur(sec) {
  const min = Math.max(1, Math.round(sec / 60));
  if (min < 60) return `${min} Min.`;
  const hh = Math.floor(min / 60), mm = min % 60;
  return mm ? `${hh} Std. ${mm} Min.` : `${hh} Std.`;
}
function workoutDuration(w) { return Math.max(0, ((w.endedAt || Date.now()) - w.startedAt) / 1000); }
function plural(n, one, many) { return `${fmtNum(n, 0)} ${n === 1 ? one : many}`; }

function countSets(w) {
  let done = 0, total = 0;
  for (const ex of w.exercises || []) for (const s of ex.sets || []) { total++; if (s.done) done++; }
  return { done, total };
}

function exDot(exerciseId, size = 'm') {
  const ex = getExercise(exerciseId);
  return h('span.tr-dot.tr-dot-' + size, { style: `--dot:${MUSCLE_COLORS[ex.muscle] || 'var(--accent)'}` }, (ex.name || '?').slice(0, 1));
}

/** "70 × 8", "8 Wdh." (Körpergewicht), "45 s" (Halteübung) */
function fmtSet(s, ex) {
  const reps = isNum(Number(s.reps)) && s.reps != null ? s.reps : '–';
  if (ex && ex.timed) return Number(s.weight) > 0 ? `${fmtKg(s.weight)} kg · ${reps} s` : `${reps} s`;
  if (!(Number(s.weight) > 0)) return `${reps} Wdh.`;
  return `${fmtKg(s.weight)} × ${reps}`;
}

/** "Letztes Mal: 4 × 8 · 72,5 kg" */
function fmtLast(last, ex) {
  if (!last || !last.sets.length) return null;
  const reps = last.sets.map((s) => Number(s.reps) || 0);
  const minR = Math.min(...reps), maxR = Math.max(...reps);
  const r = minR === maxR ? `${minR}` : `${minR}–${maxR}`;
  const unit = ex.timed ? ' s' : '';
  const w = last.maxWeight > 0 ? ` · ${fmtKg(last.maxWeight)} kg` : '';
  return `${last.sets.length} × ${r}${unit}${w}`;
}

/** Fortschritts-Tipp: letztes Mal alle Arbeitssätze am oberen Ende des Zielbereichs. */
function progressionTip(ex, last) {
  if (!last || !ex.repsMax || ex.repsMax <= 1) return null;
  if (!(last.maxWeight > 0)) return null;
  const sets = last.sets;
  if (!sets.length) return null;
  const allTop = sets.every((s) => (Number(s.reps) || 0) >= ex.repsMax);
  if (!allTop) return null;
  const step = Number(store.settings().weightStep) || 2.5;
  return { step, target: Math.round((last.maxWeight + step) * 100) / 100 };
}

function isEditableTarget(el) { return el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA'); }

// ===========================================================================
// Öffentlicher Vertrag
// ===========================================================================

export function isWorkoutActive() { return !!store.getMeta('activeWorkout'); }

function newSet({ weight = null, reps = null, type = 'normal', done = false, pre = true } = {}) {
  const s = { id: uid('s_'), weight: isNum(weight) ? weight : null, reps: isNum(reps) ? reps : null, done, type };
  if (pre) s.pre = { weight: s.weight, reps: s.reps };
  return s;
}

/** Plan-Übung → Trainings-Übung mit vorausgefüllten Sätzen (letzte Leistung oder Zielwerte). */
function buildExercise(pe) {
  const last = lastPerformance(pe.exerciseId);
  const n = clamp(Math.round(Number(pe.sets)) || (last ? last.sets.length : 3), 1, 12);
  const repsTarget = Number(pe.repsMax) || Number(pe.repsMin) || null;
  const sets = [];
  for (let i = 0; i < n; i++) {
    const ls = last ? (last.sets[i] || last.sets[last.sets.length - 1]) : null;
    sets.push(ls
      ? newSet({ weight: Number(ls.weight), reps: Number(ls.reps) })
      : newSet({ weight: null, reps: repsTarget }));
  }
  return {
    id: uid('we_'),
    exerciseId: pe.exerciseId,
    note: pe.note || '',
    restSec: Number(pe.restSec) || null,
    repsMin: Number(pe.repsMin) || null,
    repsMax: Number(pe.repsMax) || null,
    sets,
  };
}

/**
 * Neues Training starten. exercises im Plan-Tag-Format [{ exerciseId, sets, repsMin, repsMax, restSec, note }].
 * Fragt nach, falls schon ein Training läuft. → Promise<boolean>
 */
export async function startWorkout({ name, planId = null, dayId = null, exercises = [] } = {}) {
  unlockAudio(); // muss synchron in der Tipp-Geste passieren (iOS)
  const current = store.getMeta('activeWorkout');
  if (current) {
    const { done } = countSets(current);
    const ok = await confirmDialog({
      title: 'Laufendes Training verwerfen?',
      text: `„${current.name || 'Training'}“ läuft noch${done ? ` (${plural(done, 'Satz', 'Sätze')} abgehakt)` : ''}. Wenn du ein neues Training startest, wird es verworfen.`,
      confirmLabel: 'Verwerfen & starten',
      cancelLabel: 'Abbrechen',
      danger: true,
    });
    if (!ok) return false;
    restTimer.stop();
  }
  const aw = {
    id: uid('wo_'),
    name: (name || 'Freies Training').trim() || 'Freies Training',
    startedAt: Date.now(),
    planId: planId || null,
    planDayId: dayId || null,
    notes: '',
    exercises: (exercises || []).filter((e) => e && e.exerciseId).map(buildExercise),
  };
  store.setMeta('activeWorkout', aw);
  navigate('#/training/workout');
  return true;
}

// ===========================================================================
// Routing
// ===========================================================================

export function render(root, ctx) {
  const [p0, p1, p2] = ctx.parts;
  if (p0 === 'workout') return renderWorkout(root, ctx);
  if (p0 === 'timer') return renderTimerPage(root, ctx);
  if (p0 === 'history' && p1 && p2 === 'edit') return renderHistoryEdit(root, ctx, p1);
  if (p0 === 'history' && p1) return renderHistoryDetail(root, ctx, p1);
  if (p0 === 'history') return renderHistoryList(root, ctx);
  return renderHome(root, ctx);
}

// ===========================================================================
// Globales Banner (laufendes Training auf anderen Seiten)
// ===========================================================================

export function init(app) {
  const el = app.banner;
  restTimer.resume();
  let doneFlashUntil = 0;

  const btn = h('button.tr-banner', { type: 'button', onclick: () => navigate('#/training/workout'), 'aria-label': 'Zum laufenden Training' });
  const dot = h('span.tr-banner-dot');
  const title = h('span.tr-banner-title');
  const time = h('span.tr-banner-time');
  const rest = h('span.tr-banner-rest');
  mount(btn, dot, h('span.tr-banner-main', title, time), rest, icon('chevronRight', { size: 18, cls: 'tr-banner-chev' }));
  mount(el, btn);

  function shouldShow() {
    const aw = store.getMeta('activeWorkout');
    if (!aw) return false;
    const r = location.hash.replace(/^#\/?/, '').split('?')[0].replace(/\/+$/, '');
    if (r === 'training/workout' || r.startsWith('welcome')) return false;
    if (r === 'training' || r === '') return false; // Startseite zeigt bereits die Karte „Training läuft“
    return true;
  }
  function update() {
    const show = shouldShow();
    el.hidden = !show;
    document.body.classList.toggle('has-banner', show);
    if (!show) return;
    const aw = store.getMeta('activeWorkout');
    title.textContent = 'Training läuft';
    time.textContent = formatDuration((Date.now() - aw.startedAt) / 1000);
    const st = restTimer.state();
    if (st.running) {
      rest.hidden = false;
      rest.className = 'tr-banner-rest';
      mount(rest, icon('timer', { size: 15, stroke: 2.4 }), fmtClock(st.remaining));
    } else if (Date.now() < doneFlashUntil) {
      rest.hidden = false;
      rest.className = 'tr-banner-rest done';
      mount(rest, icon('check', { size: 15, stroke: 2.6 }), 'Pause vorbei');
    } else {
      rest.hidden = true;
    }
  }
  update();
  setInterval(update, 1000);
  window.addEventListener('hashchange', () => setTimeout(update, 0));
  store.on('meta:activeWorkout', update);
  store.on('*', (d) => { if (d && (d.type === 'import' || d.type === 'clear')) update(); });
  restTimer.on((st, type, info) => {
    if (type === 'done' && !(info && info.late)) doneFlashUntil = Date.now() + 4000;
    if (type !== 'tick') update();
  });
}

// ===========================================================================
// Startseite
// ===========================================================================

let selectedDay = { planId: null, dayId: null, nextId: null };

function renderHome(root) {
  const cleanups = [];
  let heroTimeEl = null, heroRestEl = null;

  function weekStats() {
    const monday = parseDateKey(weekStartKey(new Date())).getTime();
    const ws = workoutsSorted().filter((w) => w.startedAt >= monday);
    const target = clamp(Number(store.profile().trainingDays) || 3, 1, 7);
    return {
      count: ws.length,
      target,
      volume: ws.reduce((a, w) => a + workoutVolume(w), 0),
      time: ws.reduce((a, w) => a + workoutDuration(w), 0),
    };
  }

  function activeHero(aw) {
    const { done, total } = countSets(aw);
    heroTimeEl = h('span.tabular', formatDuration((Date.now() - aw.startedAt) / 1000));
    heroRestEl = h('div.tr-hero-rest', { hidden: true });
    return h('div.hero-card.tr-hero.tr-hero-live',
      h('div.tr-hero-kicker', h('span.tr-live-dot'), 'Training läuft · ', heroTimeEl),
      h('h2.tr-hero-title', aw.name || 'Training'),
      h('p.tr-hero-meta', total ? `${done} von ${plural(total, 'Satz', 'Sätzen')} erledigt` : 'Noch keine Übungen'),
      total ? h('div.tr-hero-progress', h('span', { style: `width:${Math.round((done / total) * 100)}%` })) : null,
      heroRestEl,
      h('button.btn.btn-large.btn-block.tr-hero-btn', { type: 'button', onclick: () => navigate('#/training/workout') },
        icon('play', { size: 20 }), 'Fortsetzen'),
    );
  }

  function planHero(plan) {
    const next = nextPlanDay(plan);
    if (!next) return null;
    // Auswahl zurücksetzen, wenn sich Plan oder „nächster Tag“ geändert hat (z. B. nach einem Training)
    if (selectedDay.planId !== plan.id || selectedDay.nextId !== next.day.id || !plan.days.some((d) => d.id === selectedDay.dayId)) {
      selectedDay = { planId: plan.id, dayId: next.day.id, nextId: next.day.id };
    }
    const day = plan.days.find((d) => d.id === selectedDay.dayId) || next.day;
    const isNext = day.id === next.day.id;
    const exs = day.exercises || [];
    const estMin = Math.round(exs.reduce((a, pe) => a + (pe.sets || 3) * (40 + (pe.restSec || 90)), 0) / 60 / 5) * 5;

    const chips = plan.days.length > 1 ? h('div.chips.scroll.tr-hero-chips',
      plan.days.map((d) => h('button.chip.tr-glass-chip' + (d.id === day.id ? '.active' : ''), {
        type: 'button',
        onclick: () => { selectedDay = { planId: plan.id, dayId: d.id, nextId: next.day.id }; draw(); },
      }, d.name))) : null;

    const preview = exs.slice(0, 6).map((pe) => h('li.tr-hero-ex',
      h('span.tr-hero-ex-name', exName(pe.exerciseId)),
      h('span.tr-hero-ex-sets', formatSetsReps(pe))));
    if (exs.length > 6) preview.push(h('li.tr-hero-ex.more', h('span.tr-hero-ex-name', `+ ${exs.length - 6} weitere`)));

    return h('div.hero-card.tr-hero',
      h('div.tr-hero-kicker', h('span.tr-kicker-text', isNext ? 'Nächstes Training' : 'Ausgewählter Tag'), h('span.tr-hero-plan', plan.name)),
      h('h2.tr-hero-title', day.name),
      h('p.tr-hero-meta', exs.length ? `${plural(exs.length, 'Übung', 'Übungen')}${estMin ? ` · ca. ${estMin} Min.` : ''}` : 'Dieser Tag hat noch keine Übungen.'),
      chips,
      preview.length ? h('ul.tr-hero-list', preview) : null,
      h('button.btn.btn-large.btn-block.tr-hero-btn', {
        type: 'button',
        onclick: () => startWorkout({ name: day.name, planId: plan.id, dayId: day.id, exercises: exs }),
      }, icon('play', { size: 20 }), 'Training starten'),
    );
  }

  function emptyPlanCard(plan) {
    return h('div.card.tr-noplan',
      h('div.tr-noplan-icon.accent', icon('list', { size: 26, stroke: 2 })),
      h('h3.tr-noplan-title', `„${plan.name}“ hat noch keine Trainingstage`),
      h('p.tr-noplan-text', 'Füge im Plan-Editor Tage und Übungen hinzu – dann schlage ich dir hier immer das nächste Training vor.'),
      h('button.btn.btn-tinted.btn-block', { type: 'button', onclick: () => navigate(`#/plans/${encodeURIComponent(plan.id)}/edit`) }, icon('edit', { size: 20 }), 'Plan bearbeiten'),
    );
  }

  function noPlanCard() {
    return h('div.card.tr-noplan',
      h('div.tr-noplan-icon', icon('sparkles', { size: 26, stroke: 2 })),
      h('h3.tr-noplan-title', 'Noch kein Trainingsplan'),
      h('p.tr-noplan-text', 'Lass dir vom Claude-Trainer einen Plan zuschneiden, der zu deinem Ziel passt – oder stell dir offline in einer Minute einen zusammen.'),
      h('div.stack',
        h('button.btn.btn-ai.btn-block', { type: 'button', onclick: () => navigate('#/plans/coach') }, icon('sparkles', { size: 20 }), 'Plan mit Claude erstellen'),
        h('button.btn.btn-secondary.btn-block', { type: 'button', onclick: () => navigate('#/plans/generator') }, icon('list', { size: 20 }), 'Plan-Assistent (offline)'),
      ),
    );
  }

  function weekSection() {
    const s = weekStats();
    const vol = volParts(s.volume);
    const dur = durParts(s.time);
    const dots = h('div.tr-week-dots', Array.from({ length: Math.max(s.target, s.count) }, (_, i) =>
      h('span' + (i < s.count ? '.on' : ''))));
    return section('Diese Woche',
      h('div.grid-3',
        h('div.stat-tile',
          h('span.stat-label', icon('flame', { size: 14, stroke: 2.4 }), 'Trainings'),
          h('span.stat-value', String(s.count), h('span.stat-unit', `/${s.target}`)),
          dots),
        h('div.stat-tile',
          h('span.stat-label', icon('dumbbell', { size: 14, stroke: 2.4 }), 'Volumen'),
          h('span.stat-value', vol.value, h('span.stat-unit', vol.unit))),
        h('div.stat-tile',
          h('span.stat-label', icon('clock', { size: 14, stroke: 2.4 }), 'Zeit'),
          h('span.stat-value', dur.value, h('span.stat-unit', dur.unit))),
      ));
  }

  function historySection() {
    const all = workoutsSorted();
    const recent = all.slice(0, 5);
    const title = h('h2.section-title', 'Verlauf',
      all.length ? h('a.section-link', { href: '#/training/history' }, 'Alle') : null);
    if (!recent.length) {
      return h('section.section', title, h('div.card.tr-empty-card',
        emptyState({ icon: 'history', title: 'Noch keine Trainings', text: 'Sobald du dein erstes Training beendest, findest du es hier – mit allen Sätzen und Rekorden.' })));
    }
    return h('section.section', title, h('div.list-group.tr-hist-group', recent.map(historyRow)));
  }

  function draw() {
    const aw = store.getMeta('activeWorkout');
    const plan = getActivePlan();
    heroTimeEl = null; heroRestEl = null;
    mount(root,
      header({
        title: 'Training',
        subtitle: fmtDayLong.format(new Date()),
        actions: [iconButton('timer', { label: 'Timer', onclick: () => navigate('#/training/timer') })],
      }),
      h('div.tr-home-top',
        aw ? activeHero(aw) : plan ? ((plan.days || []).length ? planHero(plan) : emptyPlanCard(plan)) : noPlanCard(),
        aw ? null : h('button.btn.btn-secondary.btn-block.tr-free-btn', {
          type: 'button',
          onclick: () => startWorkout({ name: 'Freies Training', exercises: [] }),
        }, icon('plus', { size: 20, stroke: 2.4 }), 'Freies Training starten'),
      ),
      weekSection(),
      historySection(),
    );
    updateLive();
  }

  function updateLive() {
    const aw = store.getMeta('activeWorkout');
    if (aw && heroTimeEl) heroTimeEl.textContent = formatDuration((Date.now() - aw.startedAt) / 1000);
    if (heroRestEl) {
      const st = restTimer.state();
      heroRestEl.hidden = !st.running;
      if (st.running) mount(heroRestEl, icon('timer', { size: 16, stroke: 2.4 }), `Pause: ${fmtClock(st.remaining)}`);
    }
  }

  draw();
  let lastActive = !!store.getMeta('activeWorkout');
  const iv = setInterval(updateLive, 1000);
  cleanups.push(() => clearInterval(iv));
  cleanups.push(store.on('workouts', draw));
  cleanups.push(store.on('plans', draw));
  cleanups.push(store.on('meta:activePlanId', draw));
  cleanups.push(store.on('meta:profile', draw));
  cleanups.push(store.on('meta:activeWorkout', () => {
    const now = !!store.getMeta('activeWorkout');
    if (now !== lastActive) { lastActive = now; draw(); }
  }));
  cleanups.push(restTimer.on((st, type) => { if (type !== 'tick') updateLive(); }));
  return () => cleanups.forEach((f) => f());
}

/** Zeile für Verlaufslisten. */
function historyRow(w) {
  const d = new Date(w.startedAt);
  const sets = workoutSetCount(w);
  const rel = formatRelativeDay(w.startedAt);
  const meta = [
    rel === 'Heute' || rel === 'Gestern' ? rel : null,
    `${Math.max(1, Math.round(workoutDuration(w) / 60))} Min.`,
    fmtVolume(workoutVolume(w)),
    plural(sets, 'Satz', 'Sätze'),
  ].filter(Boolean);
  return h('button.tr-hist-row', { type: 'button', onclick: () => navigate('#/training/history/' + encodeURIComponent(w.id)) },
    h('span.tr-date-badge',
      h('span.tr-date-wd', new Intl.DateTimeFormat('de-DE', { weekday: 'short' }).format(d).replace('.', '')),
      h('span.tr-date-day', String(d.getDate()))),
    h('span.tr-hist-main',
      h('span.tr-hist-name', w.name || 'Training'),
      h('span.tr-hist-meta', meta.join(' · '))),
    icon('chevronRight', { size: 18, cls: 'list-row-chevron' }),
  );
}

// ===========================================================================
// Übungs-Editor (gemeinsam für laufendes Training und Verlauf-Bearbeitung)
// ===========================================================================

/**
 * createEditor({ getW, mode: 'live'|'edit', commit })
 *   getW(): aktuelles Workout-Objekt (wird direkt verändert)
 *   commit(): nach jeder Änderung (speichern bzw. „geändert“ markieren)
 * Gibt { el, renderAll(), renderCard(exId, opts) } zurück.
 */
function createEditor({ getW, mode, commit, onAddExercise }) {
  const live = mode === 'live';
  const el = h('div.tr-ex-list' + (live ? '.live' : '.edit'));
  const lastCache = new Map();
  const lastFor = (exerciseId) => {
    if (!lastCache.has(exerciseId)) {
      lastCache.set(exerciseId, live ? lastPerformance(exerciseId) : null);
    }
    return lastCache.get(exerciseId);
  };

  function findEx(exId) {
    const w = getW();
    const idx = w.exercises.findIndex((e) => e.id === exId);
    return { w, ex: w.exercises[idx], idx };
  }

  function renderAll() {
    const w = getW();
    mount(el, w.exercises.map((ex) => card(ex)));
  }

  function renderCard(exId, opts = {}) {
    const old = el.querySelector(`[data-ex="${CSS.escape(exId)}"]`);
    const { ex } = findEx(exId);
    if (!ex) { if (old) old.remove(); return; }
    const fresh = card(ex, opts);
    if (old) old.replaceWith(fresh); else el.appendChild(fresh);
  }

  function setLabelIndex(ex) {
    // Nummern nur für Arbeitssätze; Aufwärmen = A, Drop = D, Versagen = V
    let n = 0;
    return ex.sets.map((s) => {
      if (s.type === 'warmup') return { label: 'A', workIdx: -1 };
      const idx = n++;
      return { label: s.type === 'drop' ? 'D' : s.type === 'failure' ? 'V' : String(idx + 1), workIdx: idx, num: idx + 1 };
    });
  }

  function card(ex, { justDone } = {}) {
    const info = getExercise(ex.exerciseId);
    const last = lastFor(ex.exerciseId);
    const labels = setLabelIndex(ex);
    const doneCount = ex.sets.filter((s) => s.done).length;
    const allDone = ex.sets.length > 0 && doneCount === ex.sets.length;

    const target = [];
    if (ex.repsMin || ex.repsMax) {
      const workSets = ex.sets.filter((s) => s.type !== 'warmup').length;
      target.push(`Ziel ${formatSetsReps({ sets: workSets || ex.sets.length, repsMin: ex.repsMin || ex.repsMax, repsMax: ex.repsMax || ex.repsMin })}${info.timed ? ' s' : ''}`);
    }
    if (live) target.push(`Pause ${fmtClock(restOf(ex))}`);

    const head = h('div.tr-ex-head',
      h('button.tr-ex-title', { type: 'button', onclick: () => exerciseMenu(ex.id), 'aria-label': `${info.name} – Optionen` },
        exDot(ex.exerciseId),
        h('span.tr-ex-titles',
          h('span.tr-ex-name', info.name),
          target.length ? h('span.tr-ex-sub', target.join(' · ')) : null)),
      ex.sets.length ? h('span.tr-ex-count' + (allDone ? '.all' : ''), allDone ? icon('check', { size: 13, stroke: 3 }) : null, `${doneCount}/${ex.sets.length}`) : null,
      h('button.tr-ex-more', { type: 'button', 'aria-label': 'Optionen', onclick: () => exerciseMenu(ex.id) }, icon('more', { size: 20 })),
    );

    const infoLines = [];
    if (live) {
      const lastTxt = fmtLast(last, info);
      infoLines.push(h('div.tr-ex-last', icon('history', { size: 14, stroke: 2.2 }),
        lastTxt ? h('span', 'Letztes Mal: ', h('strong', lastTxt)) : h('span', 'Zum ersten Mal – viel Erfolg!')));
      const tip = progressionTip(ex, last);
      const tipApplicable = tip && ex.sets.some((s) => !s.done && s.type !== 'warmup' && (Number(s.weight) || 0) < tip.target);
      if (tip && tipApplicable && !ex.tipDismissed) {
        infoLines.push(h('button.tr-tip', {
          type: 'button',
          onclick: () => {
            for (const s of ex.sets) {
              if (s.done || s.type === 'warmup') continue;
              if ((Number(s.weight) || 0) < tip.target) { s.weight = tip.target; if (s.pre) s.pre.weight = tip.target; }
            }
            ex.tipDismissed = true;
            commit();
            renderCard(ex.id);
            toast(`Gewicht auf ${fmtKg(tip.target)} kg erhöht`, { type: 'success' });
          },
        },
          icon('bolt', { size: 15, stroke: 2.4 }),
          h('span.tr-tip-text', h('strong', `Tipp: +${fmtKg(tip.step)} kg`), ` – letztes Mal alle Sätze geschafft`),
          h('span.tr-tip-apply', 'Übernehmen')));
      }
    }
    if (ex.note) {
      infoLines.push(h('button.tr-ex-note', { type: 'button', onclick: () => editNote(ex.id) }, icon('edit', { size: 14, stroke: 2.2 }), h('span', ex.note)));
    }

    const kgHead = info.bw ? '+kg' : 'kg';
    const repsHead = info.timed ? 'Sek.' : 'Wdh.';
    const rows = ex.sets.map((s, i) => setRow(ex, s, i, labels[i], last, info, s.id === justDone));
    const table = ex.sets.length ? h('div.tr-sets',
      h('div.tr-set-head',
        h('span', 'Satz'),
        live ? h('span', 'Vorher') : null,
        h('span', kgHead),
        h('span', repsHead),
        h('span.tr-set-head-check', icon('check', { size: 14, stroke: 3 }))),
      rows) : h('p.tr-ex-nosets', 'Noch keine Sätze.');

    return h('div.card.tr-ex' + (live && allDone ? '.all-done' : '') + (live && allDone && justDone ? '.just-completed' : ''), { dataset: { ex: ex.id } },
      head,
      infoLines.length ? h('div.tr-ex-info', infoLines) : null,
      table,
      h('button.tr-add-set', { type: 'button', onclick: () => addSet(ex.id) }, icon('plus', { size: 17, stroke: 2.6 }), 'Satz'),
    );
  }

  function setRow(ex, s, i, lbl, last, info, justDone) {
    const auto = !s.done && s.pre && s.pre.weight === s.weight && s.pre.reps === s.reps;
    const typeCls = s.type !== 'normal' ? '.t-' + s.type : '';
    const prevSet = live && lbl.workIdx >= 0 && last ? last.sets[lbl.workIdx] : null;

    const kg = h('input.tr-in.tr-in-kg', {
      type: 'text', inputmode: 'decimal', enterkeyhint: 'next', autocomplete: 'off',
      value: inputValue(s.weight), placeholder: info.bw ? '0' : '–',
      'aria-label': `Satz ${lbl.label}: Gewicht in kg`,
    });
    const reps = h('input.tr-in.tr-in-reps', {
      type: 'text', inputmode: 'numeric', enterkeyhint: 'done', autocomplete: 'off',
      value: s.reps == null ? '' : String(s.reps), placeholder: '–',
      'aria-label': `Satz ${lbl.label}: ${info.timed ? 'Sekunden' : 'Wiederholungen'}`,
    });

    const row = h('div.tr-set' + (s.done ? '.done' : '') + (auto ? '.auto' : '') + typeCls + (justDone ? '.just-done' : ''), { dataset: { set: s.id } });

    const wire = (input, field) => {
      input.addEventListener('focus', () => {
        // iOS: Auswahl erst nach dem Fokus-Zyklus setzen
        setTimeout(() => { try { input.setSelectionRange(0, input.value.length); } catch { try { input.select(); } catch { /* egal */ } } }, 0);
      });
      input.addEventListener('input', () => {
        const raw = input.value.trim();
        let v = raw === '' ? null : parseNum(raw);
        if (v != null && (Number.isNaN(v) || v < 0)) return; // ungültig: nicht übernehmen
        if (v != null && field === 'reps') v = Math.min(Math.round(v), 999);
        if (v != null && field === 'weight') v = Math.min(v, 2000);
        s[field] = v;
        commit();
        const isAuto = !s.done && s.pre && s.pre.weight === s.weight && s.pre.reps === s.reps;
        row.classList.toggle('auto', !!isAuto);
        row.classList.remove('missing');
      });
      input.addEventListener('blur', () => {
        input.value = field === 'weight' ? inputValue(s.weight) : (s.reps == null ? '' : String(s.reps));
      });
      input.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        if (field === 'weight') reps.focus(); else input.blur();
      });
    };
    wire(kg, 'weight');
    wire(reps, 'reps');

    const num = h('button.tr-set-num', { type: 'button', onclick: () => setMenu(ex.id, s.id, lbl), 'aria-label': `Satz ${lbl.label}: Satzart ändern oder löschen` }, lbl.label);
    const prev = live ? h('button.tr-set-prev', {
      type: 'button',
      disabled: !prevSet,
      'aria-label': prevSet ? `Werte vom letzten Mal übernehmen: ${fmtSet(prevSet, info)}` : 'Kein Vorwert',
      onclick: () => {
        if (!prevSet) return;
        s.weight = Number(prevSet.weight) || 0;
        s.reps = Number(prevSet.reps) || null;
        commit();
        kg.value = inputValue(s.weight);
        reps.value = s.reps == null ? '' : String(s.reps);
        row.classList.toggle('auto', !!(!s.done && s.pre && s.pre.weight === s.weight && s.pre.reps === s.reps));
      },
    }, prevSet ? fmtSet(prevSet, info) : '–') : null;
    const check = h('button.tr-check', {
      type: 'button',
      'aria-label': s.done ? `Satz ${lbl.label} nicht mehr abhaken` : `Satz ${lbl.label} abhaken`,
      'aria-pressed': s.done ? 'true' : 'false',
      onclick: () => toggleDone(ex.id, s.id, { kg, reps, row }),
    }, icon('check', { size: 22, stroke: 3 }));

    mount(row, num, prev, kg, reps, check);
    return row;
  }

  let lastTick = { setId: null, at: 0 };
  function toggleDone(exId, setId, refs) {
    unlockAudio();
    // Doppeltipp: Die Karte wird nach dem Abhaken neu gezeichnet – der zweite Tipp würde den Satz sofort wieder
    // „entabhaken“. Innerhalb von 600 ms nach dem Abhaken ignorieren.
    if (lastTick.setId === setId && Date.now() - lastTick.at < 600) return;
    const { ex } = findEx(exId);
    if (!ex) return;
    const i = ex.sets.findIndex((x) => x.id === setId);
    const s = ex.sets[i];
    if (!s) return;
    const info = getExercise(ex.exerciseId);
    if (!s.done) {
      if (s.reps == null || !(s.reps > 0)) {
        refs.row.classList.remove('missing'); void refs.row.offsetWidth; refs.row.classList.add('missing');
        refs.reps.focus();
        toast(info.timed ? 'Trag noch die Sekunden ein.' : 'Trag noch die Wiederholungen ein.');
        return;
      }
      if (s.weight == null && !info.bw) {
        refs.row.classList.remove('missing'); void refs.row.offsetWidth; refs.row.classList.add('missing');
        refs.kg.focus();
        toast('Trag noch das Gewicht ein (0 für ohne Gewicht).');
        return;
      }
      if (s.weight == null) s.weight = 0;
      s.done = true;
      lastTick = { setId: s.id, at: Date.now() };
      propagate(ex, i);
      commit();
      renderCard(ex.id, { justDone: s.id });
      if (live && store.settings().autoRest) {
        restTimer.start(restOf(ex), { label: info.name });
      }
    } else {
      s.done = false;
      commit();
      renderCard(ex.id);
    }
  }

  /** Nach dem Abhaken: Werte in den nächsten leeren Satz übernehmen, geänderte Gewichte weiterreichen. */
  function propagate(ex, idx) {
    const src = ex.sets[idx];
    const srcWarm = src.type === 'warmup';
    const weightChanged = src.pre && src.pre.weight !== src.weight;
    const oldWeight = src.pre ? src.pre.weight : undefined;
    let filledNext = false;
    for (let j = idx + 1; j < ex.sets.length; j++) {
      const t = ex.sets[j];
      if (t.done || (t.type === 'warmup') !== srcWarm) continue;
      const untouched = t.pre && t.pre.weight === t.weight && t.pre.reps === t.reps;
      if (!filledNext && (t.weight == null || t.reps == null)) {
        if (t.weight == null) t.weight = src.weight;
        if (t.reps == null) t.reps = src.reps;
        t.pre = { weight: t.weight, reps: t.reps };
        filledNext = true;
        continue;
      }
      if (weightChanged && untouched && t.weight === oldWeight) {
        t.weight = src.weight;
        t.pre = { weight: t.weight, reps: t.reps };
      }
      filledNext = true;
    }
  }

  function addSet(exId) {
    const { ex } = findEx(exId);
    if (!ex) return;
    const lastSet = [...ex.sets].reverse().find((s) => s.type !== 'warmup') || ex.sets[ex.sets.length - 1];
    const s = newSet({ weight: lastSet ? lastSet.weight : null, reps: lastSet ? lastSet.reps : (ex.repsMax || null), done: !live });
    if (!live) delete s.pre;
    ex.sets.push(s);
    commit();
    renderCard(ex.id);
  }

  async function setMenu(exId, setId, lbl) {
    const { ex } = findEx(exId);
    if (!ex) return;
    const s = ex.sets.find((x) => x.id === setId);
    if (!s) return;
    const options = Object.entries(SET_TYPES).map(([value, t]) => ({
      value, icon: t.icon, label: t.label, selected: s.type === value,
    }));
    options.push({ value: '__delete', label: 'Satz löschen', icon: 'trash', danger: true });
    const v = await actionSheet({ title: lbl.label === 'A' ? 'Aufwärmsatz' : `Satz ${lbl.label}`, options });
    if (!v) return;
    const cur = findEx(exId).ex;
    if (!cur) return;
    const i = cur.sets.findIndex((x) => x.id === setId);
    if (i < 0) return;
    if (v === '__delete') {
      const [removed] = cur.sets.splice(i, 1);
      commit();
      renderCard(cur.id);
      toast('Satz gelöscht', {
        action: {
          label: 'Rückgängig',
          onclick: () => {
            const again = findEx(exId).ex;
            if (!again) return;
            again.sets.splice(Math.min(i, again.sets.length), 0, removed);
            commit();
            renderCard(again.id);
          },
        },
      });
      return;
    }
    cur.sets[i].type = v;
    commit();
    renderCard(cur.id);
  }

  async function editNote(exId) {
    const { ex } = findEx(exId);
    if (!ex) return;
    const v = await promptDialog({ title: 'Notiz zur Übung', value: ex.note || '', placeholder: 'z. B. Sitz auf Stufe 4, enger Griff', confirmLabel: 'Speichern' });
    if (v == null) return;
    const cur = findEx(exId).ex;
    if (!cur) return;
    cur.note = v;
    commit();
    renderCard(cur.id);
  }

  function editRest(exId) {
    const { ex } = findEx(exId);
    if (!ex) return;
    let value = restOf(ex);
    const label = h('div.tr-rest-edit-label', fmtClock(value) + ' Min.');
    const chipsEl = h('div.chips.tr-rest-chips');
    const st = stepper({
      value, step: 15, min: 15, max: 600, digits: 0, unit: 'Sek.', label: 'Pausenzeit in Sekunden',
      onchange: (v) => { value = v || 15; refresh(); },
    });
    function refresh() {
      label.textContent = fmtClock(value) + ' Min.';
      mount(chipsEl, REST_PRESETS.map((p) => h('button.chip' + (p === value ? '.active' : ''), {
        type: 'button', onclick: () => { value = p; st.setValue(p); refresh(); },
      }, fmtClock(p))));
    }
    refresh();
    const s = sheet({
      title: 'Pausenzeit',
      content: h('div.tr-rest-edit',
        h('p.dialog-text', `Pause nach jedem Satz bei „${exName(ex.exerciseId)}“.`),
        label, st, chipsEl),
      actions: [
        h('button.btn.btn-secondary', { type: 'button', onclick: () => s.close() }, 'Abbrechen'),
        h('button.btn.btn-primary', {
          type: 'button',
          onclick: () => {
            const cur = findEx(exId).ex;
            if (cur) { cur.restSec = clamp(Math.round(st.getValue() || value), 15, 600); commit(); renderCard(cur.id); }
            s.close();
            toast('Pausenzeit gespeichert', { type: 'success' });
          },
        }, 'Speichern'),
      ],
    });
  }

  async function replaceExercise(exId) {
    const ids = await pickExercises({ multiple: false, title: 'Übung ersetzen' });
    if (!ids.length) return;
    const { ex } = findEx(exId);
    if (!ex) return;
    const newId = ids[0];
    ex.exerciseId = newId;
    ex.tipDismissed = false;
    // Noch nicht bearbeitete Sätze mit den Werten der neuen Übung vorbelegen
    const last = live ? lastPerformance(newId) : null;
    let k = 0;
    for (const s of ex.sets) {
      if (s.type === 'warmup') continue;
      const untouched = !s.done && s.pre && s.pre.weight === s.weight && s.pre.reps === s.reps;
      if (untouched) {
        const ls = last ? (last.sets[k] || last.sets[last.sets.length - 1]) : null;
        s.weight = ls ? Number(ls.weight) : null;
        s.reps = ls ? Number(ls.reps) : (ex.repsMax || s.reps);
        s.pre = { weight: s.weight, reps: s.reps };
      }
      k++;
    }
    commit();
    renderCard(ex.id);
    toast(`Ersetzt durch „${exName(newId)}“`);
  }

  async function exerciseMenu(exId) {
    const { w, ex, idx } = findEx(exId);
    if (!ex) return;
    const opts = [
      { value: 'note', label: ex.note ? 'Notiz bearbeiten' : 'Notiz hinzufügen', icon: 'edit' },
      live ? { value: 'rest', label: `Pausenzeit ändern (${fmtClock(restOf(ex))})`, icon: 'timer' } : null,
      { value: 'replace', label: 'Übung ersetzen', icon: 'repeat' },
      idx > 0 ? { value: 'up', label: 'Nach oben', icon: 'chevronUp' } : null,
      idx < w.exercises.length - 1 ? { value: 'down', label: 'Nach unten', icon: 'chevronDown' } : null,
      live ? { value: 'history', label: 'Verlauf ansehen', icon: 'chart' } : null,
      { value: 'remove', label: 'Übung entfernen', icon: 'trash', danger: true },
    ].filter(Boolean);
    const v = await actionSheet({ title: exName(ex.exerciseId), options: opts });
    if (!v) return;
    const cur = findEx(exId);
    if (!cur.ex) return;
    if (v === 'note') return editNote(exId);
    if (v === 'rest') return editRest(exId);
    if (v === 'replace') return replaceExercise(exId);
    if (v === 'history') { navigate('#/stats/exercise/' + encodeURIComponent(cur.ex.exerciseId)); return; }
    if (v === 'up' || v === 'down') {
      const j = v === 'up' ? cur.idx - 1 : cur.idx + 1;
      if (j < 0 || j >= cur.w.exercises.length) return;
      const arr = cur.w.exercises;
      [arr[cur.idx], arr[j]] = [arr[j], arr[cur.idx]];
      commit();
      renderAll();
      const moved = el.querySelector(`[data-ex="${CSS.escape(exId)}"]`);
      if (moved) { moved.scrollIntoView({ block: 'center', behavior: 'smooth' }); moved.classList.add('tr-flash'); }
      return;
    }
    if (v === 'remove') {
      const doneSets = cur.ex.sets.filter((s) => s.done).length;
      if (doneSets) {
        const ok = await confirmDialog({
          title: 'Übung entfernen?',
          text: `${plural(doneSets, 'abgehakter Satz', 'abgehakte Sätze')} von „${exName(cur.ex.exerciseId)}“ ${doneSets === 1 ? 'geht' : 'gehen'} verloren.`,
          confirmLabel: 'Entfernen', danger: true,
        });
        if (!ok) return;
      }
      const again = findEx(exId);
      if (!again.ex) return;
      const [removed] = again.w.exercises.splice(again.idx, 1);
      const pos = again.idx;
      commit();
      renderAll();
      onAddExercise && onAddExercise('changed');
      toast('Übung entfernt', {
        action: {
          label: 'Rückgängig',
          onclick: () => {
            const ww = getW();
            ww.exercises.splice(Math.min(pos, ww.exercises.length), 0, removed);
            commit();
            renderAll();
            onAddExercise && onAddExercise('changed');
          },
        },
      });
    }
  }

  async function addExercises() {
    const ids = await pickExercises({ multiple: true, title: 'Übung hinzufügen' });
    if (!ids.length) return;
    const w = getW();
    const added = [];
    for (const id of ids) {
      let ex;
      if (live) {
        ex = buildExercise({ exerciseId: id, sets: null });
      } else {
        ex = { id: uid('we_'), exerciseId: id, note: '', restSec: null, sets: [newSet({ done: true, pre: false })] };
      }
      w.exercises.push(ex);
      added.push(ex.id);
    }
    commit();
    renderAll();
    onAddExercise && onAddExercise('added');
    const first = el.querySelector(`[data-ex="${CSS.escape(added[0])}"]`);
    if (first) setTimeout(() => first.scrollIntoView({ block: 'start', behavior: 'smooth' }), 60);
    toast(ids.length === 1 ? `„${exName(ids[0])}“ hinzugefügt` : `${ids.length} Übungen hinzugefügt`, { type: 'success' });
  }

  return { el, renderAll, renderCard, addExercises };
}

// ===========================================================================
// Laufendes Training
// ===========================================================================

function renderWorkout(root, ctx) {
  let aw = deepClone(store.getMeta('activeWorkout'));
  if (!aw) { navigate('#/training', { replace: true }); return; }
  ctx.setTabbarHidden(true);
  restTimer.resume();

  const cleanups = [];
  let selfWrite = false;
  let leaving = false;

  function commit() {
    selfWrite = true;
    try { store.setMeta('activeWorkout', deepClone(aw)); } finally { selfWrite = false; }
    updateBar();
  }

  // ----------------------------------------------------------- Kopfzeile
  const nameEl = h('span.tr-bar-name');
  const timeEl = h('span.tr-bar-time');
  const progressEl = h('span');
  const bar = h('div.tr-bar',
    h('div.tr-bar-row',
      h('button.tr-bar-icon', { type: 'button', 'aria-label': 'Training minimieren', onclick: () => navigate('#/training') }, icon('chevronDown', { size: 22, stroke: 2.4 })),
      h('button.tr-bar-title', { type: 'button', 'aria-label': 'Training umbenennen', onclick: rename }, nameEl, timeEl),
      h('button.tr-bar-icon', { type: 'button', 'aria-label': 'Weitere Aktionen', onclick: moreMenu }, icon('more', { size: 22 })),
      h('button.btn.btn-primary.tr-bar-finish', { type: 'button', onclick: finish }, 'Beenden'),
    ),
    h('div.tr-bar-progress', progressEl),
  );

  function updateBar() {
    nameEl.textContent = aw.name || 'Training';
    timeEl.textContent = formatDuration((Date.now() - aw.startedAt) / 1000);
    const { done, total } = countSets(aw);
    progressEl.style.width = total ? `${(done / total) * 100}%` : '0%';
  }

  // ----------------------------------------------------------- Liste
  const emptyEl = h('div.tr-wo-empty');
  const editor = createEditor({
    getW: () => aw,
    mode: 'live',
    commit,
    onAddExercise: () => updateEmpty(),
  });
  const addBtn = h('button.btn.btn-tinted.btn-block.btn-large.tr-add-ex', { type: 'button', onclick: () => editor.addExercises() },
    icon('plus', { size: 20, stroke: 2.6 }), 'Übung hinzufügen');

  function updateEmpty() {
    const empty = !aw.exercises.length;
    emptyEl.hidden = !empty;
    addBtn.hidden = empty;
    if (empty) {
      mount(emptyEl, h('div.card.tr-wo-empty-card',
        emptyState({
          icon: 'dumbbell',
          title: 'Los geht’s!',
          text: 'Füge deine erste Übung hinzu. Sätze, Gewichte und Pausen trackst du dann direkt hier.',
          action: h('button.btn.btn-primary.btn-large', { type: 'button', onclick: () => editor.addExercises() }, icon('plus', { size: 20, stroke: 2.6 }), 'Übung hinzufügen'),
        })));
    } else {
      mount(emptyEl);
    }
  }

  const notesEl = h('div.tr-wo-notes');
  function renderNotes() {
    mount(notesEl, aw.notes ? h('button.tr-ex-note.tr-wo-note', { type: 'button', onclick: editWorkoutNote }, icon('edit', { size: 14, stroke: 2.2 }), h('span', aw.notes)) : null);
  }

  // ----------------------------------------------------------- Pausen-Panel
  const restLabel = h('span.tr-rest-label');
  const restTime = h('span.tr-rest-time');
  const restFill = h('span');
  const restPanel = h('div.tr-rest', { 'aria-live': 'polite' },
    h('div.tr-rest-bar', restFill),
    restLabel,
    h('div.tr-rest-row',
      h('div.tr-rest-info', restTime),
      h('div.tr-rest-actions',
        h('button.tr-rest-btn', { type: 'button', 'aria-label': '15 Sekunden weniger', onclick: () => restTimer.add(-15) }, '−15 s'),
        h('button.tr-rest-btn', { type: 'button', 'aria-label': '15 Sekunden mehr', onclick: () => restTimer.add(15) }, '+15 s'),
        h('button.tr-rest-btn.tr-rest-skip', { type: 'button', onclick: () => restTimer.stop() }, 'Überspringen'),
      ),
    ),
  );
  let flashTimer = null;
  function updateRest(type, info) {
    const st = restTimer.state();
    if (type === 'done') {
      if (info && info.late) { showRest(false); return; }
      restPanel.classList.add('finished');
      restLabel.textContent = 'Pause vorbei';
      restTime.textContent = 'Weiter geht’s!';
      restFill.style.width = '100%';
      showRest(true);
      clearTimeout(flashTimer);
      flashTimer = setTimeout(() => { restPanel.classList.remove('finished'); showRest(false); }, 1800);
      return;
    }
    if (!st.running) {
      if (!restPanel.classList.contains('finished')) showRest(false);
      return;
    }
    clearTimeout(flashTimer);
    restPanel.classList.remove('finished');
    restLabel.textContent = st.label ? `Pause · ${st.label}` : 'Pause';
    restTime.textContent = fmtClock(st.remaining);
    restPanel.classList.toggle('ending', st.remaining <= 5);
    restFill.style.width = `${st.progress * 100}%`; // Restzeit: Balken läuft leer
    showRest(true);
  }
  function showRest(on) {
    restPanel.classList.toggle('show', on);
    root.classList.toggle('tr-has-rest', on);
  }

  // ----------------------------------------------------------- Aktionen
  async function rename() {
    const v = await promptDialog({ title: 'Training umbenennen', value: aw.name || '', placeholder: 'z. B. Oberkörper A', confirmLabel: 'Speichern' });
    if (v == null || !v.trim()) return;
    aw.name = v.trim().slice(0, 80);
    commit();
  }

  async function editWorkoutNote() {
    const v = await promptDialog({ title: 'Notiz zum Training', value: aw.notes || '', placeholder: 'z. B. Wenig geschlafen, Schulter ok', confirmLabel: 'Speichern' });
    if (v == null) return;
    aw.notes = v;
    commit();
    renderNotes();
  }

  async function moreMenu() {
    const rest = store.settings().defaultRest || 90;
    const v = await actionSheet({
      title: aw.name || 'Training',
      options: [
        { value: 'rename', label: 'Umbenennen', icon: 'edit' },
        { value: 'note', label: aw.notes ? 'Notiz bearbeiten' : 'Notiz zum Training', icon: 'chat' },
        { value: 'add', label: 'Übung hinzufügen', icon: 'plus' },
        { value: 'rest', label: `Pause starten (${fmtClock(rest)})`, icon: 'timer' },
        { value: 'timer', label: 'Timer & Stoppuhr', icon: 'clock' },
        { value: 'discard', label: 'Training verwerfen', icon: 'trash', danger: true },
      ],
    });
    if (v === 'rename') rename();
    else if (v === 'note') editWorkoutNote();
    else if (v === 'add') editor.addExercises();
    else if (v === 'rest') { unlockAudio(); restTimer.start(rest, { label: '' }); }
    else if (v === 'timer') navigate('#/training/timer?from=workout');
    else if (v === 'discard') discard();
  }

  async function discard() {
    const { done } = countSets(aw);
    const ok = await confirmDialog({
      title: 'Training verwerfen?',
      text: done ? `${plural(done, 'abgehakter Satz', 'abgehakte Sätze')} ${done === 1 ? 'geht' : 'gehen'} verloren. Das kann nicht rückgängig gemacht werden.` : 'Das Training wird nicht gespeichert.',
      confirmLabel: 'Verwerfen', cancelLabel: 'Weiter trainieren', danger: true,
    });
    if (!ok) return;
    leaving = true;
    store.setMeta('activeWorkout', null);
    restTimer.stop();
    navigate('#/training', { replace: true });
    toast('Training verworfen');
  }

  async function finish() {
    if (document.activeElement && isEditableTarget(document.activeElement)) document.activeElement.blur();
    const { done, total } = countSets(aw);
    if (!done) {
      const ok = await confirmDialog({
        title: 'Noch kein Satz abgehakt',
        text: total ? 'Tippe auf ✓, um einen Satz abzuhaken. Möchtest du das Training stattdessen verwerfen?' : 'Du hast noch keine Übung eingetragen. Möchtest du das Training verwerfen?',
        confirmLabel: 'Verwerfen', cancelLabel: 'Weiter trainieren', danger: true,
      });
      if (!ok) return;
      leaving = true;
      store.setMeta('activeWorkout', null);
      restTimer.stop();
      navigate('#/training', { replace: true });
      toast('Training verworfen');
      return;
    }
    const undone = total - done;
    const dur = fmtDur((Date.now() - aw.startedAt) / 1000);
    const ok = await confirmDialog({
      title: 'Training beenden?',
      text: undone
        ? `${plural(undone, 'Satz ist', 'Sätze sind')} nicht abgehakt und ${undone === 1 ? 'wird' : 'werden'} verworfen.`
        : `${plural(done, 'Satz', 'Sätze')} in ${dur} – stark! Dein Training wird gespeichert.`,
      confirmLabel: 'Beenden', cancelLabel: 'Weiter trainieren',
    });
    if (!ok) return;
    const current = store.getMeta('activeWorkout');
    if (!current) { navigate('#/training', { replace: true }); return; }
    leaving = true;
    const saved = saveFinished(deepClone(aw));
    store.setMeta('activeWorkout', null);
    restTimer.stop();
    const records = detectRecords(saved);
    navigate('#/training', { replace: true });
    showSummary(saved, records);
  }

  // ----------------------------------------------------------- Aufbau
  const page = h('div.tr-wo',
    bar,
    notesEl,
    editor.el,
    emptyEl,
    addBtn,
    h('p.caption.center.tr-wo-hint', 'Alles wird sofort gespeichert – auch wenn du die App schließt.'),
  );
  mount(root, page);
  document.body.appendChild(restPanel);
  editor.renderAll();
  updateEmpty();
  renderNotes();
  updateBar();
  updateRest();

  // Pausen-Panel ausblenden, solange die Tastatur offen ist
  const onFocusIn = (e) => { if (isEditableTarget(e.target)) document.body.classList.add('tr-typing'); };
  const onFocusOut = () => setTimeout(() => { if (!isEditableTarget(document.activeElement)) document.body.classList.remove('tr-typing'); }, 50);
  document.addEventListener('focusin', onFocusIn);
  document.addEventListener('focusout', onFocusOut);

  const iv = setInterval(() => { timeEl.textContent = formatDuration((Date.now() - aw.startedAt) / 1000); }, 1000);
  cleanups.push(() => clearInterval(iv));
  cleanups.push(restTimer.on((st, type, info) => updateRest(type, info)));
  cleanups.push(store.on('meta:activeWorkout', () => {
    if (selfWrite || leaving) return;
    const fresh = store.getMeta('activeWorkout');
    if (!fresh) { leaving = true; navigate('#/training', { replace: true }); return; }
    // Von außen geändert (z. B. neues Training gestartet) → neu aufbauen
    if (fresh.id !== aw.id || JSON.stringify(fresh) !== JSON.stringify(aw)) {
      aw = deepClone(fresh);
      editor.renderAll(); updateEmpty(); renderNotes(); updateBar();
    }
  }));
  cleanups.push(() => {
    document.removeEventListener('focusin', onFocusIn);
    document.removeEventListener('focusout', onFocusOut);
    document.body.classList.remove('tr-typing');
    clearTimeout(flashTimer);
    restPanel.remove();
  });
  return () => cleanups.forEach((f) => f());
}

/** Abgeschlossenes Training speichern (nur abgehakte Sätze, Übungen ohne Sätze entfallen). */
function saveFinished(w) {
  const out = {
    id: w.id,
    name: (w.name || 'Training').trim() || 'Training',
    startedAt: w.startedAt,
    endedAt: Math.max(Date.now(), w.startedAt + 60000),
    planId: w.planId || null,
    planDayId: w.planDayId || null,
    notes: w.notes || '',
    exercises: (w.exercises || []).map((ex) => ({
      id: ex.id,
      exerciseId: ex.exerciseId,
      note: ex.note || '',
      restSec: ex.restSec || null,
      repsMin: ex.repsMin || null,
      repsMax: ex.repsMax || null,
      sets: (ex.sets || []).filter((s) => s.done).map((s) => ({
        id: s.id, weight: isNum(s.weight) ? s.weight : 0, reps: isNum(s.reps) ? s.reps : 0, done: true, type: s.type || 'normal',
      })),
    })).filter((ex) => ex.sets.length),
  };
  return store.put('workouts', out);
}

// ---------------------------------------------------------------- Zusammenfassung

function recordText(r) {
  const prev = r.previous ? `vorher ${fmtKg(r.kind === 'volume' ? Math.round(r.previous) : Math.round(r.previous * 10) / 10)} kg` : '';
  if (r.kind === 'weight') return { title: `Schwerster Satz: ${fmtKg(r.value)} kg`, sub: prev };
  if (r.kind === 'e1rm') return { title: `Bestes 1RM (geschätzt): ${fmtKg(Math.round(r.value * 10) / 10)} kg`, sub: prev };
  return { title: `Meistes Volumen: ${fmtNum(Math.round(r.value), 0)} kg`, sub: prev ? `vorher ${fmtNum(Math.round(r.previous), 0)} kg` : '' };
}

function confetti() {
  const colors = ['var(--accent)', '#ffb21a', '#30d158', '#0a84ff', '#bf5af2', '#ff375f'];
  const wrap = h('div.tr-confetti', { 'aria-hidden': 'true' });
  for (let i = 0; i < 26; i++) {
    const left = Math.round(Math.random() * 100);
    const delay = (Math.random() * 0.5).toFixed(2);
    const dur = (1.4 + Math.random() * 1.1).toFixed(2);
    const rot = Math.round(Math.random() * 360);
    const drift = Math.round((Math.random() - 0.5) * 80);
    wrap.appendChild(h('i', { style: `left:${left}%;background:${colors[i % colors.length]};animation-delay:${delay}s;animation-duration:${dur}s;--r:${rot}deg;--dx:${drift}px` }));
  }
  return wrap;
}

function showSummary(w, records) {
  const dur = durParts(workoutDuration(w));
  const vol = volParts(workoutVolume(w));
  const sets = workoutSetCount(w);
  const name = (store.profile().name || '').trim();
  const recList = records.slice(0, 8);
  const s = sheet({
    title: '',
    content: h('div.tr-sum',
      confetti(),
      h('div.tr-sum-badge', icon(recList.length ? 'trophy' : 'flame', { size: 38, stroke: 2 })),
      h('h2.tr-sum-title', name ? `Stark gemacht, ${name}!` : 'Stark gemacht!'),
      h('p.tr-sum-sub', `„${w.name}“ ist gespeichert.`),
      h('div.grid-3.tr-sum-stats',
        h('div.stat-tile', h('span.stat-label', 'Dauer'), h('span.stat-value', dur.value, h('span.stat-unit', dur.unit))),
        h('div.stat-tile', h('span.stat-label', 'Volumen'), h('span.stat-value', vol.value, h('span.stat-unit', vol.unit))),
        h('div.stat-tile', h('span.stat-label', 'Sätze'), h('span.stat-value', String(sets)))),
      recList.length
        ? h('div.tr-sum-records',
          h('h3.tr-sum-h', icon('trophy', { size: 18, stroke: 2.2 }), recList.length === 1 ? 'Neuer Rekord' : `${recList.length} neue Rekorde`),
          h('div.list-group', recList.map((r) => {
            const t = recordText(r);
            return h('div.list-row.tr-rec-row',
              h('span.tr-rec-icon', icon('trophy', { size: 18, stroke: 2.2 })),
              h('span.list-row-main',
                h('span.list-row-title', exName(r.exerciseId)),
                h('span.list-row-subtitle', t.title + (t.sub ? ` · ${t.sub}` : ''))));
          })))
        : h('p.tr-sum-norec', 'Bleib dran – neue Bestleistungen erscheinen hier, sobald du dich steigerst.'),
    ),
    actions: [
      h('button.btn.btn-secondary', { type: 'button', onclick: () => { s.close(); navigate('#/training/history/' + encodeURIComponent(w.id)); } }, 'Details'),
      h('button.btn.btn-primary', { type: 'button', onclick: () => s.close() }, 'Fertig'),
    ],
  });
  s.panel.classList.add('tr-sum-sheet');
}

// ===========================================================================
// Verlauf
// ===========================================================================

function renderHistoryList(root) {
  function draw() {
    const all = workoutsSorted();
    const groups = new Map();
    for (const w of all) {
      const d = new Date(w.startedAt);
      const key = `${d.getFullYear()}-${String(d.getMonth()).padStart(2, '0')}`;
      if (!groups.has(key)) groups.set(key, { label: fmtMonth.format(d), items: [] });
      groups.get(key).items.push(w);
    }
    const totalVol = all.reduce((a, w) => a + workoutVolume(w), 0);
    mount(root,
      header({ title: 'Verlauf', subtitle: all.length ? `${plural(all.length, 'Training', 'Trainings')} · ${fmtVolume(totalVol)} bewegt` : null, back: '#/training', backLabel: 'Training' }),
      all.length
        ? [...groups.values()].map((g) => h('section.section.tr-month',
          h('h2.section-title', h('span', g.label), h('span.tr-month-count', plural(g.items.length, 'Training', 'Trainings'))),
          h('div.list-group.tr-hist-group', g.items.map(historyRow))))
        : h('div.card.tr-empty-card.mt-16', emptyState({
          icon: 'history', title: 'Noch keine Trainings',
          text: 'Starte dein erstes Training – danach siehst du hier alle Einheiten mit Sätzen, Volumen und Rekorden.',
          action: h('button.btn.btn-primary', { type: 'button', onclick: () => navigate('#/training') }, 'Zum Training'),
        })),
    );
  }
  draw();
  const off = store.on('workouts', draw);
  return () => off();
}

/** Rekorde eines Trainings im Vergleich zu allen FRÜHEREN Trainings (für die Detailansicht). */
function recordsBefore(w) {
  const out = new Map();
  for (const ex of w.exercises || []) {
    const sets = (ex.sets || []).filter((s) => s.done && s.type !== 'warmup' && Number(s.reps) > 0);
    if (!sets.length) continue;
    const prev = exerciseHistory(ex.exerciseId, { excludeWorkoutId: w.id }).filter((x) => x.startedAt < w.startedAt);
    if (!prev.length) continue;
    const pMaxW = Math.max(...prev.map((p) => p.maxWeight));
    const pBestE = Math.max(...prev.map((p) => p.bestE1rm));
    const pVol = Math.max(...prev.map((p) => p.volume));
    let maxW = 0, bestE = 0, vol = 0;
    for (const s of sets) {
      maxW = Math.max(maxW, Number(s.weight) || 0);
      bestE = Math.max(bestE, e1rm(Number(s.weight) || 0, Number(s.reps) || 0));
      vol += setVolume(s);
    }
    const kinds = [];
    if (maxW > pMaxW && maxW > 0) kinds.push('Gewicht');
    else if (bestE > pBestE + 0.01 && bestE > 0) kinds.push('1RM');
    if (vol > pVol && vol > 0) kinds.push('Volumen');
    if (kinds.length) out.set(ex.id, kinds);
  }
  return out;
}

function renderHistoryDetail(root, ctx, id) {
  function draw() {
    const w = store.get('workouts', id);
    if (!w) {
      mount(root,
        header({ title: 'Training', back: '#/training/history', backLabel: 'Verlauf', large: false }),
        h('div.card.tr-empty-card', emptyState({ icon: 'history', title: 'Training nicht gefunden', text: 'Es wurde vielleicht gelöscht.', action: h('button.btn.btn-primary', { type: 'button', onclick: () => navigate('#/training/history') }, 'Zum Verlauf') })));
      return;
    }
    const dur = durParts(workoutDuration(w));
    const vol = volParts(workoutVolume(w));
    const sets = workoutSetCount(w);
    const recs = recordsBefore(w);
    const plan = w.planId ? store.get('plans', w.planId) : null;
    const d = new Date(w.startedAt);
    const sub = `${formatWeekday(d)}, ${formatDateShort(d)} · ${formatTime(d)}–${formatTime(w.endedAt || w.startedAt)}`;

    const exCards = (w.exercises || []).map((ex) => {
      const info = getExercise(ex.exerciseId);
      let n = 0;
      let bestIdx = -1, best = 0;
      ex.sets.forEach((s, i) => {
        if (!s.done || s.type === 'warmup') return;
        const v = e1rm(Number(s.weight) || 0, Number(s.reps) || 0);
        if (v > best) { best = v; bestIdx = i; }
      });
      const rows = ex.sets.map((s, i) => {
        const label = s.type === 'warmup' ? 'A' : (n++, s.type === 'drop' ? 'D' : s.type === 'failure' ? 'V' : String(n));
        const oneRm = s.type !== 'warmup' && Number(s.weight) > 0 && Number(s.reps) > 0 && !info.timed ? e1rm(Number(s.weight), Number(s.reps)) : 0;
        return h('div.tr-dset' + (s.type !== 'normal' ? '.t-' + s.type : '') + (s.done ? '' : '.undone'),
          h('span.tr-dset-num', label),
          h('span.tr-dset-val', fmtSet(s, info)),
          i === bestIdx && ex.sets.length > 1 ? h('span.badge.accent', 'Bester Satz') : null,
          h('span.tr-dset-1rm', oneRm ? `1RM ≈ ${fmtNum(oneRm, 1)}` : ''));
      });
      const rec = recs.get(ex.id);
      return h('div.card.tr-dex',
        h('button.tr-dex-head', { type: 'button', onclick: () => navigate('#/stats/exercise/' + encodeURIComponent(ex.exerciseId)) },
          exDot(ex.exerciseId),
          h('span.tr-ex-titles',
            h('span.tr-ex-name', info.name),
            h('span.tr-dex-sub',
              h('span', `${plural(ex.sets.filter((s) => s.type !== 'warmup').length, 'Satz', 'Sätze')} · ${fmtVolume((ex.sets || []).reduce((a, s) => a + setVolume(s), 0))}`),
              rec ? h('span.tr-rec-badge', icon('trophy', { size: 12, stroke: 2.4 }), 'Rekord: ' + rec.join(' & ')) : null)),
          icon('chevronRight', { size: 18, cls: 'list-row-chevron' })),
        ex.note ? h('p.tr-dex-note', ex.note) : null,
        h('div.tr-dsets', rows));
    });

    mount(root,
      header({
        title: w.name || 'Training',
        subtitle: sub,
        back: '#/training/history', backLabel: 'Verlauf',
        actions: [iconButton('edit', { label: 'Bearbeiten', onclick: () => navigate(`#/training/history/${encodeURIComponent(w.id)}/edit`) })],
      }),
      plan ? h('div.tr-detail-plan', h('span.badge.accent', icon('list', { size: 12, stroke: 2.6 }), plan.name)) : null,
      h('div.grid-3.tr-detail-stats',
        h('div.stat-tile', h('span.stat-label', icon('clock', { size: 14, stroke: 2.4 }), 'Dauer'), h('span.stat-value', dur.value, h('span.stat-unit', dur.unit))),
        h('div.stat-tile', h('span.stat-label', icon('dumbbell', { size: 14, stroke: 2.4 }), 'Volumen'), h('span.stat-value', vol.value, h('span.stat-unit', vol.unit))),
        h('div.stat-tile', h('span.stat-label', icon('check', { size: 14, stroke: 2.6 }), 'Sätze'), h('span.stat-value', String(sets)))),
      recs.size ? h('div.tr-detail-recs', icon('trophy', { size: 18, stroke: 2.2 }), h('span', recs.size === 1 ? '1 Übung mit neuem Rekord' : `${recs.size} Übungen mit neuem Rekord`)) : null,
      w.notes ? h('div.card.tr-detail-notes', icon('chat', { size: 16 }), h('span', w.notes)) : null,
      h('div.btn-row.tr-detail-actions',
        h('button.btn.btn-primary', { type: 'button', onclick: () => repeat(w) }, icon('repeat', { size: 20 }), 'Wiederholen'),
        h('button.btn.btn-secondary', { type: 'button', onclick: () => navigate(`#/training/history/${encodeURIComponent(w.id)}/edit`) }, icon('edit', { size: 19 }), 'Bearbeiten')),
      section('Übungen', exCards.length ? exCards : h('p.muted', 'Keine Übungen gespeichert.')),
      h('button.btn.btn-danger-tinted.btn-block.tr-detail-delete', { type: 'button', onclick: () => del(w) }, icon('trash', { size: 19 }), 'Training löschen'),
    );
  }

  async function repeat(w) {
    const exercises = (w.exercises || []).map((ex) => {
      const work = ex.sets.filter((s) => s.type !== 'warmup');
      const reps = work.map((s) => Number(s.reps) || 0).filter((r) => r > 0);
      return {
        exerciseId: ex.exerciseId,
        sets: Math.max(1, work.length || ex.sets.length),
        repsMin: ex.repsMin || (reps.length ? Math.min(...reps) : null),
        repsMax: ex.repsMax || (reps.length ? Math.max(...reps) : null),
        restSec: ex.restSec || null,
        note: ex.note || '',
      };
    });
    await startWorkout({ name: w.name, planId: w.planId, dayId: w.planDayId, exercises });
  }

  async function del(w) {
    const ok = await confirmDialog({
      title: 'Training löschen?',
      text: `„${w.name}“ vom ${formatDate(w.startedAt)} wird endgültig gelöscht. Statistiken und Rekorde werden neu berechnet.`,
      confirmLabel: 'Löschen', danger: true,
    });
    if (!ok) return;
    store.remove('workouts', w.id);
    navigate('#/training/history', { replace: true });
    toast('Training gelöscht');
  }

  draw();
  const off = store.on('workouts', draw);
  return () => off();
}

// ---------------------------------------------------------------- Bearbeiten

function toLocalInput(ms) {
  const d = new Date(ms);
  return `${dateKey(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function renderHistoryEdit(root, ctx, id) {
  const orig = store.get('workouts', id);
  if (!orig) { navigate('#/training/history', { replace: true }); return; }
  ctx.setTabbarHidden(true);
  const draft = deepClone(orig);
  let dirty = false;
  const markDirty = () => { dirty = true; };

  const editor = createEditor({ getW: () => draft, mode: 'edit', commit: markDirty, onAddExercise: () => {} });

  const nameInput = h('input.input', { type: 'text', value: draft.name || '', placeholder: 'Name des Trainings', maxlength: 80, oninput: (e) => { draft.name = e.target.value; markDirty(); } });
  const dateInput = h('input.input.tr-dt', { type: 'date', value: dateKey(new Date(draft.startedAt)), max: dateKey(new Date()) });
  const timeInput = h('input.input.tr-dt', { type: 'time', value: toLocalInput(draft.startedAt).slice(11) });
  const applyStart = () => {
    if (!dateInput.value || !timeInput.value) return;
    const [y, mo, d] = dateInput.value.split('-').map(Number);
    const [hh, mi] = timeInput.value.split(':').map(Number);
    const t = new Date(y, mo - 1, d, hh, mi).getTime();
    if (Number.isNaN(t)) return;
    const len = draft.endedAt - draft.startedAt;
    draft.startedAt = t; draft.endedAt = t + len; markDirty();
  };
  dateInput.addEventListener('change', applyStart);
  timeInput.addEventListener('change', applyStart);
  const durStepper = stepper({
    value: Math.max(1, Math.round((draft.endedAt - draft.startedAt) / 60000)), step: 5, min: 1, max: 600, digits: 0, unit: 'Min.', label: 'Dauer in Minuten',
    onchange: (v) => { if (v) { draft.endedAt = draft.startedAt + v * 60000; markDirty(); } },
  });
  const notesInput = h('textarea.input', { rows: 2, placeholder: 'Notiz (optional)', oninput: (e) => { draft.notes = e.target.value; markDirty(); } });
  notesInput.value = draft.notes || '';

  async function leave() {
    if (dirty) {
      const ok = await confirmDialog({ title: 'Änderungen verwerfen?', text: 'Deine Änderungen an diesem Training gehen verloren.', confirmLabel: 'Verwerfen', cancelLabel: 'Weiter bearbeiten', danger: true });
      if (!ok) return;
    }
    navigate('#/training/history/' + encodeURIComponent(id), { replace: true });
  }

  async function save() {
    if (document.activeElement && isEditableTarget(document.activeElement)) document.activeElement.blur();
    const cleaned = {
      ...draft,
      name: (draft.name || '').trim() || 'Training',
      exercises: draft.exercises.map((ex) => ({
        ...ex,
        sets: ex.sets.filter((s) => s.done).map(({ pre, ...s }) => ({ ...s, weight: isNum(s.weight) ? s.weight : 0, reps: isNum(s.reps) ? s.reps : 0, done: true })),
      })).map(({ tipDismissed, ...ex }) => ex).filter((ex) => ex.sets.length),
    };
    if (!cleaned.exercises.length) {
      const ok = await confirmDialog({ title: 'Keine Sätze mehr', text: 'Dieses Training hat keine abgehakten Sätze mehr. Möchtest du es löschen?', confirmLabel: 'Training löschen', danger: true });
      if (!ok) return;
      store.remove('workouts', id);
      navigate('#/training/history', { replace: true });
      toast('Training gelöscht');
      return;
    }
    store.put('workouts', cleaned);
    dirty = false;
    navigate('#/training/history/' + encodeURIComponent(id), { replace: true });
    toast('Änderungen gespeichert', { type: 'success' });
  }

  mount(root,
    header({
      title: 'Bearbeiten', back: leave, backLabel: 'Abbrechen', large: false,
      actions: [h('button.btn.btn-primary.btn-small', { type: 'button', onclick: save }, 'Speichern')],
    }),
    h('div.card.tr-edit-meta',
      h('label.field', h('span.field-label', 'Name'), nameInput),
      h('div.grid-2.tr-edit-grid',
        h('label.field', h('span.field-label', 'Datum'), dateInput),
        h('label.field', h('span.field-label', 'Uhrzeit'), timeInput)),
      h('div.field', h('span.field-label', 'Dauer'), durStepper),
      h('label.field', h('span.field-label', 'Notiz'), notesInput),
    ),
    h('div.info-box', icon('info', { size: 18 }), h('span', 'Tippe auf die Satznummer, um die Satzart zu ändern oder einen Satz zu löschen. Nicht abgehakte Sätze werden beim Speichern entfernt.')),
    editor.el,
    h('button.btn.btn-tinted.btn-block.tr-add-ex', { type: 'button', onclick: () => editor.addExercises() }, icon('plus', { size: 20, stroke: 2.6 }), 'Übung hinzufügen'),
    h('button.btn.btn-primary.btn-block.btn-large.mt-16', { type: 'button', onclick: save }, 'Änderungen sichern'),
  );
  editor.renderAll();
}
