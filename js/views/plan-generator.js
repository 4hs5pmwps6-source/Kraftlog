// Offline-Plan-Assistent (#/plans/generator) + gemeinsame Plan-Bausteine (auch von plans.js genutzt).
//
// Der Assistent stellt fünf Fragen (Ziel, Tage/Woche, Erfahrung, Ausstattung, Zeit) und baut daraus
// regelbasiert einen Plan:
//   - Split nach Trainingstagen (2–3 Ganzkörper, 4 OK/UK, 5 OK/UK + PPL, 6 PPL ×2)
//   - Übungsauswahl nach Bewegungsmuster, passend zu Ausstattung und Erfahrung
//   - Wiederholungen/Pausen nach Ziel, Satzzahl nach Erfahrung
//   - Umfang wird an die verfügbare Zeit angepasst (geschätzte Dauer je Einheit)

import { h, icon, mount, header, navigate, toast, toggle, section } from '../ui.js';
import { store } from '../store.js';
import { getExercise, MUSCLES, MUSCLE_COLORS } from '../data/exercises.js';
import { savePlan, getActivePlan, formatSetsReps } from '../plan-utils.js';
import { formatDuration, fmtNum } from '../util.js';

// ===========================================================================
// Gemeinsame Helfer
// ===========================================================================

const LOCAL_ICONS = {
  home: '<path d="M3.5 11.5L12 4.5l8.5 7"/><path d="M5.5 10v10h13V10"/><path d="M10 20v-5.5h4V20"/>',
  body: '<circle cx="12" cy="4.6" r="2.1"/><path d="M5 9.5l7 1 7-1M12 10.5v4.5M8.8 21l3.2-6 3.2 6"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.4a4.3 4.3 0 0 1 7.5 2.4C19.5 15.4 12 20 12 20Z"/>',
  layers: '<path d="M12 3.5l8.5 4.5-8.5 4.5L3.5 8Z"/><path d="M3.5 12l8.5 4.5 8.5-4.5M3.5 16l8.5 4.5 8.5-4.5"/>',
  arrowUp: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  arrowDown: '<path d="M12 5v14M6 13l6 6 6-6"/>',
};

/** Icon aus ui.js oder lokale Ergänzung. */
export function xicon(name, { size = 22, stroke = 2, cls = '' } = {}) {
  if (!LOCAL_ICONS[name]) return icon(name, { size, stroke, cls });
  const span = document.createElement('span');
  span.className = 'icon' + (cls ? ' ' + cls : '');
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${LOCAL_ICONS[name]}</svg>`;
  return span;
}

/** "2:30 Pause" */
export function restText(sec) { return `${formatDuration(Number(sec) || 0)} Pause`; }

/** "4 × 6–8 · 2:30 Pause" */
export function exerciseMeta(pe) { return `${formatSetsReps(pe)} · ${restText(pe.restSec)}`; }

/** Geschätzte Dauer eines Trainingstags in Minuten (Aufwärmen + Sätze × (Arbeit + Pause)). */
export function estimateDayMinutes(day) {
  const list = (day && day.exercises) || [];
  if (!list.length) return 0;
  let sec = 5 * 60;
  for (const pe of list) {
    const ex = getExercise(pe.exerciseId);
    const work = ex.kind === 'compound' ? 50 : 40;
    sec += (Number(pe.sets) || 0) * (work + (Number(pe.restSec) || 0));
  }
  return sec / 60;
}

export function roundMinutes(min) { return Math.max(5, Math.round(min / 5) * 5); }

/** Durchschnittliche Dauer (gerundet) über alle Tage mit Übungen; 0 wenn leer. */
export function planDuration(plan) {
  const days = (plan.days || []).filter((d) => d.exercises && d.exercises.length);
  if (!days.length) return 0;
  return roundMinutes(days.reduce((a, d) => a + estimateDayMinutes(d), 0) / days.length);
}

export function planCounts(plan) {
  const days = plan.days || [];
  let exercises = 0, sets = 0;
  for (const d of days) for (const pe of d.exercises || []) { exercises++; sets += Number(pe.sets) || 0; }
  return { days: days.length, exercises, sets };
}

export function plural(n, one, many) { return `${n} ${n === 1 ? one : many}`; }

/** Quelle eines Plans → Darstellung. */
export function sourceInfo(plan) {
  if (plan.source === 'claude') return { label: 'Claude', icon: 'sparkles', bg: 'var(--ai-gradient)', badge: 'ai' };
  if (plan.source === 'assistent') return { label: 'Assistent', icon: 'bolt', bg: 'var(--accent-gradient)', badge: 'accent' };
  return { label: 'Eigener Plan', icon: 'edit', bg: 'linear-gradient(135deg, #4aa3ff 0%, #0a6cff 100%)', badge: '' };
}

const VOLUME_ORDER = ['brust', 'ruecken', 'schultern', 'quadrizeps', 'beinbeuger', 'gesaess', 'bizeps', 'trizeps', 'waden', 'bauch'];
const BIG_MUSCLES = new Set(['brust', 'ruecken', 'schultern', 'quadrizeps', 'beinbeuger', 'gesaess']);

/** Arbeitssätze pro Muskel und Woche (jeder Plantag 1×/Woche). Hilfsmuskeln zählen halb. */
export function weeklyMuscleSets(plan) {
  const vol = {};
  for (const d of plan.days || []) {
    for (const pe of d.exercises || []) {
      const ex = getExercise(pe.exerciseId);
      if (ex.missing) continue;
      const sets = Number(pe.sets) || 0;
      vol[ex.muscle] = (vol[ex.muscle] || 0) + sets;
      for (const m of ex.secondary || []) vol[m] = (vol[m] || 0) + sets / 2;
    }
  }
  return vol;
}

/** Balken „Sätze pro Woche je Muskel“ mit Zielbereich 10–20 für große Muskelgruppen. */
export function volumeBars(plan) {
  const vol = weeklyMuscleSets(plan);
  const rows = VOLUME_ORDER.filter((m) => (vol[m] || 0) >= 1);
  if (!rows.length) return null;
  const max = Math.max(24, ...rows.map((m) => vol[m]));
  const pct = (v) => `${Math.min(100, (v / max) * 100).toFixed(1)}%`;
  return h('div.card.pl-vol',
    rows.map((m) => {
      const v = vol[m];
      return h('div.pl-vol-row',
        h('span.pl-vol-label', MUSCLES[m]),
        h('span.pl-vol-track',
          BIG_MUSCLES.has(m) ? h('span.pl-vol-zone', { style: `left:${pct(10)};width:calc(${pct(20)} - ${pct(10)})` }) : null,
          h('span.pl-vol-fill', { style: `width:${pct(v)};background:${MUSCLE_COLORS[m]}` })),
        h('span.pl-vol-val', fmtNum(Math.round(v), 0)));
    }),
    h('p.pl-vol-caption',
      h('span.pl-vol-legend'),
      'Zielbereich 10–20 Sätze pro Woche für große Muskelgruppen. Hilfsmuskeln zählen halb.'),
  );
}

/** Eine Übungszeile (nur Anzeige). */
export function exerciseRow(pe) {
  const ex = getExercise(pe.exerciseId);
  return h('li.pl-ex',
    h('span.pl-exdot', { style: `--dot:${MUSCLE_COLORS[ex.muscle] || 'var(--accent)'}` }),
    h('div.pl-ex-main',
      h('span.pl-ex-name', ex.name),
      h('span.pl-ex-meta', exerciseMeta(pe)),
      pe.note ? h('span.pl-ex-note', pe.note) : null));
}

/** Karte eines Trainingstags (Detail & Vorschau). */
export function dayCard(day, index, { onStart, isNext = false } = {}) {
  const n = (day.exercises || []).length;
  const meta = n ? `${plural(n, 'Übung', 'Übungen')} · ca. ${roundMinutes(estimateDayMinutes(day))} Min.` : 'Noch keine Übungen';
  return h('article.card.pl-day' + (isNext ? '.is-next' : ''),
    h('div.pl-day-head',
      h('span.pl-daynum', String(index + 1)),
      h('div.pl-day-titles',
        isNext ? h('span.pl-day-eyebrow', 'Als Nächstes') : null,
        h('h3.pl-day-name', day.name || `Tag ${index + 1}`),
        h('p.pl-day-meta', meta),
        day.focus ? h('p.pl-day-focus', day.focus) : null),
      onStart && n ? h('button.btn.btn-small.pl-start' + (isNext ? '.btn-primary' : '.btn-tinted'), {
        type: 'button', 'aria-label': `${day.name} starten`,
        onclick: (e) => { e.stopPropagation(); onStart(day); },
      }, icon('play', { size: 13 }), 'Starten') : null),
    n ? h('ol.pl-exlist', day.exercises.map(exerciseRow)) : h('p.pl-day-empty', 'Tippe auf „Bearbeiten“, um Übungen hinzuzufügen.'),
  );
}

// ===========================================================================
// Regelwerk
// ===========================================================================

const GOAL_INFO = {
  aufbau: { label: 'Muskelaufbau', short: 'Muskelaufbau', desc: 'Mehr Muskeln und eine sichtbar bessere Form', icon: 'dumbbell', color: '#ff5f1f' },
  kraft: { label: 'Maximalkraft', short: 'Kraft', desc: 'Schwerer heben – wenige Wiederholungen, längere Pausen', icon: 'trophy', color: '#5e5ce6' },
  definition: { label: 'Fett verlieren', short: 'Definition', desc: 'Muskeln erhalten und straffer werden', icon: 'flame', color: '#ff375f' },
  erhalt: { label: 'Fitness & Gesundheit', short: 'Fitness', desc: 'Fit, kräftig und gesund bleiben', icon: 'heart', color: '#24b852' },
};
const XP_INFO = {
  anfaenger: { label: 'Einsteiger', desc: 'Weniger als 1 Jahr regelmäßiges Training', level: 1 },
  fortgeschritten: { label: 'Fortgeschritten', desc: '1–3 Jahre, die Grundübungen sitzen', level: 2 },
  profi: { label: 'Erfahren', desc: 'Mehr als 3 Jahre konsequentes Training', level: 3 },
};
const EQ_INFO = {
  studio: { label: 'Fitnessstudio', desc: 'Langhantel, Kurzhanteln, Kabelzug und Maschinen', icon: 'dumbbell', color: '#0a84ff' },
  zuhause: { label: 'Zuhause mit Kurzhanteln', desc: 'Kurzhanteln und eine Bank (oder der Boden)', icon: 'home', color: '#ff9f0a' },
  koerpergewicht: { label: 'Nur Körpergewicht', desc: 'Keine Geräte – überall machbar', icon: 'body', color: '#30b0c7' },
};
const DAYS_INFO = {
  2: { label: '2 Tage', desc: 'Ganzkörper A/B – ideal für den Einstieg' },
  3: { label: '3 Tage', desc: 'Ganzkörper A/B/C – der bewährte Klassiker' },
  4: { label: '4 Tage', desc: 'Ober-/Unterkörper – mehr Volumen pro Muskel' },
  5: { label: '5 Tage', desc: 'Ober-/Unterkörper plus Push/Pull/Beine' },
  6: { label: '6 Tage', desc: 'Push/Pull/Beine zweimal pro Woche' },
};
const TIME_INFO = {
  30: { label: '30 Minuten', desc: 'Kompakt – etwa 4 Übungen' },
  45: { label: '45 Minuten', desc: 'Kurz und effektiv – etwa 5 Übungen' },
  60: { label: '60 Minuten', desc: 'Der Standard – etwa 6 Übungen' },
  75: { label: '75 Minuten', desc: 'Ausführlich – etwa 7 Übungen' },
  90: { label: '90 Minuten', desc: 'Viel Zeit – bis zu 8 Übungen' },
};
const WEEK_PATTERN = { 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 4, 5], 6: [0, 1, 2, 3, 4, 5] };
const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

// Slot = Bewegungsmuster im Trainingstag. role bestimmt Wdh./Pause/Sätze, prio die Wichtigkeit
// (bei wenig Zeit fallen hohe prio-Werte zuerst weg), v = Variante im Übungspool.
const S = (p, role, prio, v = 0) => ({ p, role, prio, v });

const TEMPLATES = {
  gkA: { name: 'Ganzkörper A', slots: [
    S('squat', 'main', 1), S('hpush', 'main', 1), S('hpull', 'second', 2), S('rdl', 'second', 3), S('vpush', 'second', 4),
    S('lat_raise', 'small', 5), S('biceps', 'acc', 6), S('triceps', 'acc', 6), S('calves', 'small', 7), S('core', 'small', 7)] },
  gkB: { name: 'Ganzkörper B', slots: [
    S('deadlift', 'main', 1), S('hpush2', 'second', 1), S('vpull', 'second', 2), S('lunge', 'second', 3), S('rear_delt', 'small', 5),
    S('triceps', 'acc', 5, 1), S('biceps', 'acc', 6, 1), S('core', 'small', 6, 1), S('ham_iso', 'acc', 7)] },
  gkC: { name: 'Ganzkörper C', slots: [
    S('squat2', 'main', 1), S('hpush', 'second', 1, 1), S('hpull2', 'second', 2, 1), S('glute', 'second', 3), S('vpush', 'second', 4, 1),
    S('ham_iso', 'acc', 5), S('lat_raise', 'small', 5, 1), S('biceps', 'acc', 6, 2), S('triceps', 'acc', 6, 2), S('calves', 'small', 7, 1)] },

  okA: { name: 'Oberkörper A', slots: [
    S('hpush', 'main', 1), S('hpull', 'main', 1), S('vpush', 'second', 2), S('vpull2', 'second', 2),
    S('biceps', 'acc', 3), S('triceps', 'acc', 3), S('lat_raise', 'small', 4), S('rear_delt', 'small', 5), S('core', 'small', 6)] },
  ukA: { name: 'Unterkörper A', slots: [
    S('squat', 'main', 1), S('rdl', 'second', 1), S('legpress', 'second', 2), S('ham_iso', 'acc', 3),
    S('calves', 'small', 4), S('core', 'small', 4), S('quad_iso', 'acc', 5)] },
  okB: { name: 'Oberkörper B', slots: [
    S('hpush2', 'main', 1), S('vpull', 'main', 1), S('chest_iso', 'acc', 2), S('lat_raise', 'small', 3, 1),
    S('biceps', 'acc', 3, 1), S('triceps', 'acc', 3, 1), S('hpull2', 'second', 4), S('rear_delt', 'small', 5, 1), S('core', 'small', 6, 1)] },
  ukB: { name: 'Unterkörper B', slots: [
    S('deadlift', 'main', 1), S('lunge', 'second', 2), S('glute', 'second', 3), S('quad_iso', 'acc', 3),
    S('ham_iso', 'acc', 4, 1), S('calves', 'small', 4, 1), S('core', 'small', 5, 1)] },

  pushA: { name: 'Push A', slots: [
    S('hpush', 'main', 1), S('hpush2', 'second', 2), S('chest_iso', 'acc', 3), S('lat_raise', 'small', 3),
    S('triceps', 'acc', 3), S('triceps', 'acc', 4, 1), S('vpush', 'second', 6), S('core', 'small', 6)] },
  pullA: { name: 'Pull A', slots: [
    S('vpull', 'main', 1), S('hpull', 'main', 1), S('rear_delt', 'small', 3), S('biceps', 'acc', 3),
    S('biceps', 'acc', 4, 1), S('core', 'small', 5, 1), S('hpull2', 'second', 6)] },
  beineA: { name: 'Beine A', slots: [
    S('squat', 'main', 1), S('rdl', 'second', 1), S('legpress', 'second', 2), S('ham_iso', 'acc', 3),
    S('calves', 'small', 4), S('core', 'small', 4), S('quad_iso', 'acc', 5)] },
  pushB: { name: 'Push B', slots: [
    S('vpush', 'main', 1), S('hpush', 'second', 2, 1), S('lat_raise', 'small', 3, 1), S('chest_iso', 'acc', 3, 1),
    S('triceps', 'acc', 4, 1), S('hpush2', 'second', 5, 1), S('triceps', 'acc', 6, 2)] },
  pullB: { name: 'Pull B', slots: [
    S('hpull', 'main', 1, 1), S('vpull2', 'second', 1, 1), S('biceps', 'acc', 3, 2), S('core', 'small', 4, 2),
    S('rear_delt', 'small', 5, 1), S('biceps', 'acc', 6, 3), S('hpull2', 'second', 7, 1), S('pullover', 'acc', 7)] },
  beineB: { name: 'Beine B', slots: [
    S('deadlift', 'main', 1), S('squat2', 'second', 2), S('lunge', 'second', 3), S('quad_iso', 'acc', 4),
    S('ham_iso', 'acc', 4, 1), S('calves', 'small', 5, 1), S('core', 'small', 5, 1)] },
};

const SPLITS = {
  2: { name: 'Ganzkörper 2×', days: [['gkA'], ['gkB']] },
  3: { name: 'Ganzkörper 3×', days: [['gkA'], ['gkB'], ['gkC']] },
  4: { name: 'Ober-/Unterkörper', days: [['okA'], ['ukA'], ['okB'], ['ukB']] },
  5: { name: 'OK/UK + Push/Pull/Beine', days: [['okA', 'Oberkörper'], ['ukA', 'Unterkörper'], ['pushA', 'Push'], ['pullB', 'Pull'], ['beineB', 'Beine']] },
  6: { name: 'Push/Pull/Beine', days: [['pushA'], ['pullA'], ['beineA'], ['pushB'], ['pullB'], ['beineB']] },
};
// Nur Körpergewicht: Push/Pull/Beine wäre zu einseitig (kaum Zugübungen) → OK/UK + Ganzkörper.
const BW_SPLITS = {
  5: { name: 'OK/UK + Ganzkörper', days: [['okA', 'Oberkörper A'], ['ukA', 'Unterkörper A'], ['okB', 'Oberkörper B'], ['ukB', 'Unterkörper B'], ['gkA', 'Ganzkörper']] },
  6: { name: 'OK/UK + Ganzkörper', days: [['okA', 'Oberkörper A'], ['ukA', 'Unterkörper A'], ['okB', 'Oberkörper B'], ['ukB', 'Unterkörper B'], ['gkA', 'Ganzkörper A'], ['gkB', 'Ganzkörper B']] },
};
const BW_BLURB = 'Ober- und Unterkörper im Wechsel plus Ganzkörper – abwechslungsreich, ganz ohne Geräte.';
const SPLIT_BLURB = {
  2: 'Zwei Ganzkörper-Einheiten im Wechsel – jeder Muskel wird zweimal pro Woche trainiert.',
  3: 'Drei abwechslungsreiche Ganzkörper-Einheiten – jeder Muskel wird dreimal pro Woche trainiert.',
  4: 'Oberkörper und Unterkörper im Wechsel – jeder Muskel zweimal pro Woche mit ordentlich Volumen.',
  5: 'Ober-/Unterkörper plus Push, Pull und Beine – viel Volumen bei guter Erholung.',
  6: 'Push, Pull und Beine je zweimal pro Woche – hohes Volumen für Erfahrene.',
};

/** Übungspool je Bewegungsmuster (bevorzugte zuerst). */
function pool(p, c) {
  const beg = c.experience === 'anfaenger';
  const kraft = c.goal === 'kraft';
  if (c.equipment === 'studio') {
    switch (p) {
      case 'squat': return ['kniebeuge', 'kniebeuge_mp'];
      case 'squat2': return beg ? ['beinpresse', 'goblet_squat'] : kraft ? ['frontkniebeuge', 'beinpresse'] : ['hackenschmidt', 'beinpresse'];
      case 'legpress': return ['beinpresse', 'hackenschmidt'];
      case 'lunge': return beg ? ['ausfallschritte', 'beinpresse'] : ['bulgarian_split', 'ausfallschritte'];
      case 'deadlift': return beg ? ['rumaenisches_kh'] : ['kreuzheben'];
      case 'rdl': return ['rumaenisches_kh', 'rumaenisches_kh_kurz'];
      case 'hpush': return beg ? ['bankdruecken', 'brustpresse'] : ['bankdruecken', 'bankdruecken_kh'];
      case 'hpush2': return kraft && !beg ? ['schraegbank_lh', 'schraegbank_kh'] : ['schraegbank_kh', 'brustpresse'];
      case 'vpush': return beg ? ['schulterpresse', 'schulterdruecken_kh'] : kraft ? ['schulterdruecken_lh', 'schulterdruecken_kh'] : ['schulterdruecken_kh', 'schulterpresse'];
      case 'hpull': return beg ? ['kabelrudern', 'rudermaschine'] : ['rudern_lh', 'tbar_rudern'];
      case 'hpull2': return ['kabelrudern', 'rudermaschine', 'rudern_kh'];
      case 'vpull': return beg ? ['latzug', 'latzug_eng'] : ['klimmzuege', 'latzug'];
      case 'vpull2': return ['latzug_eng', 'latzug'];
      case 'pullover': return ['pullover_kabel'];
      case 'chest_iso': return ['butterfly', 'cable_crossover', 'fliegende_kh'];
      case 'lat_raise': return ['seitheben', 'seitheben_kabel'];
      case 'rear_delt': return ['face_pulls', 'reverse_butterfly'];
      case 'biceps': return ['curls_kh', 'hammercurls', 'kabelcurls', 'curls_sz'];
      case 'triceps': return ['trizepsdruecken_kabel', 'trizeps_ueberkopf_kabel', 'french_press'];
      case 'quad_iso': return ['beinstrecker'];
      case 'ham_iso': return ['beinbeuger_liegend', 'beinbeuger_sitzend'];
      case 'glute': return ['hip_thrust', 'kabel_kickback'];
      case 'calves': return ['wadenheben_stehend', 'wadenheben_sitzend'];
      case 'core': return beg ? ['plank', 'kabelcrunch', 'crunches'] : ['kabelcrunch', 'beinheben_haengend', 'plank'];
      default: return [];
    }
  }
  if (c.equipment === 'zuhause') {
    switch (p) {
      case 'squat': return ['goblet_squat'];
      case 'squat2': return ['bulgarian_split', 'goblet_squat'];
      case 'legpress': return ['ausfallschritte', 'step_ups'];
      case 'lunge': return ['bulgarian_split', 'ausfallschritte', 'step_ups'];
      case 'deadlift': case 'rdl': return ['rumaenisches_kh_kurz'];
      case 'hpush': return ['bankdruecken_kh', 'liegestuetze'];
      case 'hpush2': return ['schraegbank_kh', 'liegestuetze'];
      case 'vpush': return ['schulterdruecken_kh', 'arnold_press'];
      case 'hpull': return ['rudern_kh'];
      case 'vpull': return c.bar ? ['klimmzuege', 'chinups'] : [];
      case 'vpull2': return c.bar ? ['chinups', 'klimmzuege'] : [];
      case 'chest_iso': return ['fliegende_kh'];
      case 'lat_raise': return ['seitheben'];
      case 'rear_delt': return ['reverse_flys'];
      case 'biceps': return ['curls_kh', 'hammercurls', 'konzentrationscurls', 'schraegbankcurls'];
      case 'triceps': return ['trizeps_kh_ueberkopf', 'kickbacks', 'bankdips'];
      case 'glute': return ['glute_bridge', 'glute_bridge_einbeinig'];
      case 'ham_iso': return ['nordic_curls'];
      case 'calves': return ['wadenheben_kh', 'wadenheben_einbeinig'];
      case 'core': return c.bar ? ['beinheben_haengend', 'plank', 'crunches'] : ['plank', 'crunches', 'russian_twist'];
      default: return [];
    }
  }
  // Nur Körpergewicht
  switch (p) {
    case 'squat': return ['kniebeuge_kg'];
    case 'squat2': case 'legpress': case 'lunge': return ['bulgarian_split_kg'];
    case 'deadlift': return ['rumaenisches_einbeinig', 'rueckenstrecker'];
    case 'rdl': return ['rumaenisches_einbeinig', 'glute_bridge'];
    case 'glute': return ['glute_bridge', 'glute_bridge_einbeinig'];
    case 'ham_iso': return ['nordic_curls'];
    case 'hpush': return ['liegestuetze'];
    case 'hpush2': return ['dips', 'liegestuetze'];
    case 'vpush': return ['pike_liegestuetze'];
    case 'hpull': return ['inverted_row'];
    case 'vpull': return c.bar ? ['klimmzuege', 'chinups'] : [];
    case 'vpull2': return c.bar ? ['chinups', 'klimmzuege'] : [];
    case 'biceps': return c.bar ? ['chinups'] : [];
    case 'triceps': return ['bankdips'];
    case 'chest_iso': return ['liegestuetze'];
    case 'rear_delt': return ['ytw_heben'];
    case 'calves': return ['wadenheben_einbeinig'];
    case 'core': return c.bar ? ['beinheben_haengend', 'plank', 'crunches', 'seitstuetz'] : ['plank', 'crunches', 'seitstuetz', 'russian_twist'];
    default: return [];
  }
}

/** Ersatzmuster, wenn der Pool für die Ausstattung leer/aufgebraucht ist. */
const FALLBACK = {
  legpress: 'lunge', lunge: 'squat2', quad_iso: 'lunge', ham_iso: 'glute', deadlift: 'rdl', rdl: 'glute',
  hpull2: 'vpull', vpull: 'hpull', vpull2: 'vpull', pullover: 'vpull2', vpush: 'hpush2', chest_iso: 'hpush2',
};

function resolve(p, v, c, used, seen = new Set()) {
  if (seen.has(p)) return null;
  seen.add(p);
  const list = pool(p, c);
  for (let k = 0; k < list.length; k++) {
    const id = list[(v + k) % list.length];
    if (!used.has(id)) return id;
  }
  let fb = FALLBACK[p];
  // Nur Körpergewicht: an Ganzkörper-/Beintagen keine weiteren Brustübungen als Ersatz (sonst 3 pro Tag).
  if (c.equipment === 'koerpergewicht' && (p === 'vpush' || p === 'chest_iso') && !c.upperDay) fb = null;
  return fb ? resolve(fb, v, c, used, seen) : null;
}

// Wiederholungen [min, max, Pause s] nach Ziel und Rolle.
const REPS = {
  kraft: { main: [3, 6, 180], second: [6, 8, 150], acc: [8, 12, 90], small: [10, 15, 60] },
  aufbau: { main: [6, 8, 150], second: [8, 12, 120], acc: [10, 12, 90], small: [12, 15, 60] },
  definition: { main: [8, 10, 90], second: [10, 12, 90], acc: [12, 15, 60], small: [12, 15, 60] },
  erhalt: { main: [8, 12, 90], second: [10, 12, 75], acc: [12, 15, 60], small: [12, 15, 60] },
};
const ROLE_SETS = {
  anfaenger: { main: 3, second: 3, acc: 2, small: 2 },
  fortgeschritten: { main: 4, second: 3, acc: 3, small: 3 },
  profi: { main: 4, second: 4, acc: 3, small: 3 },
};
const MAX_EX = { 30: 4, 45: 5, 60: 6, 75: 7, 90: 8 };

const TIMED = new Set(['plank', 'seitstuetz']);
const BIG_LIFTS = new Set(['kniebeuge', 'frontkniebeuge', 'bankdruecken', 'schraegbank_lh', 'kreuzheben', 'schulterdruecken_lh']);
const HARD_BW = new Set(['klimmzuege', 'chinups', 'dips']);
const EASY_BW = new Set(['liegestuetze', 'inverted_row', 'bankdips', 'glute_bridge', 'glute_bridge_einbeinig', 'rueckenstrecker', 'crunches', 'russian_twist', 'kniebeuge_kg', 'bulgarian_split_kg', 'rumaenisches_einbeinig', 'ytw_heben']);
const CALVES_HOME = new Set(['wadenheben_stehend', 'wadenheben_kh', 'wadenheben_einbeinig']);
const PER_SIDE = {
  bulgarian_split: 'pro Bein', bulgarian_split_kg: 'pro Bein', ausfallschritte: 'pro Bein', step_ups: 'pro Bein', rumaenisches_einbeinig: 'pro Bein',
  glute_bridge_einbeinig: 'pro Bein', wadenheben_einbeinig: 'pro Bein', rudern_kh: 'pro Arm', konzentrationscurls: 'pro Arm', seitstuetz: 'pro Seite',
};

function exerciseParams(id, role, c) {
  const home = c.equipment !== 'studio';
  let [lo, hi, rest] = REPS[c.goal] ? REPS[c.goal][role] : REPS.aufbau[role];
  if (c.goal === 'kraft' && role === 'main' && (c.experience === 'anfaenger' || home || !BIG_LIFTS.has(id))) { lo = 5; hi = 8; }
  // Zuhause sind die Kurzhanteln meist leichter → etwas höhere Wiederholungen bei den Hauptübungen.
  if (home && role === 'main' && c.goal === 'aufbau') { lo = 8; hi = 12; rest = 120; }
  const notes = [];

  if (TIMED.has(id)) {
    lo = 30; hi = 60; rest = 60; notes.push('Sekunden halten');
  } else if (id === 'beinheben_haengend') {
    lo = 8; hi = 15; rest = 60;
  } else if (id === 'nordic_curls') {
    // sehr schwer: wenige, langsame Wiederholungen
    if (c.experience === 'anfaenger') { lo = 3; hi = 5; } else { lo = 4; hi = 8; }
    rest = 120;
    notes.push('Füße fixieren (z. B. unter dem Sofa), so langsam wie möglich ablassen');
  } else if (id === 'pike_liegestuetze') {
    [lo, hi, rest] = { kraft: [5, 8, 120], aufbau: [6, 12, 90], definition: [8, 15, 60], erhalt: [8, 12, 60] }[c.goal] || [6, 12, 90];
    notes.push(c.experience === 'profi' ? 'Füße erhöht auf einem Stuhl' : 'Hüfte hoch, Kopf Richtung Boden');
  } else if (HARD_BW.has(id)) {
    const t = { kraft: [4, 6, 180], aufbau: [6, 10, 120], definition: [8, 12, 90], erhalt: [6, 12, 90] }[c.goal] || [6, 10, 120];
    if (c.experience === 'anfaenger') { lo = 3; hi = 8; rest = 120; } else { [lo, hi, rest] = t; }
    if (c.goal === 'kraft' && c.experience !== 'anfaenger') notes.push('mit Zusatzgewicht, sobald 6 Wdh. leicht gehen');
    if (c.experience === 'anfaenger' && (id === 'klimmzuege' || id === 'chinups')) notes.push('noch zu schwer? Nur langsam ablassen');
    if (id === 'dips' && home) notes.push('zwischen zwei stabilen Stühlen');
  } else if (EASY_BW.has(id) || (c.equipment === 'koerpergewicht' && id === 'bulgarian_split')) {
    const t = { kraft: [6, 12, 90], aufbau: [8, 15, 75], definition: [12, 20, 60], erhalt: [10, 15, 60] }[c.goal] || [8, 15, 75];
    [lo, hi, rest] = t;
    if (id === 'kniebeuge_kg' || id === 'crunches' || id === 'russian_twist') { lo = Math.max(lo, 15); hi = Math.max(hi, 25); }
    if (id === 'bulgarian_split' || id === 'bulgarian_split_kg') { lo = 10; hi = 15; }
    if (id === 'rumaenisches_einbeinig' || id === 'glute_bridge_einbeinig') { lo = Math.max(lo, 10); hi = Math.max(hi, 15); }
    if (id === 'ytw_heben') { lo = 8; hi = 12; rest = 60; notes.push('je Buchstabe 1 Wdh. – langsam, oben kurz halten'); }
    if (id === 'rumaenisches_einbeinig') notes.push('langsam, Hüfte bleibt gerade');
    if (id === 'liegestuetze' && c.equipment === 'koerpergewicht') notes.push('zu leicht? Füße erhöht ablegen');
    if (id === 'glute_bridge') notes.push(c.equipment === 'zuhause' ? 'Kurzhantel auf die Hüfte legen' : 'einbeinig, wenn zu leicht');
    if (id === 'inverted_row') notes.push('z. B. unter einem stabilen Tisch');
    if (id === 'bankdips') notes.push('an Stuhl oder Bank');
    if (id === 'rueckenstrecker' && home) notes.push('am Boden als „Superman“');
    if (id === 'kniebeuge_kg' && c.goal === 'kraft') notes.push('langsam ablassen, unten 1 Sek. halten');
    if (id === 'bulgarian_split_kg' || (id === 'bulgarian_split' && c.equipment === 'koerpergewicht')) notes.push('hinterer Fuß auf einem Stuhl');
  }
  if (CALVES_HOME.has(id) && home) {
    lo = 15; hi = 20; rest = 60;
    notes.push(id === 'wadenheben_einbeinig' ? 'auf einer Stufe, an der Wand festhalten' : 'Fußballen auf einer Stufe');
  }
  if (PER_SIDE[id]) notes.unshift(PER_SIDE[id]);
  // Kurze Einheiten: etwas kürzere Pausen, damit genug Übungen hineinpassen.
  if (c.minutes && c.minutes <= 30) rest = Math.min(rest, { main: 150, second: 120, acc: 75, small: 60 }[role] || rest);
  return { repsMin: lo, repsMax: hi, restSec: rest, note: notes.join(' · ') };
}

/** Standardwerte für eine neu hinzugefügte Übung im Editor (nach Ziel aus dem Profil). */
export function defaultExerciseParams(exerciseId, goal) {
  const ex = getExercise(exerciseId);
  const c = { goal: REPS[goal] ? goal : 'aufbau', experience: 'fortgeschritten', equipment: ex.bw ? 'koerpergewicht' : 'studio' };
  const role = ex.kind === 'compound' ? 'second' : 'acc';
  return { sets: 3, ...exerciseParams(exerciseId, role, c), note: TIMED.has(exerciseId) ? 'Sekunden halten' : (PER_SIDE[exerciseId] || '') };
}

function baseSets(role, c) {
  let n = (ROLE_SETS[c.experience] || ROLE_SETS.fortgeschritten)[role];
  if (c.days === 2 && (role === 'main' || role === 'second')) n += 1;
  if (c.goal === 'kraft' && role === 'main' && c.experience !== 'anfaenger') n += 1;
  return Math.min(n, role === 'main' ? 5 : 4);
}

function fitToTime(list, c) {
  const est = () => estimateDayMinutes({ exercises: list });
  const limit = c.minutes + 2;
  const minSets = { main: 3, second: 2, acc: 2, small: 2 };
  const lowFirst = () => [...list].sort((a, b) => b.slot.prio - a.slot.prio || b.slot.i - a.slot.i);
  for (let guard = 0; guard < 80 && est() > limit; guard++) {
    const r = lowFirst().find((x) => x.sets > minSets[x.slot.role]);
    if (r) { r.sets--; continue; }
    if (list.length > 3) { list.splice(list.indexOf(lowFirst()[0]), 1); continue; }
    break;
  }
  // Deutlich Zeit übrig (lange Einheiten) → Grundübungen bekommen einen Satz mehr.
  // Nicht für Einsteiger: dort ist weniger Volumen sinnvoller.
  if (c.experience === 'anfaenger' || est() > c.minutes - 10) return;
  const core = list.filter((x) => x.slot.role === 'main' || x.slot.role === 'second')
    .sort((a, b) => a.slot.prio - b.slot.prio || a.slot.i - b.slot.i);
  for (const x of core) {
    const cap = x.slot.role === 'main' && c.goal === 'kraft' ? 5 : 4;
    if (x.sets >= cap || x.sets > x.base) continue;
    x.sets++;
    if (est() > c.minutes - 3) { x.sets--; break; }
  }
}

function buildDay(key, c0, rename) {
  const tpl = TEMPLATES[key];
  const c = { ...c0, upperDay: /^(ok|push)/.test(key) };
  const used = new Set();
  const slots = tpl.slots.map((s, i) => ({ ...s, i }));
  const byPrio = [...slots].sort((a, b) => a.prio - b.prio || a.i - b.i);
  let maxEx = MAX_EX[c.minutes] || 6;
  if (c.experience === 'anfaenger' && c.minutes >= 60) maxEx -= 1;
  // Bei 5–6 Tagen trifft jede Einheit weniger Muskeln → lieber weniger Übungen mit vollen Sätzen.
  if (c.days >= 5 && c.minutes >= 45) maxEx = Math.min(maxEx - 1, 7);
  const chosen = [];
  for (const s of byPrio) {
    if (chosen.length >= maxEx) break;
    const v = s.role === 'main' ? s.v : s.v + c.seed;
    const id = resolve(s.p, v, c, used);
    if (!id) continue;
    used.add(id);
    const sets = baseSets(s.role, c);
    chosen.push({ slot: s, exerciseId: id, sets, base: sets, ...exerciseParams(id, s.role, c) });
  }
  chosen.sort((a, b) => a.slot.i - b.slot.i);
  fitToTime(chosen, c);
  return { name: rename || tpl.name, items: chosen };
}

/**
 * Wochenvolumen begrenzen: Liegt ein Muskel über dem Richtwert (große Muskeln 20, kleine 16 Sätze),
 * werden Sätze bei den unwichtigsten Übungen für diesen Muskel gestrichen (nie unter 2 bzw. 3 bei Hauptübungen).
 */
function balanceVolume(days) {
  const capFor = (m) => (BIG_MUSCLES.has(m) ? 20 : 16);
  const done = new Set();
  for (let guard = 0; guard < 300; guard++) {
    const vol = weeklyMuscleSets({ days: days.map((d) => ({ exercises: d.items })) });
    const over = Object.entries(vol)
      .filter(([m, v]) => !done.has(m) && VOLUME_ORDER.includes(m) && v > capFor(m) + 0.5)
      .sort((a, b) => (b[1] - capFor(b[0])) - (a[1] - capFor(a[0])))[0];
    if (!over) return;
    const m = over[0];
    let best = null;
    for (const d of days) {
      for (const x of d.items) {
        const ex = getExercise(x.exerciseId);
        const contrib = ex.muscle === m ? 1 : (ex.secondary || []).includes(m) ? 0.5 : 0;
        if (!contrib || x.sets <= (x.slot.role === 'main' ? 3 : 2)) continue;
        const score = contrib * 10 + x.slot.prio + x.sets * 0.1;
        if (!best || score > best.score) best = { x, score };
      }
    }
    if (best) { best.x.sets--; continue; }
    // Alle Sätze schon minimal → unwichtigste direkte Übung streichen (Tag behält mind. 4 Übungen).
    let drop = null;
    for (const d of days) {
      if (d.items.length <= 4) continue;
      for (const x of d.items) {
        if (getExercise(x.exerciseId).muscle !== m || x.slot.prio < 3) continue;
        if (!drop || x.slot.prio > drop.x.slot.prio) drop = { d, x };
      }
    }
    if (drop) drop.d.items.splice(drop.d.items.indexOf(drop.x), 1); else done.add(m);
  }
}

function progressionText(c) {
  if (c.equipment === 'koerpergewicht') {
    return 'Steigere dich über mehr Wiederholungen. Schaffst du in allen Sätzen das obere Ende des Bereichs, wähle eine schwerere Variante (z. B. Füße erhöht, langsamer ablassen, einbeinig) und starte wieder unten im Bereich.';
  }
  const step = 'Grundübungen +2,5 kg, kleine Übungen +1–2 kg';
  switch (c.goal) {
    case 'kraft': return `Doppelte Progression: Schaffst du in allen Arbeitssätzen das obere Ende des Wiederholungsbereichs sauber, erhöhe beim nächsten Mal das Gewicht (${step}). Bei den schweren Grundübungen immer 1–2 Wiederholungen Reserve lassen.`;
    case 'definition': return `Doppelte Progression: Schaffst du in allen Sätzen das obere Ende des Bereichs, erhöhe das Gewicht (${step}). Im Kaloriendefizit ist schon das Halten deiner Gewichte ein Erfolg – kürzere Pausen halten den Puls oben.`;
    case 'erhalt': return 'Steigere dich in Ruhe: erst die Wiederholungen bis zum oberen Ende des Bereichs, dann ein kleines bisschen mehr Gewicht. Saubere Technik geht immer vor.';
    default: return `Doppelte Progression: Schaffst du in allen Sätzen das obere Ende des Wiederholungsbereichs, erhöhe beim nächsten Mal das Gewicht (${step}). Trainiere die meisten Sätze bis 1–2 Wiederholungen vor dem Muskelversagen.`;
  }
}

function notesText(c) {
  const days = WEEK_PATTERN[c.days].map((i) => WEEKDAYS[i]).join(' · ');
  const out = [
    `Vorschlag für die Woche: ${days}. Trainiere die Tage der Reihe nach – KraftLog schlägt dir immer den nächsten Tag vor.`,
    'Wärm dich 5 Minuten auf und mach vor der ersten Übung 1–2 leichte Aufwärmsätze.',
  ];
  if (c.experience === 'anfaenger') out.push('Starte die ersten zwei Wochen bewusst leichter und lerne die Technik – das zahlt sich aus.');
  else out.push('Alle 6–8 Wochen eine leichtere Woche (etwa halbe Sätze) hilft deinem Körper, sich zu erholen.');
  if (c.equipment !== 'studio' && c.goal === 'kraft') out.push('Zuhause ist die Last begrenzt – steigere über Wiederholungen, langsameres Ablassen und schwerere Varianten.');
  return out.join('\n');
}

const FOCUS_LABEL = {
  brust: 'Brust', ruecken: 'Rücken', schultern: 'Schultern', bizeps: 'Bizeps', trizeps: 'Trizeps', unterarme: 'Unterarme',
  quadrizeps: 'Beine', beinbeuger: 'Beine', gesaess: 'Po', waden: 'Waden', bauch: 'Core', nacken: 'Nacken',
};

/** „Beine · Brust · Rücken · Schultern“ – Hauptmuskeln in Reihenfolge der Übungen. */
function focusText(items) {
  const out = [];
  for (const x of items) {
    const label = FOCUS_LABEL[getExercise(x.exerciseId).muscle];
    if (label && !out.includes(label)) out.push(label);
  }
  return out.slice(0, 4).join(' · ');
}

function buildDays(split, c) {
  const days = split.days.map(([key, rename]) => buildDay(key, c, rename));
  balanceVolume(days);
  return days.map((d) => ({
    name: d.name,
    focus: focusText(d.items),
    exercises: d.items.map((x) => ({ exerciseId: x.exerciseId, sets: x.sets, repsMin: x.repsMin, repsMax: x.repsMax, restSec: x.restSec, note: x.note })),
  }));
}

/**
 * Plan regelbasiert erzeugen.
 * @param {{goal, days, experience, equipment, minutes, bar?, seed?}} o
 */
export function generatePlan(o = {}) {
  const c = {
    goal: GOAL_INFO[o.goal] ? o.goal : 'aufbau',
    days: SPLITS[o.days] ? Number(o.days) : 3,
    experience: XP_INFO[o.experience] ? o.experience : 'fortgeschritten',
    equipment: EQ_INFO[o.equipment] ? o.equipment : 'studio',
    minutes: MAX_EX[o.minutes] ? Number(o.minutes) : 60,
    bar: !!o.bar,
    seed: Number(o.seed) || 0,
  };
  const bwSplit = c.equipment === 'koerpergewicht' ? BW_SPLITS[c.days] : null;
  const split = bwSplit || SPLITS[c.days];
  const days = buildDays(split, c);
  // Ehrliche Dauer: was der Plan tatsächlich braucht, nicht nur das gewählte Zeitfenster.
  const est = planDuration({ days }) || c.minutes;
  const minutes = Math.min(est, c.minutes);
  let notes = notesText(c);
  if (est <= c.minutes - 15) {
    notes += `\nDeine Einheiten sind mit ca. ${est} Min. kürzer als die gewählten ${c.minutes} Minuten – ` + (c.days >= 4
      ? `bei ${c.days} Trainingstagen pro Woche reicht dieses Volumen völlig. Mehr Sätze würden vor allem deine Erholung erschweren.`
      : 'mehr Übungen würden sich hier nur wiederholen. Nutze die übrige Zeit gern für Mobilität oder lockeres Ausdauertraining.');
  }
  return {
    name: `${split.name} · ${GOAL_INFO[c.goal].short}`,
    description: `${c.days} Trainings pro Woche à ca. ${minutes} Min. · ${EQ_INFO[c.equipment].label}. ${bwSplit ? BW_BLURB : SPLIT_BLURB[c.days]}`,
    source: 'assistent',
    goal: c.goal,
    progression: progressionText(c),
    notes,
    days,
  };
}

// ===========================================================================
// Assistent (UI)
// ===========================================================================

const STEPS = [
  { key: 'goal', title: 'Was ist dein Ziel?', sub: 'Fünf kurze Fragen – danach steht dein Plan. Funktioniert komplett offline.' },
  { key: 'days', title: 'Wie oft pro Woche?', sub: 'Wähle, was du wirklich durchhältst – Regelmäßigkeit schlägt alles.' },
  { key: 'experience', title: 'Wie erfahren bist du?', sub: 'Davon hängen Übungsauswahl und Satzzahl ab.' },
  { key: 'equipment', title: 'Wo trainierst du?', sub: 'Du bekommst nur Übungen, die du auch machen kannst.' },
  { key: 'minutes', title: 'Wie viel Zeit hast du?', sub: 'Pro Training, inklusive Aufwärmen und Pausen.' },
];

export function render(root, ctx) {
  ctx.setTabbarHidden(true);
  const profile = store.profile();
  const st = {
    step: 0,
    goal: GOAL_INFO[profile.goal] ? profile.goal : null,
    days: DAYS_INFO[profile.trainingDays] ? Number(profile.trainingDays) : null,
    experience: XP_INFO[profile.experience] ? profile.experience : null,
    equipment: EQ_INFO[profile.equipment] ? profile.equipment : null,
    minutes: TIME_INFO[profile.sessionMinutes] ? Number(profile.sessionMinutes) : null,
    bar: false,
    seed: 0,
    activate: true,
    plan: null,
    name: '',
  };
  let advanceTimer = null;
  let disposed = false;
  let variantToast = null;

  const optionsFor = (key) => {
    switch (key) {
      case 'goal': return Object.entries(GOAL_INFO).map(([value, g]) => ({
        value, title: g.label, desc: g.desc, lead: tile(xicon(g.icon, { size: 22, stroke: 2.1 }), g.color) }));
      case 'days': {
        const rec = st.experience === 'profi' ? 5 : st.experience === 'fortgeschritten' ? 4 : 3;
        return [2, 3, 4, 5, 6].map((n) => ({
          value: n, title: DAYS_INFO[n].label, desc: DAYS_INFO[n].desc,
          lead: tile(h('span.pl-opt-num', String(n)), 'var(--accent)'),
          badge: n === rec ? 'Empfohlen' : null }));
      }
      case 'experience': return Object.entries(XP_INFO).map(([value, x]) => ({
        value, title: x.label, desc: x.desc, lead: tile(levelGlyph(x.level), '#5e5ce6') }));
      case 'equipment': return Object.entries(EQ_INFO).map(([value, e]) => ({
        value, title: e.label, desc: e.desc, lead: tile(xicon(e.icon, { size: 22, stroke: 2.1 }), e.color) }));
      case 'minutes': return Object.entries(TIME_INFO).map(([value, t]) => ({
        value: Number(value), title: t.label, desc: t.desc,
        lead: tile(h('span.pl-opt-num.small', value), '#30b0c7') }));
      default: return [];
    }
  };

  function tile(content, color) { return h('span.pl-opt-lead', { style: `--opt:${color}` }, content); }
  function levelGlyph(level) {
    return h('span.pl-level', [1, 2, 3].map((i) => h('span' + (i <= level ? '.on' : ''), { style: `height:${6 + i * 4}px` })));
  }

  function back() {
    clearTimeout(advanceTimer);
    if (st.step === 0) { navigate('#/plans'); return; }
    st.step--;
    draw('back');
  }

  function next() {
    clearTimeout(advanceTimer);
    const s = STEPS[st.step];
    if (s && st[s.key] == null) return;
    if (st.step < STEPS.length - 1) { st.step++; draw('fwd'); return; }
    // letzte Frage beantwortet → Plan erzeugen
    st.seed = 0;
    st.plan = generatePlan(st);
    st.name = st.plan.name;
    st.step = STEPS.length;
    draw('fwd');
  }

  function choose(key, value) {
    st[key] = value;
    draw(null);
    // Ausstattung ohne Studio: Zusatzfrage (Klimmzugstange) → nicht automatisch weiter
    if (key === 'equipment' && value !== 'studio') return;
    clearTimeout(advanceTimer);
    advanceTimer = setTimeout(() => { if (!disposed) next(); }, 260);
  }

  function questionView(dir) {
    const s = STEPS[st.step];
    const opts = optionsFor(s.key);
    const list = h('div.pl-opts' + (dir ? `.pl-anim-${dir}` : ''), { role: 'radiogroup', 'aria-label': s.title },
      opts.map((o) => {
        const sel = st[s.key] === o.value;
        return h('button.pl-opt' + (sel ? '.selected' : ''), {
          type: 'button', role: 'radio', 'aria-checked': sel ? 'true' : 'false',
          onclick: () => choose(s.key, o.value),
        },
          o.lead,
          h('span.pl-opt-main',
            h('span.pl-opt-title', o.title, o.badge ? h('span.badge.success.pl-opt-badge', o.badge) : null),
            h('span.pl-opt-desc', o.desc)),
          h('span.pl-opt-check', sel ? icon('check', { size: 15, stroke: 3.2 }) : null));
      }));

    const extra = s.key === 'equipment' && st.equipment && st.equipment !== 'studio'
      ? h('div.list-group.pl-wiz-extra',
          h('label.list-row.pl-toggle-row',
            h('span.list-row-icon', { style: '--icon-bg:#34c759' }, xicon('arrowUp', { size: 18, stroke: 2.4 })),
            h('span.list-row-main',
              h('span.list-row-title', 'Klimmzugstange vorhanden'),
              h('span.list-row-subtitle', 'Dann kommen Klimmzüge in deinen Plan')),
            toggle({ checked: st.bar, label: 'Klimmzugstange vorhanden', onchange: (v) => { st.bar = v; } })))
      : null;

    return [
      h('div.pl-wiz-top',
        h('div.pl-wiz-progress', STEPS.map((_, i) => h('span' + (i <= st.step ? '.on' : '')))),
        h('p.pl-wiz-eyebrow', `Plan-Assistent · Frage ${st.step + 1} von ${STEPS.length}`),
        h('h1.page-title.pl-wiz-title', s.title),
        h('p.page-subtitle', s.sub)),
      list,
      extra,
      h('div.pl-bar-spacer'),
      h('div.pl-bar', h('div.pl-bar-inner',
        h('button.btn.btn-primary.btn-large.btn-block', {
          type: 'button', disabled: st[s.key] == null, onclick: next,
        }, st.step === STEPS.length - 1 ? 'Plan erstellen' : 'Weiter'))),
    ];
  }

  function previewView(dir) {
    const plan = st.plan;
    const counts = planCounts(plan);
    const nameInput = h('textarea.pl-prev-name', {
      rows: 1, maxlength: 80, 'aria-label': 'Name des Plans', enterkeyhint: 'done', spellcheck: 'false',
      oninput: (e) => { e.target.value = e.target.value.replace(/\n/g, ' '); st.name = e.target.value; fitName(); },
      onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } },
    });
    nameInput.value = st.name;
    const fitName = () => { nameInput.style.height = 'auto'; nameInput.style.height = `${nameInput.scrollHeight}px`; };
    requestAnimationFrame(fitName);
    const week = WEEK_PATTERN[st.days];
    return [
      h('div.pl-wiz-top',
        h('p.pl-wiz-eyebrow.pl-done', icon('check', { size: 15, stroke: 3 }), 'Dein Plan ist fertig'),
        h('h1.page-title.pl-wiz-title', 'Das ist dein Plan')),
      h('div.pl-anim-' + (dir || 'fwd'),
        h('div.card.pl-prev-head',
          h('label.pl-prev-namewrap', nameInput, icon('edit', { size: 18, cls: 'pl-prev-editicon' })),
          h('p.pl-prev-desc', plan.description),
          h('div.pl-prev-stats',
            stat(String(counts.days), counts.days === 1 ? 'Tag' : 'Tage'),
            stat(String(counts.exercises), 'Übungen'),
            stat(`~${planDuration(plan)}`, 'Min.')),
          h('div.pl-week', WEEKDAYS.map((d, i) => h('span.pl-week-day' + (week.includes(i) ? '.on' : ''), d))),
          h('p.pl-week-caption', 'Vorschlag für deine Woche')),

        h('div.pl-prev-tools',
          h('button.btn.btn-secondary.btn-small', {
            type: 'button',
            onclick: () => {
              st.seed++;
              st.plan = generatePlan(st);
              draw(null);
              if (variantToast) variantToast();
              variantToast = toast('Neue Übungsvariante erstellt');
            },
          }, icon('repeat', { size: 16 }), 'Andere Übungen'),
          h('span.caption.mt-0', 'Grundübungen bleiben, der Rest wechselt.')),

        section('Trainingstage', h('div.stack', plan.days.map((d, i) => dayCard(d, i)))),
        section('Wochenvolumen', volumeBars(plan)),
        section('So steigerst du dich',
          h('div.card.pl-textcard',
            h('p', plan.progression),
            h('div.divider'),
            ...plan.notes.split('\n').map((l) => h('p.pl-note-line', l)))),

        h('div.list-group.mt-24',
          h('label.list-row.pl-toggle-row',
            h('span.list-row-icon', { style: '--icon-bg:var(--accent)' }, icon('dumbbell', { size: 18, stroke: 2.4 })),
            h('span.list-row-main',
              h('span.list-row-title', 'Als aktiven Plan setzen'),
              h('span.list-row-subtitle', getActivePlan() ? 'Ersetzt deinen aktuellen Plan im Training-Tab' : 'Erscheint dann direkt im Training-Tab')),
            toggle({ checked: st.activate, label: 'Als aktiven Plan setzen', onchange: (v) => { st.activate = v; } }))),

        h('button.pl-claude-hint', { type: 'button', onclick: () => navigate('#/plans/coach') },
          h('span.pl-claude-icon', icon('sparkles', { size: 22 })),
          h('span.pl-claude-main',
            h('strong', 'Noch individueller mit dem Claude-Trainer'),
            h('span', 'Claude berücksichtigt Beschwerden, Wünsche und deine bisherigen Leistungen – auch ohne API-Schlüssel.')),
          icon('chevronRight', { size: 18, cls: 'pl-claude-chev' })),
      ),
      h('div.pl-bar-spacer'),
      h('div.pl-bar', h('div.pl-bar-inner',
        h('button.btn.btn-primary.btn-large.btn-block', { type: 'button', onclick: save }, icon('check', { size: 20, stroke: 2.6 }), 'Plan speichern'))),
    ];
  }

  function stat(value, label) {
    return h('div.pl-stat', h('strong', value), h('span', label));
  }

  function save() {
    const name = (st.name || '').trim() || st.plan.name;
    const saved = savePlan({ ...st.plan, name }, { activate: st.activate });
    toast(st.activate ? 'Plan gespeichert und aktiviert' : 'Plan gespeichert', { type: 'success' });
    navigate(`#/plans/${saved.id}`, { replace: true });
  }

  function draw(dir) {
    const isPreview = st.step >= STEPS.length;
    mount(root,
      header({ back, backLabel: st.step === 0 ? 'Pläne' : 'Zurück', large: false }),
      h('div.pl-wiz', isPreview ? previewView(dir) : questionView(dir)));
    if (dir) window.scrollTo(0, 0);
  }

  draw(null);
  return () => { disposed = true; clearTimeout(advanceTimer); if (variantToast) variantToast(); };
}
