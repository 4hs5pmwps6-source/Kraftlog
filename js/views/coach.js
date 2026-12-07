// Claude-Trainer (#/plans/coach) – lässt Claude einen Trainingsplan individuell zuschneiden.
//
// Zwei Wege:
//   Modus A (Standard, ohne API-Schlüssel): Anfrage wird kopiert und Claude (App/Web) geöffnet.
//            Claudes Antwort (Text + JSON-Block) wird hier wieder eingefügt, robust geparst,
//            als Vorschau gezeigt und gespeichert.
//   Modus B (nur mit API-Schlüssel): Chat direkt in der App über callClaude() mit dem
//            strikten Werkzeug `propose_plan`. Der API-Verlauf wird append-only in meta `coachChat`
//            gespeichert (Assistenten-Inhalte unverändert, inkl. thinking-Blöcken).
//
// Routen (plans.js delegiert alles mit ctx.parts[0] === 'coach'):
//   #/plans/coach            Fragebogen + Wahl des Wegs
//   #/plans/coach/claude     Modus A: Anleitung in 4 Schritten + Antwort einfügen
//   #/plans/coach/preview    Modus A: Vorschau des erkannten Plans → „Plan speichern & aktivieren“
//   #/plans/coach/chat       Modus B: Chat
//
// Meta:
//   coachDraft = { goal, days, minutes, experience, equipment, limitations, wishes, includeData,
//                  handoff: { at, prompt, url, copied } | null, pasted, overrides, planName }
//   coachChat  = { id, system, startedAt, messages: [API-Nachrichten], adopted: { toolUseId: planId },
//                  pending: { text } | null, error: { message, kind } | null }

import {
  h, icon, mount, header, section, navigate, sheet, confirmDialog, actionSheet, toast, segmented, toggle,
} from '../ui.js';
import { store } from '../store.js';
import { hasApiKey, callClaude, AiError, logAiError } from '../ai.js';
import { getActivePlan, savePlan, formatSetsReps } from '../plan-utils.js';
import { workoutsSorted, exerciseHistory } from '../history.js';
import {
  MUSCLES, MUSCLE_COLORS, EQUIPMENT, EXERCISES, allExercises, getExercise, matchExerciseByName, createCustomExercise,
} from '../data/exercises.js';
import { pickExercises } from '../exercise-picker.js';
import {
  GOALS, ACTIVITY_LEVELS, fmtNum, normalize, deepClone, uid, formatRelativeDay, formatDuration, weekStartKey, dateKey,
} from '../util.js';

const ROUTE = '#/plans/coach';
const CLAUDE_NEW = 'https://claude.ai/new';
const MAX_URL_LENGTH = 7000;
const DAY_MS = 864e5;
const WINDOW_DAYS = 56; // 8 Wochen

// ===========================================================================
// Optionen des Fragebogens
// ===========================================================================

const GOAL_OPTS = [
  { key: 'aufbau', label: 'Muskelaufbau', icon: 'dumbbell', color: '#ff5f1f', prompt: 'Muskelaufbau (Hypertrophie)' },
  { key: 'kraft', label: 'Maximalkraft', icon: 'trophy', color: '#5e5ce6', prompt: 'Maximalkraft (schwerer heben)' },
  { key: 'definition', label: 'Fett verlieren', icon: 'flame', color: '#ff375f', prompt: 'Fett verlieren (Definition) – dabei Muskeln und Kraft erhalten' },
  { key: 'erhalt', label: 'Fitness & Gesundheit', icon: 'heart', color: '#24b852', prompt: 'Fitness & Gesundheit – fit, kräftig und beschwerdefrei bleiben' },
];
const GOAL_KEYS = GOAL_OPTS.map((g) => g.key);

const EXPERIENCE_OPTS = [
  { value: 'anfaenger', label: 'Einsteiger', hint: 'Weniger als 1 Jahr regelmäßiges Krafttraining', prompt: 'Einsteiger (weniger als 1 Jahr regelmäßiges Krafttraining)' },
  { value: 'fortgeschritten', label: 'Fortgeschritten', hint: '1–3 Jahre regelmäßiges Krafttraining', prompt: 'Fortgeschritten (1–3 Jahre regelmäßiges Krafttraining)' },
  { value: 'profi', label: 'Erfahren', hint: 'Mehr als 3 Jahre, Technik sitzt', prompt: 'Sehr erfahren (mehr als 3 Jahre regelmäßiges Krafttraining)' },
];

const EQUIP_OPTS = [
  {
    value: 'studio', title: 'Fitnessstudio', sub: 'Hanteln, Kabelzüge & Maschinen', icon: 'dumbbell', color: '#0a84ff',
    prompt: 'Fitnessstudio mit voller Ausstattung (Lang- und Kurzhanteln, Kabelzüge, Maschinen)', allowed: null,
  },
  {
    value: 'zuhause', title: 'Zuhause', sub: 'Mit Kurzhanteln', icon: 'home', color: '#ff9f0a',
    prompt: 'Zuhause mit Kurzhanteln (keine Maschinen, kein Kabelzug)', allowed: ['kurzhantel', 'koerpergewicht', 'kettlebell', 'band'],
  },
  {
    value: 'koerpergewicht', title: 'Nur Körpergewicht', sub: 'Ganz ohne Geräte', icon: 'body', color: '#30b0c7',
    prompt: 'Nur Körpergewicht (keine Hanteln, keine Geräte)', allowed: ['koerpergewicht', 'band'],
  },
];

const DAY_OPTS = [2, 3, 4, 5, 6];
const MIN_OPTS = [30, 45, 60, 75, 90];

const KICKOFF = 'Hallo! Bitte erstelle mir anhand meiner Angaben einen passenden Trainingsplan.';

// ===========================================================================
// Icons (Ergänzungen zu ui.js)
// ===========================================================================

const LOCAL_ICONS = {
  heart: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.4a4.3 4.3 0 0 1 7.5 2.4C19.5 15.4 12 20 12 20Z"/>',
  home: '<path d="M3.5 11.5L12 4.5l8.5 7"/><path d="M5.5 10v10h13V10"/><path d="M10 20v-5.5h4V20"/>',
  body: '<circle cx="12" cy="4.6" r="2.1"/><path d="M5 9.5l7 1 7-1M12 10.5v4.5M8.8 21l3.2-6 3.2 6"/>',
  arrowUp: '<path d="M12 19V5.5M5.5 11.5L12 5l6.5 6.5"/>',
  external: '<path d="M14 4h6v6M20 4l-8.5 8.5"/><path d="M18 13.5v5A1.5 1.5 0 0 1 16.5 20h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6h5"/>',
  compose: '<path d="M11.5 4.5H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-5"/><path d="M17.8 3.7a1.9 1.9 0 0 1 2.7 2.7L12.6 14.3 9 15l.7-3.6Z"/>',
  bandage: '<rect x="2.8" y="8.2" width="18.4" height="7.6" rx="3.8" transform="rotate(-45 12 12)"/><path d="M10.6 10.6h.01M13.4 13.4h.01M13.4 10.6h.01M10.6 13.4h.01"/>',
  star: '<path d="M12 4.5l2.2 4.6 5 .6-3.7 3.4 1 5-4.5-2.5-4.5 2.5 1-5L4.8 9.7l5-.6Z"/>',
  shield: '<path d="M12 3.5l7 2.8v5.2c0 4.3-3 7.7-7 9-4-1.3-7-4.7-7-9V6.3Z"/><path d="M9 12l2.2 2.2L15.5 10"/>',
  alert: '<path d="M12 4l9 16H3Z"/><path d="M12 10v4.5M12 17.5h.01"/>',
};

function cicon(name, { size = 22, stroke = 2, cls = '' } = {}) {
  if (!LOCAL_ICONS[name]) return icon(name, { size, stroke, cls });
  const span = document.createElement('span');
  span.className = 'icon' + (cls ? ' ' + cls : '');
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${LOCAL_ICONS[name]}</svg>`;
  return span;
}

// ===========================================================================
// Entwurf (meta coachDraft)
// ===========================================================================

const ANSWER_KEYS = ['goal', 'days', 'minutes', 'experience', 'equipment', 'limitations', 'wishes', 'includeData'];

function pick(v, allowed, fallback) { return allowed.includes(v) ? v : fallback; }

/** Entwurf lesen – fehlende Werte aus dem Profil. Gibt immer eine frische Kopie zurück. */
export function readDraft() {
  const p = store.profile() || {};
  const d = store.getMeta('coachDraft') || {};
  const exp = EXPERIENCE_OPTS.map((o) => o.value);
  const eq = EQUIP_OPTS.map((o) => o.value);
  return {
    goal: pick(d.goal, GOAL_KEYS, pick(p.goal, GOAL_KEYS, 'aufbau')),
    days: pick(Number(d.days), DAY_OPTS, pick(Number(p.trainingDays), DAY_OPTS, 3)),
    minutes: pick(Number(d.minutes), MIN_OPTS, pick(Number(p.sessionMinutes), MIN_OPTS, 60)),
    experience: pick(d.experience, exp, pick(p.experience, exp, 'anfaenger')),
    equipment: pick(d.equipment, eq, pick(p.equipment, eq, 'studio')),
    limitations: typeof d.limitations === 'string' ? d.limitations : (typeof p.limitations === 'string' ? p.limitations : ''),
    wishes: typeof d.wishes === 'string' ? d.wishes : '',
    includeData: d.includeData !== false,
    handoff: d.handoff && typeof d.handoff === 'object' && !Array.isArray(d.handoff) ? {
      at: Number(d.handoff.at) || 0,
      prompt: typeof d.handoff.prompt === 'string' ? d.handoff.prompt : '',
      ...(safeClaudeUrl(d.handoff.url) ? { url: d.handoff.url } : {}),
      copied: typeof d.handoff.copied === 'boolean' ? d.handoff.copied : null,
    } : null,
    pasted: typeof d.pasted === 'string' ? d.pasted : '',
    overrides: d.overrides && typeof d.overrides === 'object' ? deepClone(d.overrides) : {},
    planName: typeof d.planName === 'string' ? d.planName : '',
  };
}

function patchDraft(patch) {
  const d = { ...readDraft(), ...patch };
  store.setMeta('coachDraft', deepClone(d));
  return d;
}

// ===========================================================================
// Kontext für Claude: Profil, Antworten, Trainingsdaten (8 Wochen), Übungsliste
// ===========================================================================

function oneLine(s, max = 600) {
  return String(s || '').replace(/\s*\n+\s*/g, '; ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function kg(n) { return `${fmtNum(Math.round(n * 2) / 2, 1)} kg`; }

function bodyweightEntries() {
  return store.all('bodyweight').filter((b) => b && b.date && Number(b.kg) > 0).sort((a, b) => (a.date < b.date ? -1 : 1));
}

function profileLines() {
  const p = store.profile() || {};
  const parts = [];
  if (p.sex === 'm' || p.sex === 'w') parts.push(`Geschlecht: ${p.sex === 'w' ? 'weiblich' : 'männlich'}`);
  if (Number(p.birthYear) > 1900) parts.push(`Alter: ${new Date().getFullYear() - Number(p.birthYear)} Jahre`);
  if (Number(p.heightCm) > 0) parts.push(`Größe: ${fmtNum(Number(p.heightCm), 0)} cm`);
  const bw = bodyweightEntries();
  const weight = bw.length ? Number(bw[bw.length - 1].kg) : Number(p.weightKg);
  if (weight > 0) parts.push(`Gewicht: ${fmtNum(weight, 1)} kg`);
  const lines = [parts.length ? `- ${parts.join(' · ')}` : '- Keine Körperdaten angegeben.'];
  const act = ACTIVITY_LEVELS.find((a) => a.key === p.activity);
  if (act) lines.push(`- Aktivität im Alltag: ${act.label}`);
  return lines;
}

function answerLines(d) {
  const goal = GOAL_OPTS.find((g) => g.key === d.goal) || GOAL_OPTS[0];
  const exp = EXPERIENCE_OPTS.find((e) => e.value === d.experience) || EXPERIENCE_OPTS[0];
  const eq = EQUIP_OPTS.find((e) => e.value === d.equipment) || EQUIP_OPTS[0];
  return [
    `- Ziel: ${goal.prompt}`,
    `- Trainingstage pro Woche: ${d.days}`,
    `- Zeit pro Training: ${d.minutes} Minuten (inklusive Aufwärmen)`,
    `- Trainingserfahrung: ${exp.prompt}`,
    `- Ausstattung: ${eq.prompt}`,
    `- Beschwerden/Verletzungen: ${oneLine(d.limitations) || 'keine angegeben'}`,
    `- Wünsche/Schwerpunkte: ${oneLine(d.wishes) || 'keine besonderen'}`,
  ];
}

/** Sätze einer Einheit kompakt: „4 Sätze: 8/8/7/7 Wdh. × 77,5 kg“. */
function setsText(sets, ex) {
  const reps = sets.map((s) => Number(s.reps) || 0);
  const weights = sets.map((s) => Number(s.weight) || 0);
  const maxW = Math.max(...weights);
  const sameW = weights.every((w) => w === weights[0]);
  const n = `${sets.length} ${sets.length === 1 ? 'Satz' : 'Sätze'}`;
  if (maxW <= 0) return `${n}: ${reps.join('/')} Wdh. (Körpergewicht)`;
  const wTxt = ex.bw ? `+${kg(maxW)} Zusatzgewicht` : kg(maxW);
  if (sameW) return `${n}: ${reps.join('/')} Wdh. × ${wTxt}`;
  return `${n}: ${sets.map((s) => `${s.reps}×${fmtNum(Number(s.weight) || 0, 1)}`).join(', ')} kg`;
}

/** Kennzahl je Einheit für Trends: e1RM, bei reinen Körpergewichtsübungen Gesamt-Wdh. */
function sessionMetric(sess) { return sess.bestE1rm > 0 ? sess.bestE1rm : sess.totalReps; }

/** Zusammenfassung des Trainings der letzten 8 Wochen (+ aktueller Plan). */
export function trainingSummary() {
  const now = Date.now();
  const since = now - WINDOW_DAYS * DAY_MS;
  const all = workoutsSorted();
  const recent = all.filter((w) => w.startedAt >= since);
  const lines = [];
  if (!all.length) {
    lines.push('- Noch keine Trainings in KraftLog erfasst.');
  } else if (!recent.length) {
    lines.push(`- In den letzten 8 Wochen kein Training erfasst (letztes Training: ${formatRelativeDay(all[0].startedAt)}).`);
  } else {
    const first = Math.min(...recent.map((w) => w.startedAt));
    const weeks = Math.min(8, Math.max(1, Math.ceil((now - first) / (7 * DAY_MS))));
    const durations = recent.filter((w) => w.endedAt > w.startedAt).map((w) => (w.endedAt - w.startedAt) / 60000);
    const avgDur = durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null;
    lines.push(`- ${recent.length} ${recent.length === 1 ? 'Training' : 'Trainings'} in ${weeks} ${weeks === 1 ? 'Woche' : 'Wochen'} (Ø ${fmtNum(recent.length / weeks, 1)} pro Woche${avgDur ? `, Ø ${avgDur} Min. pro Einheit` : ''}), letztes Training: ${formatRelativeDay(recent[0].startedAt)}`);
    // Trainings je Kalenderwoche (Mo–So), älteste → aktuelle
    const perWeek = new Map();
    for (const w of recent) { const k = weekStartKey(new Date(w.startedAt)); perWeek.set(k, (perWeek.get(k) || 0) + 1); }
    // Kalenderwochen lokal zählen (ab 12 Uhr in 7-Tage-Schritten – robust bei Sommer-/Winterzeit)
    const thisWeek = weekStartKey(new Date(now));
    const keys = [];
    const cur = new Date(first); cur.setHours(12, 0, 0, 0);
    for (let k = weekStartKey(cur); k <= thisWeek && keys.length < 60; cur.setDate(cur.getDate() + 7), k = weekStartKey(cur)) keys.push(k);
    const counts = keys.map((k) => `${perWeek.get(k) || 0}${k === thisWeek ? ' (laufende Woche)' : ''}`);
    if (counts.length > 1) lines.push(`- Trainings pro Woche (älteste → aktuelle): ${counts.join(' · ')}`);
  }

  const plan = getActivePlan();
  if (plan && plan.days && plan.days.length) {
    lines.push(`- Aktueller Plan: „${plan.name}“ (${plan.days.length} ${plan.days.length === 1 ? 'Tag' : 'Tage'})`);
    for (const d of plan.days) {
      const ex = (d.exercises || []).map((pe) => `${getExercise(pe.exerciseId).name} ${formatSetsReps(pe).replace(/ /g, '')}`);
      lines.push(`  - ${d.name}: ${ex.length ? ex.join(', ') : 'keine Übungen'}`);
    }
  } else {
    lines.push('- Aktuell kein aktiver Plan.');
  }

  if (recent.length) {
    const ids = [];
    for (const w of recent) for (const ex of w.exercises || []) if (!ids.includes(ex.exerciseId)) ids.push(ex.exerciseId);
    const stats = ids.map((id) => {
      const ex = getExercise(id);
      const hist = exerciseHistory(id).filter((s) => s.startedAt >= since); // neueste zuerst
      return { id, ex, hist };
    }).filter((s) => s.hist.length && !s.ex.missing);
    stats.sort((a, b) => ((b.ex.kind === 'compound') - (a.ex.kind === 'compound')) || (b.hist.length - a.hist.length));
    const main = stats.slice(0, 8);
    const stagnating = [];
    if (main.length) {
      lines.push('- Wichtigste Übungen (nur Arbeitssätze; e1RM = geschätztes Maximum für 1 Wiederholung):');
      for (const s of main) {
        const last = s.hist[0];
        const asc = [...s.hist].reverse();
        const bestE = Math.max(...s.hist.map((x) => x.bestE1rm));
        let trend = '';
        if (asc.length >= 3) {
          const start = sessionMetric(asc[0]);
          const end = Math.max(...asc.slice(-2).map(sessionMetric));
          if (start > 0) {
            const pct = Math.round(((end - start) / start) * 100);
            trend = pct >= 2 ? ` · Trend: +${pct} %` : pct <= -2 ? ` · Trend: ${pct} % (rückläufig)` : ' · Trend: gleichbleibend';
          }
        }
        if (asc.length >= 4) {
          const recentBest = Math.max(...asc.slice(-3).map(sessionMetric));
          const priorBest = Math.max(...asc.slice(0, -3).map(sessionMetric));
          if (priorBest > 0 && recentBest <= priorBest * 1.005) stagnating.push(s.ex.name);
        }
        const best = bestE > 0 ? ` · bestes e1RM ≈ ${kg(bestE)}` : '';
        lines.push(`  - ${s.ex.name}: ${s.hist.length}× trainiert · zuletzt ${setsText(last.sets, s.ex)} (${formatRelativeDay(last.startedAt)})${best}${trend}`);
      }
    }
    lines.push(stagnating.length
      ? `- Stagnation (seit mindestens 3 Einheiten kein Fortschritt): ${stagnating.join(', ')}`
      : '- Keine deutliche Stagnation erkennbar.');
  }

  const sinceKey = dateKey(new Date(since)); // b.date ist ein lokaler Tagesschlüssel – nicht als UTC parsen
  const bw = bodyweightEntries().filter((b) => b.date >= sinceKey);
  if (bw.length >= 2) {
    lines.push(`- Körpergewicht in diesem Zeitraum: ${fmtNum(Number(bw[0].kg), 1)} → ${fmtNum(Number(bw[bw.length - 1].kg), 1)} kg`);
  }
  return lines;
}

/** Übungsnamen der App, nach Muskelgruppen – passend zur Ausstattung (eigene Übungen immer). */
export function exerciseListLines(equipment) {
  const allowed = (EQUIP_OPTS.find((e) => e.value === equipment) || {}).allowed;
  const groups = new Map(Object.keys(MUSCLES).map((k) => [k, []]));
  const other = [];
  for (const ex of allExercises()) {
    if (allowed && !ex.custom && !allowed.includes(ex.equipment)) continue;
    (groups.get(ex.muscle) || other).push(ex.name);
  }
  const lines = [...groups].filter(([, names]) => names.length).map(([m, names]) => `- ${MUSCLES[m]}: ${names.join(', ')}`);
  if (other.length) lines.push(`- Sonstige: ${other.join(', ')}`);
  return lines;
}

function contextText(d) {
  const blocks = [
    '## Über mich',
    ...profileLines(),
    '',
    '## Meine Vorgaben für den Plan',
    ...answerLines(d),
  ];
  if (d.includeData) {
    blocks.push('', '## Mein bisheriges Training (letzte 8 Wochen, aus meiner App)', ...trainingSummary());
  }
  blocks.push('', '## Übungen in meiner App (bitte genau diese Namen verwenden)', ...exerciseListLines(d.equipment));
  return blocks.join('\n');
}

// ===========================================================================
// Prompts
// ===========================================================================

const GUIDELINES = `# Leitlinien für den Plan
- Programmiere evidenzbasiert: jede Muskelgruppe etwa 2× pro Woche; pro Muskelgruppe und Woche etwa 10–20 harte Arbeitssätze (Einsteiger eher 6–12, Fortgeschrittene 10–16). Arbeitssätze mit 1–3 Wiederholungen Reserve (RIR), Isolationsübungen gern bis knapp vor das Muskelversagen.
- Wiederholungen und Pausen passend zum Ziel:
  - Maximalkraft: Hauptübungen 3–6 Wdh. mit 3–4 Min. Pause, Assistenzübungen 6–10 Wdh.
  - Muskelaufbau: Grundübungen 6–10 Wdh. (2–3 Min. Pause), Isolationsübungen 10–15 Wdh. (60–90 s Pause)
  - Fett verlieren: trainieren wie beim Muskelaufbau, damit Muskeln und Kraft erhalten bleiben; Volumen eher moderat
  - Fitness & Gesundheit: 8–15 Wdh., ausgewogen, mit Rumpf- und Haltungsarbeit
- Wähle den Split passend zu den Trainingstagen (z. B. 2–3 Tage Ganzkörper, 4 Tage Ober-/Unterkörper, 5–6 Tage Push/Pull/Beine oder eine Kombination) – entscheide, was für mich am besten passt.
- Pro Einheit zuerst die schweren Grundübungen, dann Isolationsübungen. Achte auf Balance: Drücken und Ziehen, vordere und hintere Kette, Beine nicht vernachlässigen.
- Halte das Zeitbudget ein (inklusive 5–10 Min. Aufwärmen). Faustregel: ein Arbeitssatz plus Pause ≈ 2–3 Min.; bei 45 Min. also etwa 4–5 Übungen, bei 60 Min. 5–6, bei 90 Min. 7–8.
- Beschwerden und Verletzungen haben Vorrang: lass belastende Übungen weg oder ersetze sie durch gelenkschonende Varianten und begründe das kurz. Stelle keine Diagnosen; bei akuten oder unklaren Schmerzen rate zur ärztlichen bzw. physiotherapeutischen Abklärung.
- Nur Übungen, die mit meiner Ausstattung machbar sind. Verwende die Übungsnamen exakt wie in meiner Übungsliste. Nur wenn wirklich keine passt, nimm eine andere Übung (sie wird dann als eigene Übung angelegt).
- Respektiere meine Wünsche und Abneigungen.
- Progression konkret: doppelte Progression – erst die Wiederholungen in allen Sätzen bis zum oberen Ende des Bereichs steigern, dann das Gewicht erhöhen (Langhantel: Oberkörper +2,5 kg, Unterkörper +5 kg; Kurzhantel/Isolation in kleinen Schritten). Bei Stagnation über 2–3 Wochen: Deload-Woche (etwa halbe Satzzahl) oder Übungsvariante wechseln.
- Wenn meine Trainingsdaten dabei sind: knüpfe daran an – nenne für Hauptübungen sinnvolle Startgewichte in "note" (z. B. „Start: 80 kg“) und gehe auf stagnierende Übungen ein.`;

function fieldRules() {
  return `- "sets", "repsMin", "repsMax" und "restSec" sind ganze Zahlen; "restSec" ist die Pause in Sekunden (z. B. 90 oder 150).
- Halteübungen (z. B. Plank, Seitstütz): "repsMin" und "repsMax" sind die Haltedauer in Sekunden (z. B. 30 und 60).
- "muscle" (Hauptmuskel) ist genau einer dieser Werte: ${Object.keys(MUSCLES).join(', ')}
- "equipment" ist genau einer dieser Werte: ${Object.keys(EQUIPMENT).join(', ')}
- Ein Eintrag in "days" pro Trainingstag der Woche, in sinnvoller Reihenfolge.
- "note" kurz halten (Technik-Hinweis oder Startgewicht), sonst leerer Text "".
- "progression": wie ich mich konkret steigere; "notes": wichtige Hinweise (Aufwärmen, Beschwerden, Wochenablauf).`;
}

const JSON_EXAMPLE = `\`\`\`json
{
  "name": "Kurzer Planname",
  "description": "1–2 Sätze zum Aufbau und Ziel des Plans",
  "progression": "So steigerst du dich …",
  "notes": "Wichtige Hinweise …",
  "days": [
    {
      "name": "Oberkörper A",
      "focus": "Brust, Rücken, Schultern",
      "exercises": [
        { "name": "Bankdrücken (Langhantel)", "sets": 4, "repsMin": 6, "repsMax": 8, "restSec": 150, "note": "Start: 80 kg, 2 Wdh. Reserve", "muscle": "brust", "equipment": "langhantel" }
      ]
    }
  ]
}
\`\`\``;

/** Prompt für Modus A (Claude-App, Übergabe per Zwischenablage). */
export function buildClaudePrompt(d) {
  return `Du bist mein persönlicher Krafttrainer – ein erfahrener, evidenzbasiert arbeitender Coach für Kraft und Muskelaufbau. Erstelle mir einen Trainingsplan, der wirklich zu mir passt. Ich übernehme ihn danach in meine Trainings-App „KraftLog“. Sprich mich mit „du“ an.

# So gehst du vor
1. Lies meine Angaben unten genau. Nur wenn etwas wirklich Wichtiges fehlt oder unklar ist (z. B. die Art einer Verletzung), stelle mir zuerst höchstens 2–3 kurze Rückfragen und warte auf meine Antwort. Sonst erstelle den Plan sofort.
2. Stelle den Plan kurz und übersichtlich vor: 2–4 Sätze zum Aufbau (warum dieser Split, wie viel Volumen), dann pro Trainingstag die Übungen mit Sätzen × Wiederholungen und Pause, dann die Progression in 2–3 Sätzen. Kein langer Fließtext.
3. Beende deine Antwort mit dem vollständigen Plan als JSON-Codeblock im Format unten – genau ein JSON-Block, ganz am Ende. Wenn ich später Änderungen möchte, gib wieder den kompletten, aktualisierten Plan als JSON-Block aus.

${GUIDELINES}

# JSON-Format für meine App (gültiges JSON, ohne Kommentare)
${JSON_EXAMPLE}
${fieldRules()}

# Meine Angaben
${contextText(d)}`;
}

/** System-Prompt für Modus B (Chat in der App). Wird pro Gespräch einmal festgelegt. */
export function buildSystemPrompt(d) {
  return `Du bist „Claude-Trainer“ in der Kraftsport-App KraftLog: ein erfahrener, evidenzbasiert arbeitender Coach für Kraft und Muskelaufbau. Du sprichst Deutsch, duzt mich und antwortest kurz, freundlich und konkret – wie ein guter Trainer im Gym.

# Gesprächsführung
- Deine Antworten erscheinen in einer Chat-Ansicht auf dem iPhone: kurze Absätze, Aufzählungen und **fett** sind gut; keine Tabellen, keine langen Überschriften.
- Wenn für einen guten Plan etwas Wichtiges fehlt, stelle höchstens 2–3 kurze Rückfragen auf einmal. Sonst schlage direkt einen Plan vor.
- Einen Plan schlägst du immer über das Werkzeug propose_plan vor – nie als JSON im Text. Schreibe davor 2–5 Sätze, warum der Plan so aufgebaut ist. Die App zeigt den Plan selbst als Karte mit allen Übungen an, zähle die Übungen also nicht noch einmal im Text auf.
- Bei Änderungswünschen rufst du propose_plan erneut mit dem vollständigen, überarbeiteten Plan auf.
- Fragen zu Technik, Regeneration oder Ernährung beantwortest du knapp und praxisnah.

${GUIDELINES}

# Regeln für propose_plan
${fieldRules()}

# Meine Angaben
${contextText(d)}`;
}

// ===========================================================================
// Werkzeug für Modus B (strikt: alle Objekte additionalProperties:false, alles required)
// ===========================================================================

export const PLAN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'description', 'progression', 'notes', 'days'],
  properties: {
    name: { type: 'string', description: 'Kurzer Name des Plans, z. B. „Ober-/Unterkörper 4×“' },
    description: { type: 'string', description: '1–2 Sätze zu Aufbau und Ziel des Plans' },
    progression: { type: 'string', description: 'Wie sich der Nutzer konkret steigert (doppelte Progression, Deload …)' },
    notes: { type: 'string', description: 'Wichtige Hinweise (Aufwärmen, Beschwerden, Wochenablauf)' },
    days: {
      type: 'array',
      description: 'Ein Eintrag pro Trainingstag der Woche',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'focus', 'exercises'],
        properties: {
          name: { type: 'string', description: 'Name des Trainingstags, z. B. „Oberkörper A“' },
          focus: { type: 'string', description: 'Schwerpunkt, z. B. „Brust, Rücken, Schultern“' },
          exercises: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['name', 'sets', 'repsMin', 'repsMax', 'restSec', 'note', 'muscle', 'equipment'],
              properties: {
                name: { type: 'string', description: 'Übungsname exakt wie in der Übungsliste' },
                sets: { type: 'integer', description: 'Anzahl Arbeitssätze' },
                repsMin: { type: 'integer', description: 'Untere Wiederholungsgrenze (bei Halteübungen: Sekunden)' },
                repsMax: { type: 'integer', description: 'Obere Wiederholungsgrenze (bei Halteübungen: Sekunden)' },
                restSec: { type: 'integer', description: 'Pause zwischen den Sätzen in Sekunden' },
                note: { type: 'string', description: 'Kurzer Hinweis oder leerer Text' },
                muscle: { type: 'string', enum: Object.keys(MUSCLES), description: 'Hauptmuskel' },
                equipment: { type: 'string', enum: Object.keys(EQUIPMENT), description: 'Gerät' },
              },
            },
          },
        },
      },
    },
  },
};

export const PROPOSE_PLAN_TOOL = {
  name: 'propose_plan',
  description: 'Zeigt dem Nutzer einen vollständigen Trainingsplan als Karte in der App an; er kann ihn mit einem Tipp als aktiven Plan übernehmen. Immer den kompletten Plan übergeben (alle Trainingstage einer Woche), auch bei Änderungen. Übungsnamen exakt aus der Übungsliste verwenden. sets, repsMin, repsMax und restSec sind ganze Zahlen (restSec in Sekunden); bei Halteübungen (Plank, Seitstütz) sind repsMin und repsMax die Haltedauer in Sekunden (z. B. 30 und 60).',
  strict: true,
  input_schema: PLAN_SCHEMA,
};

// ===========================================================================
// Parser für eingefügte Antworten (robust)
// ===========================================================================

class PlanError extends Error {}

const MSG_NOT_FOUND = 'In der eingefügten Antwort wurde kein Plan gefunden. Bitte die letzte Antwort von Claude komplett kopieren.';
const MSG_TRUNCATED = 'Der Plan ist unvollständig – die Antwort wurde wohl abgeschnitten. Bitte Claudes letzte Antwort komplett kopieren (Kopier-Symbol unter der Antwort).';
const MSG_BROKEN = 'Der Plan in der Antwort ist fehlerhaft formatiert. Bitte Claude: „Gib den Plan bitte nochmal als gültigen JSON-Block aus.“ und füge die neue Antwort ein.';
const MSG_EMPTY_PLAN = 'Der Plan enthält keine Trainingstage mit Übungen. Bitte Claude, den vollständigen Plan als JSON-Block auszugeben.';

const FENCE_RE = /(^|\n)[ \t]*(`{3,}|~{3,})[ \t]*([\w+.-]*)[^\n]*\n([\s\S]*?)(?:(\n[ \t]*\2[ \t]*)(?=\n|$)|$)/g;
const SMART_OPEN = '“”„‟″«»';
const SMART_CLOSE = '”“″‟"»«';

/** Wandelt „JSON-ähnlichen“ Text in gültiges JSON (Kommentare, nachgestellte Kommas, typografische Anführungszeichen …). */
export function repairJson(src) {
  const s = String(src).replace(/[​-‍﻿]/g, '').replace(/ /g, ' ');
  const n = s.length;
  let out = '';
  let i = 0;
  const skipWsComments = (j) => {
    while (j < n) {
      const c = s[j];
      if (c === ' ' || c === '\n' || c === '\r' || c === '\t') { j++; continue; }
      if (c === '/' && s[j + 1] === '/') { while (j < n && s[j] !== '\n') j++; continue; }
      if (c === '/' && s[j + 1] === '*') { const e = s.indexOf('*/', j + 2); j = e < 0 ? n : e + 2; continue; }
      break;
    }
    return j;
  };
  while (i < n) {
    const c = s[i];
    // Zeichenketten
    if (c === '"' || c === "'" || SMART_OPEN.includes(c)) {
      const closers = c === '"' ? '"' : c === "'" ? "'" : SMART_CLOSE;
      let str = '';
      i++;
      while (i < n) {
        const d = s[i];
        if (d === '\\' && i + 1 < n) {
          const e = s[i + 1];
          if (e === "'") str += "'";
          else if ('"\\/bfnrtu'.includes(e)) str += d + e;
          else str += e;
          i += 2;
          continue;
        }
        if (closers.includes(d)) break;
        if (d === '\n') str += '\\n';
        else if (d === '\r') { /* weglassen */ } else if (d === '\t') str += '\\t';
        else if (d === '"') str += '\\"';
        else if (d < ' ') { /* Steuerzeichen weglassen */ } else str += d;
        i++;
      }
      i++; // schließendes Zeichen
      out += '"' + str + '"';
      continue;
    }
    // Kommentare
    if (c === '/' && (s[i + 1] === '/' || s[i + 1] === '*')) { i = skipWsComments(i); out += ' '; continue; }
    if (c === '#' ) { while (i < n && s[i] !== '\n') i++; continue; }
    // Nachgestellte Kommas
    if (c === ',') {
      const j = skipWsComments(i + 1);
      if (j >= n || s[j] === '}' || s[j] === ']') { i++; continue; }
      out += c; i++; continue;
    }
    // Bezeichner: unquotierte Schlüssel, true/false/null (auch Python-Schreibweise)
    if (/[A-Za-z_$À-ɏ]/.test(c)) {
      let j = i;
      while (j < n && /[\w$À-ɏ-]/.test(s[j])) j++;
      const word = s.slice(i, j);
      const k = skipWsComments(j);
      if (s[k] === ':') out += JSON.stringify(word);
      else if (word === 'True' || word === 'true') out += 'true';
      else if (word === 'False' || word === 'false') out += 'false';
      else if (word === 'None' || word === 'null' || word === 'undefined') out += 'null';
      else out += word;
      i = j;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

/** Fehlende Kommas zwischen Zeilen ergänzen (nur auf bereits reparierten Text anwenden: Strings enthalten dort keine Zeilenumbrüche). */
function addMissingCommas(json) {
  return json.replace(/([}\]"]|\d|true|false|null)(\s*\n\s*)(?=["{[])/g, '$1,$2');
}

function tryParseJson(src) {
  const attempts = [];
  attempts.push(() => JSON.parse(src));
  const repaired = repairJson(src);
  attempts.push(() => JSON.parse(repaired));
  attempts.push(() => JSON.parse(addMissingCommas(repaired)));
  const a = repaired.indexOf('{');
  const b = repaired.lastIndexOf('}');
  if (a >= 0 && b > a) {
    const inner = repaired.slice(a, b + 1);
    attempts.push(() => JSON.parse(inner));
    attempts.push(() => JSON.parse(addMissingCommas(inner)));
  }
  let lastErr = null;
  for (const fn of attempts) {
    try { return fn(); } catch (err) { lastErr = err; }
  }
  throw lastErr || new Error('JSON');
}

/** Alle {…}-Bereiche auf oberster Ebene (zeichenkettenbewusst). Nicht geschlossene am Ende → open: true. */
function braceSpans(text) {
  const spans = [];
  let depth = 0, start = -1, inStr = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (c === '\\') { i++; continue; }
      if (c === '"' || c === '\n') inStr = false;
      continue;
    }
    if (c === '"' && depth > 0) { inStr = true; continue; }
    if (c === '{') { if (depth === 0) start = i; depth++; } else if (c === '}' && depth > 0) {
      depth--;
      if (depth === 0) spans.push({ text: text.slice(start, i + 1), start, open: false });
    }
  }
  if (depth > 0 && start >= 0) spans.push({ text: text.slice(start), start, open: true });
  return spans;
}

const DAYS_HINT = /["'“”„]?(days|tage|trainingstage)["'“”„]?\s*[:=]/i;

function candidates(text) {
  const out = [];
  const fences = [];
  FENCE_RE.lastIndex = 0;
  let m;
  while ((m = FENCE_RE.exec(text))) {
    fences.push({ lang: (m[3] || '').toLowerCase(), body: m[4] || '', open: m[5] === undefined });
    if (!m[0].length) FENCE_RE.lastIndex++;
  }
  const jsonFences = fences.filter((f) => f.lang.includes('json')).reverse();
  const otherFences = fences.filter((f) => !f.lang.includes('json') && f.body.includes('{')).reverse();
  for (const f of [...jsonFences, ...otherFences]) out.push({ src: f.body, open: f.open || braceSpans(f.body).some((x) => x.open) });
  const spans = braceSpans(text);
  const withDays = spans.filter((s) => DAYS_HINT.test(s.text)).reverse();
  const rest = spans.filter((s) => !DAYS_HINT.test(s.text)).sort((a, b) => b.text.length - a.text.length);
  for (const s of [...withDays, ...rest].slice(0, 8)) out.push({ src: s.text, open: s.open });
  return out;
}

/**
 * Text (z. B. Claudes komplette Antwort) → { ok: true, plan } | { ok: false, error }.
 * plan = normalisierter Plan (siehe normalizePlan), Übungen noch NICHT zugeordnet.
 */
export function parsePlanText(text) {
  const t = String(text || '').replace(/\r\n?/g, '\n');
  if (!t.trim()) return { ok: false, error: 'Bitte füge zuerst Claudes Antwort ein.', kind: 'empty' };
  const cands = candidates(t);
  if (!cands.length) return { ok: false, error: MSG_NOT_FOUND, kind: 'notfound' };
  let sawBroken = false, sawTruncated = false, sawEmpty = false;
  for (const c of cands) {
    let obj;
    try { obj = tryParseJson(c.src); } catch {
      if (DAYS_HINT.test(c.src)) { if (c.open) sawTruncated = true; else sawBroken = true; }
      continue;
    }
    try {
      return { ok: true, plan: normalizePlan(obj) };
    } catch (err) {
      if (err instanceof PlanError) sawEmpty = sawEmpty || DAYS_HINT.test(c.src);
      else throw err;
    }
  }
  if (sawTruncated) return { ok: false, error: MSG_TRUNCATED, kind: 'truncated' };
  if (sawBroken) return { ok: false, error: MSG_BROKEN, kind: 'broken' };
  if (sawEmpty) return { ok: false, error: MSG_EMPTY_PLAN, kind: 'empty-plan' };
  return { ok: false, error: MSG_NOT_FOUND, kind: 'notfound' };
}

// ---------------------------------------------------------------- Normalisierung

function keyMap(obj) {
  const m = new Map();
  if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
    for (const [k, v] of Object.entries(obj)) {
      const nk = normalize(k).replace(/[^a-z0-9]/g, '');
      if (!m.has(nk)) m.set(nk, v);
    }
  }
  return m;
}
function getField(m, names) {
  for (const n of names) { const v = m.get(n); if (v !== undefined && v !== null && v !== '') return v; }
  return undefined;
}
function textOf(v, max = 2000) {
  if (v == null) return '';
  if (Array.isArray(v)) return v.map((x) => textOf(x, max)).filter(Boolean).join('\n').slice(0, max);
  if (typeof v === 'object') return Object.values(v).map((x) => textOf(x, max)).filter(Boolean).join('\n').slice(0, max);
  return String(v).trim().slice(0, max);
}
function intOf(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return Math.round(v);
  const m = String(v ?? '').replace(',', '.').match(/\d+(?:\.\d+)?/);
  return m ? Math.round(Number(m[0])) : null;
}
function parseRange(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number' && Number.isFinite(v)) return [Math.round(v), Math.round(v)];
  if (Array.isArray(v)) { const a = intOf(v[0]); const b = intOf(v[v.length - 1]); return a ? [a, b || a] : null; }
  const s = String(v);
  const m = s.match(/(\d+)\s*(?:-|–|—|bis|to|\/)\s*(\d+)/i);
  if (m) return [Number(m[1]), Number(m[2])];
  const one = intOf(s);
  return one ? [one, one] : null;
}
function parseRest(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number' && Number.isFinite(v)) return v > 0 && v <= 10 ? Math.round(v * 60) : Math.round(v);
  const s = String(v).toLowerCase().replace(/,/g, '.');
  const mm = s.match(/(\d+):(\d{1,2})/);
  if (mm) return Number(mm[1]) * 60 + Number(mm[2]);
  const nums = (s.match(/\d+(?:\.\d+)?/g) || []).map(Number);
  if (!nums.length) return null;
  const avg = nums.length >= 2 ? (nums[0] + nums[1]) / 2 : nums[0];
  if (/min/.test(s)) return Math.round(avg * 60);
  if (/s(ek|ec)?\b|sekunden|seconds/.test(s)) return Math.round(avg);
  return avg <= 10 ? Math.round(avg * 60) : Math.round(avg);
}

const MUSCLE_SYNONYMS = {
  chest: 'brust', pecs: 'brust', back: 'ruecken', lats: 'ruecken', latissimus: 'ruecken', shoulders: 'schultern', shoulder: 'schultern',
  delts: 'schultern', schulter: 'schultern', biceps: 'bizeps', triceps: 'trizeps', forearms: 'unterarme', unterarm: 'unterarme',
  quads: 'quadrizeps', quadriceps: 'quadrizeps', beine: 'quadrizeps', beinevorne: 'quadrizeps', oberschenkel: 'quadrizeps', legs: 'quadrizeps',
  hamstrings: 'beinbeuger', beinbizeps: 'beinbeuger', glutes: 'gesaess', po: 'gesaess', calves: 'waden', wade: 'waden',
  abs: 'bauch', core: 'bauch', bauchcore: 'bauch', rumpf: 'bauch', neck: 'nacken', traps: 'nacken', trapez: 'nacken',
};
const EQUIP_SYNONYMS = {
  barbell: 'langhantel', dumbbell: 'kurzhantel', dumbbells: 'kurzhantel', kurzhanteln: 'kurzhantel', machine: 'maschine', geraet: 'maschine',
  cable: 'kabel', kabelzug: 'kabel', bodyweight: 'koerpergewicht', eigengewicht: 'koerpergewicht', ezbar: 'sz', ez: 'sz', szstange: 'sz',
  smith: 'multipresse', smithmachine: 'multipresse', widerstandsband: 'band', resistanceband: 'band', bands: 'band',
};
function toKey(v, dict, syn) {
  if (!v) return null;
  const n = normalize(String(v)).replace(/[^a-z]/g, '');
  if (!n) return null;
  if (dict[n]) return n;
  for (const [k, label] of Object.entries(dict)) if (normalize(label).replace(/[^a-z]/g, '') === n) return k;
  return syn[n] || null;
}

const DAY_KEYS = ['days', 'tage', 'trainingstage', 'workouts', 'sessions', 'einheiten', 'trainingdays'];
const EX_KEYS = ['exercises', 'uebungen', 'exerciselist', 'uebungsliste', 'movements', 'liste'];

function unwrapPlan(obj) {
  for (let i = 0; i < 4; i++) {
    if (Array.isArray(obj)) {
      if (!obj.length) return null;
      const m0 = keyMap(obj[0]);
      if (getField(m0, EX_KEYS) !== undefined) return { days: obj };
      obj = obj[obj.length - 1];
      continue;
    }
    if (!obj || typeof obj !== 'object') return null;
    const m = keyMap(obj);
    if (getField(m, DAY_KEYS) !== undefined) return obj;
    const inner = getField(m, ['plan', 'trainingsplan', 'trainingplan', 'workoutplan', 'program', 'programm']);
    if (inner && typeof inner === 'object') { obj = inner; continue; }
    if (getField(m, EX_KEYS) !== undefined) return { days: [obj] };
    return obj;
  }
  return obj;
}

const EX_STRING_RE = /(\d+)\s*[x×]\s*(\d+)(?:\s*[-–]\s*(\d+))?/i;

function normalizeExercise(raw) {
  if (typeof raw === 'string') {
    const m = raw.match(EX_STRING_RE);
    const name = raw.replace(EX_STRING_RE, '').replace(/[:,–-]\s*$/, '').replace(/\s{2,}/g, ' ').trim();
    if (!name) return null;
    return { srcName: name.slice(0, 80), sets: m ? Number(m[1]) : 3, repsMin: m ? Number(m[2]) : 8, repsMax: m ? Number(m[3] || m[2]) : 12, restSec: 90, note: '', muscle: null, equipment: null };
  }
  const m = keyMap(raw);
  const name = textOf(getField(m, ['name', 'exercise', 'uebung', 'exercisename', 'uebungsname', 'title', 'titel']), 80);
  if (!name) return null;
  let repsMin = intOf(getField(m, ['repsmin', 'minreps', 'wdhmin', 'repmin', 'repsfrom']));
  let repsMax = intOf(getField(m, ['repsmax', 'maxreps', 'wdhmax', 'repmax', 'repsto']));
  if (repsMin == null || repsMax == null) {
    const r = parseRange(getField(m, ['reps', 'wiederholungen', 'wdh', 'repetitions', 'reprange', 'repsrange']));
    if (r) { if (repsMin == null) repsMin = r[0]; if (repsMax == null) repsMax = r[1]; }
  }
  if (repsMin == null && repsMax != null) repsMin = repsMax;
  if (repsMax == null && repsMin != null) repsMax = repsMin;
  if (repsMin == null) { repsMin = 8; repsMax = 12; }
  if (repsMin > repsMax) [repsMin, repsMax] = [repsMax, repsMin];
  const sets = intOf(getField(m, ['sets', 'saetze', 'satz', 'arbeitssaetze', 'workingsets']));
  const rest = parseRest(getField(m, ['restsec', 'rest', 'pause', 'pausesec', 'restseconds', 'pausesekunden', 'pauseinsekunden', 'resttime']));
  return {
    srcName: name,
    sets: Math.min(12, Math.max(1, sets || 3)),
    // bis 600: bei Halteübungen sind es Sekunden – resolvePlan begrenzt je nach Übung
    repsMin: Math.min(600, Math.max(1, repsMin)),
    repsMax: Math.min(600, Math.max(1, repsMax)),
    restSec: Math.min(600, Math.max(15, Math.round((rest || 90) / 5) * 5)),
    note: textOf(getField(m, ['note', 'notes', 'hinweis', 'notiz', 'tipp', 'cue', 'kommentar', 'comment']), 300),
    muscle: toKey(getField(m, ['muscle', 'muskel', 'muskelgruppe', 'musclegroup', 'primarymuscle']), MUSCLES, MUSCLE_SYNONYMS),
    equipment: toKey(getField(m, ['equipment', 'geraet', 'ausstattung', 'equip']), EQUIPMENT, EQUIP_SYNONYMS),
  };
}

/** Rohes Objekt (JSON/Tool-Input) → { name, description, progression, notes, days:[{ name, focus, exercises:[…] }] }. */
export function normalizePlan(raw) {
  const obj = unwrapPlan(raw);
  if (!obj || typeof obj !== 'object') throw new PlanError(MSG_NOT_FOUND);
  const m = keyMap(obj);
  let daysRaw = getField(m, DAY_KEYS);
  let dayEntries;
  if (Array.isArray(daysRaw)) dayEntries = daysRaw.map((d) => [null, d]);
  else if (daysRaw && typeof daysRaw === 'object') dayEntries = Object.entries(daysRaw);
  else throw new PlanError(MSG_NOT_FOUND);
  const days = [];
  for (const [key, d] of dayEntries.slice(0, 7)) {
    let dm, exRaw;
    if (Array.isArray(d)) { dm = new Map(); exRaw = d; } else { dm = keyMap(d); exRaw = getField(dm, EX_KEYS); }
    const exercises = (Array.isArray(exRaw) ? exRaw : []).map(normalizeExercise).filter(Boolean).slice(0, 15);
    if (!exercises.length) continue;
    days.push({
      name: textOf(getField(dm, ['name', 'title', 'titel', 'tag', 'day', 'dayname', 'bezeichnung']), 60) || (key && !/^\d+$/.test(key) ? String(key).slice(0, 60) : `Tag ${days.length + 1}`),
      focus: textOf(getField(dm, ['focus', 'fokus', 'schwerpunkt', 'muskelgruppen', 'muscles']), 120),
      exercises,
    });
  }
  if (!days.length) throw new PlanError(MSG_EMPTY_PLAN);
  return {
    name: textOf(getField(m, ['name', 'planname', 'title', 'titel', 'bezeichnung']), 80) || 'Plan von Claude',
    description: textOf(getField(m, ['description', 'beschreibung', 'summary', 'zusammenfassung']), 600),
    progression: textOf(getField(m, ['progression', 'progressionsplan', 'steigerung', 'progressionmodel'])),
    notes: textOf(getField(m, ['notes', 'hinweise', 'notizen', 'tipps', 'note', 'hinweis'])),
    days,
  };
}

// ===========================================================================
// Übungen zuordnen (genauer als matchExerciseByName: bewertet Treffer statt „erster alphabetischer“)
// ===========================================================================

const STOP = new Set(['mit', 'am', 'an', 'der', 'die', 'das', 'den', 'dem', 'im', 'in', 'auf', 'und', 'oder', 'fuer', 'von', 'zum', 'zur', 'ein', 'eine', 'the', 'with', 'on', 'a', 'of']);
function tokens(s) { return normalize(s).replace(/[^a-z0-9]+/g, ' ').split(' ').filter((t) => t && !STOP.has(t)); }
function compact(s) { return normalize(s).replace(/[^a-z0-9]/g, ''); }
/** 0 = gleich, 1 = Wortstamm/Zusammensetzung, -1 = kein Treffer */
function tokMatch(q, c) {
  if (q === c) return 0;
  if (q.length >= 5 && c.length >= 5 && (q.startsWith(c) || c.startsWith(q))) return 1;
  if (q.length >= 5 && c.endsWith(q)) return 1;
  return -1;
}

function buildIndex() {
  const order = new Map(EXERCISES.map((e, i) => [e.id, i]));
  return allExercises().map((ex) => ({
    ex,
    order: order.has(ex.id) ? order.get(ex.id) : 500,
    names: [ex.name, ...(ex.aliases || [])].map((n) => ({
      compact: compact(n), base: compact(n.replace(/\([^)]*\)/g, '')), tokens: tokens(n),
    })),
  }));
}

function rankHits(list, hint) {
  const pen = (e) => (hint.equipment && e.ex.equipment !== hint.equipment ? 1.5 : 0) + (hint.muscle && e.ex.muscle !== hint.muscle ? 1 : 0);
  return list.map((x) => ({ ...x, score: (x.score || 0) + pen(x.e) }))
    .sort((a, b) => a.score - b.score || a.e.order - b.e.order)[0];
}

/** Übungs-ID zu einem Namen oder null. hint = { equipment, muscle } aus dem Plan. */
export function matchExercise(name, hint = {}, index = buildIndex()) {
  const q = compact(name);
  if (!q) return null;
  // 1) exakter Name oder Alias
  let hits = index.filter((e) => e.names.some((n) => n.compact === q)).map((e) => ({ e, score: 0 }));
  if (hits.length) return rankHits(hits, hint).e.ex.id;
  // 2) gleicher Grundname ohne Klammerzusatz („Kniebeuge“ → „Kniebeuge (Langhantel)“)
  const qBase = compact(String(name).replace(/\([^)]*\)/g, ''));
  if (qBase) {
    hits = index.filter((e) => e.names.some((n) => n.base === qBase)).map((e) => ({ e, score: 0 }));
    if (hits.length) return rankHits(hits, hint).e.ex.id;
  }
  // 3) alle Wörter enthalten; weniger Zusatzwörter = besser
  const qt = tokens(name);
  if (qt.length) {
    hits = [];
    for (const e of index) {
      let best = Infinity;
      for (const n of e.names) {
        let fuzzy = 0, ok = true;
        for (const t of qt) {
          let bestT = -1;
          for (const c of n.tokens) { const r = tokMatch(t, c); if (r >= 0 && (bestT < 0 || r < bestT)) bestT = r; }
          if (bestT < 0) { ok = false; break; }
          fuzzy += bestT;
        }
        if (!ok) continue;
        const extra = n.tokens.filter((c) => !qt.some((t) => tokMatch(t, c) >= 0)).length;
        best = Math.min(best, extra + fuzzy * 0.3);
      }
      if (best < Infinity) hits.push({ e, score: best });
    }
    if (hits.length) return rankHits(hits, hint).e.ex.id;
  }
  // 4) Fallback der Basisbibliothek
  return matchExerciseByName(name);
}

/**
 * Wiederholungsbereich passend zur Übung. Halteübungen zählen Sekunden: Ältere Antworten (oder Claude-App-Pläne)
 * schicken dort oft 1 Wdh. mit der Dauer im Hinweis („30–45 Sekunden halten“) – dann die Dauer übernehmen.
 */
function targetReps(e, timed) {
  let lo = e.repsMin, hi = e.repsMax;
  if (timed) {
    if (hi < 10) {
      const m = String(e.note || '').match(/(\d+)\s*(?:(?:-|–|—|bis)\s*(\d+)\s*)?(?:sekunden|sek|sec|s)(?![a-zäöüß])/i);
      const mm = !m && String(e.note || '').match(/(\d+)\s*(?:(?:-|–|—|bis)\s*(\d+)\s*)?min/i);
      if (m) { lo = Number(m[1]); hi = Number(m[2] || m[1]); }
      else if (mm) { lo = Number(mm[1]) * 60; hi = Number(mm[2] || mm[1]) * 60; }
      else { lo = 30; hi = 60; }
    }
    lo = Math.min(600, Math.max(5, lo)); hi = Math.min(600, Math.max(lo, hi));
  } else {
    lo = Math.min(100, lo); hi = Math.min(100, hi);
  }
  return { repsMin: lo, repsMax: Math.max(lo, hi) };
}

/** Ordnet allen Übungen IDs zu. overrides: { 'tag.übung': { id } | { remove: true } }. */
export function resolvePlan(plan, overrides = {}) {
  const index = buildIndex();
  const days = plan.days.map((d, di) => ({
    ...d,
    exercises: d.exercises.map((e, ei) => {
      const key = `${di}.${ei}`;
      const ov = overrides[key];
      if (ov && ov.remove) return { ...e, key, removed: true };
      let exerciseId = ov && ov.id && !getExercise(ov.id).missing ? ov.id : null;
      const replaced = !!exerciseId;
      if (!exerciseId) exerciseId = matchExercise(e.srcName, e, index);
      const known = exerciseId ? getExercise(exerciseId) : null;
      return {
        ...e,
        ...targetReps(e, known && !known.missing && known.timed),
        key,
        exerciseId: known && !known.missing ? exerciseId : null,
        name: known && !known.missing ? known.name : e.srcName,
        muscleKey: known && !known.missing ? known.muscle : (e.muscle || guessMuscle(e.srcName)),
        unknown: !(known && !known.missing),
        replaced,
        renamed: !!(known && !known.missing && compact(known.name) !== compact(e.srcName)),
      };
    }),
  }));
  return { ...plan, days };
}

const MUSCLE_GUESS = [
  [/curl|bizeps/, 'bizeps'], [/trizeps|dips|pushdown|french|skull/, 'trizeps'], [/wade|calf/, 'waden'],
  [/bauch|crunch|plank|core|sit.?up|leg.?raise/, 'bauch'], [/hip.?thrust|glute|gesaess|abdukt|kickback/, 'gesaess'],
  [/beinbeuger|leg.?curl|rumaen|rdl|nordic/, 'beinbeuger'], [/kniebeuge|squat|beinpresse|ausfall|lunge|beinstreck|step/, 'quadrizeps'],
  [/schulter|seitheb|lateral|overhead|militar|face.?pull|reverse/, 'schultern'], [/ruder|row|zug|pull|klimm|lat/, 'ruecken'],
  [/bank|brust|press|flie|fly|butterfly|liegestuetz|push/, 'brust'], [/shrug|nacken/, 'nacken'], [/unterarm|handgelenk|farmer/, 'unterarme'],
];
function guessMuscle(name) {
  const n = normalize(name);
  for (const [re, m] of MUSCLE_GUESS) if (re.test(n)) return m;
  return 'bauch';
}
function guessEquipment(name, fallback) {
  const n = normalize(name);
  if (/kurzhantel|dumbbell/.test(n)) return 'kurzhantel';
  if (/sz.?stange|ez/.test(n)) return 'sz';
  if (/langhantel|barbell/.test(n)) return 'langhantel';
  if (/kabel|cable/.test(n)) return 'kabel';
  if (/multipresse|smith/.test(n)) return 'multipresse';
  if (/maschine|machine|presse/.test(n)) return 'maschine';
  if (/kettlebell/.test(n)) return 'kettlebell';
  if (/band/.test(n)) return 'band';
  return fallback;
}

/** Legt unbekannte Übungen an (erst jetzt!) und speichert den Plan als aktiven Plan. */
function materializePlan(resolved, { name } = {}) {
  const draftEq = readDraft().equipment;
  const fallbackEq = draftEq === 'koerpergewicht' ? 'koerpergewicht' : draftEq === 'zuhause' ? 'kurzhantel' : 'maschine';
  const created = new Map();
  const days = resolved.days.map((d) => ({
    name: d.name,
    focus: d.focus || '',
    exercises: d.exercises.filter((e) => !e.removed).map((e) => {
      let id = e.exerciseId;
      if (!id) {
        const key = compact(e.srcName);
        id = created.get(key) || null;
        if (!id) {
          const equipment = e.equipment || guessEquipment(e.srcName, fallbackEq);
          const isIso = /curl|heben|raise|fly|flie|strecker|beuger|kickback|crunch|plank|seit|wade/.test(normalize(e.srcName));
          id = createCustomExercise({
            name: e.srcName.slice(0, 60), muscle: e.muscle || guessMuscle(e.srcName), equipment,
            kind: isIso ? 'isolation' : 'compound', bw: equipment === 'koerpergewicht',
          });
          created.set(key, id);
        }
      }
      return { exerciseId: id, sets: e.sets, repsMin: e.repsMin, repsMax: e.repsMax, restSec: e.restSec, note: e.note || '' };
    }),
  })).filter((d) => d.exercises.length);
  return savePlan({
    name: (name || resolved.name || 'Plan von Claude').trim().slice(0, 80),
    description: resolved.description || '',
    progression: resolved.progression || '',
    notes: resolved.notes || '',
    source: 'claude',
    days,
  }, { activate: true });
}

// ===========================================================================
// Zwischenablage & Claude öffnen
// ===========================================================================

function execCopy(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px;pointer-events:none;';
  document.body.appendChild(ta);
  const active = document.activeElement;
  let ok = false;
  try {
    ta.focus({ preventScroll: true });
    ta.select();
    ta.setSelectionRange(0, text.length);
    ok = document.execCommand('copy');
  } catch { ok = false; }
  ta.remove();
  try { if (active && active.focus) active.focus({ preventScroll: true }); } catch { /* egal */ }
  return ok;
}

/** Kopiert Text. Synchroner Versuch zuerst (innerhalb der Tipp-Geste), dann Clipboard-API. Promise<boolean>. */
function copyText(text) {
  const syncOk = execCopy(text);
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(text).then(() => true, () => syncOk);
  }
  return Promise.resolve(syncOk);
}

/** Gespeicherte Links (Entwurf, Sicherung) nur verwenden, wenn sie wirklich zu claude.ai führen. */
function safeClaudeUrl(url) {
  return typeof url === 'string' && url.startsWith(CLAUDE_NEW) ? url : null;
}

function claudeUrl(prompt) {
  const url = `${CLAUDE_NEW}?q=${encodeURIComponent(prompt)}`;
  return url.length > MAX_URL_LENGTH ? CLAUDE_NEW : url;
}

function openClaude(url) {
  try { window.open(safeClaudeUrl(url) || CLAUDE_NEW, '_blank', 'noopener,noreferrer'); } catch { /* Link auf der nächsten Seite */ }
}

function relTime(ts) {
  const min = Math.round((Date.now() - ts) / 60000);
  if (min < 1) return 'gerade eben';
  if (min < 60) return `vor ${min} Min.`;
  const hrs = Math.round(min / 60);
  if (hrs < 24) return `vor ${hrs} Std.`;
  const day = formatRelativeDay(ts);
  return day === 'Gestern' ? 'gestern' : `am ${day}`;
}

// ===========================================================================
// Router
// ===========================================================================

export function render(root, ctx) {
  const sub = ctx.parts[1] || '';
  root.classList.add('co-page');
  if (sub === 'claude') return renderHandoff(root, ctx);
  if (sub === 'preview') return renderPreview(root, ctx);
  if (sub === 'chat') return renderChat(root, ctx);
  if (sub) { navigate(ROUTE, { replace: true }); return null; }
  return renderForm(root, ctx);
}

// ===========================================================================
// Seite 1: Fragebogen
// ===========================================================================

function renderForm(root) {
  const draft = readDraft();
  let saveTimer = null;
  const save = () => {
    clearTimeout(saveTimer); saveTimer = null;
    const cur = readDraft();
    for (const k of ANSWER_KEYS) cur[k] = draft[k];
    store.setMeta('coachDraft', deepClone(cur));
  };
  const change = (patch, immediate = true) => {
    Object.assign(draft, patch);
    if (immediate) save();
    else { clearTimeout(saveTimer); saveTimer = setTimeout(save, 400); }
  };

  // Ziel
  const goals = h('div.co-goals', { role: 'radiogroup', 'aria-label': 'Ziel' });
  const drawGoals = () => mount(goals, GOAL_OPTS.map((o) => {
    const on = draft.goal === o.key;
    return h('button.co-goal' + (on ? '.selected' : ''), {
      type: 'button', role: 'radio', 'aria-checked': on ? 'true' : 'false',
      onclick: () => { if (draft.goal !== o.key) { change({ goal: o.key }); drawGoals(); } },
    },
    h('span.co-goal-icon', { style: `--c:${o.color}` }, cicon(o.icon, { size: 20, stroke: 2.2 })),
    h('span.co-goal-label', o.label),
    h('span.co-goal-check', icon('check', { size: 13, stroke: 3.2 })));
  }));
  drawGoals();

  // Umfang
  const daysValue = h('span.co-field-value');
  const minValue = h('span.co-field-value');
  const updateValues = () => {
    daysValue.textContent = `${draft.days} Tage`;
    minValue.textContent = `${draft.minutes} Min.`;
  };
  updateValues();

  // Erfahrung
  const expHint = h('p.co-field-hint');
  const updateExpHint = () => { expHint.textContent = (EXPERIENCE_OPTS.find((e) => e.value === draft.experience) || EXPERIENCE_OPTS[0]).hint; };
  updateExpHint();

  // Ausstattung
  const equip = h('div.list-group.co-equip', { role: 'radiogroup', 'aria-label': 'Ausstattung' });
  const drawEquip = () => mount(equip, EQUIP_OPTS.map((o) => {
    const on = draft.equipment === o.value;
    return h('button.list-row.co-equip-row' + (on ? '.selected' : ''), {
      type: 'button', role: 'radio', 'aria-checked': on ? 'true' : 'false',
      onclick: () => { if (draft.equipment !== o.value) { change({ equipment: o.value }); drawEquip(); } },
    },
    h('span.list-row-icon', { style: `--icon-bg:${o.color}` }, cicon(o.icon, { size: 18, stroke: 2.2 })),
    h('span.list-row-main', h('span.list-row-title', o.title), h('span.list-row-subtitle', o.sub)),
    h('span.co-radio', icon('check', { size: 14, stroke: 3.2 })));
  }));
  drawEquip();

  // Freitexte
  const limits = h('textarea.input.co-textarea', {
    rows: 2, placeholder: 'z. B. Schulter rechts zwickt bei Überkopfdrücken, Bandscheibenvorfall vor 2 Jahren …',
    oninput: (e) => change({ limitations: e.target.value }, false), onblur: () => save(),
  });
  limits.value = draft.limitations;
  const wishes = h('textarea.input.co-textarea', {
    rows: 2, placeholder: 'z. B. mehr Schultern, kein Kreuzheben, Bauch an jedem Tag …',
    oninput: (e) => change({ wishes: e.target.value }, false), onblur: () => save(),
  });
  wishes.value = draft.wishes;
  for (const ta of [limits, wishes]) {
    const fit = () => { ta.style.height = 'auto'; ta.style.height = `${Math.min(220, Math.max(76, ta.scrollHeight + 2))}px`; };
    ta.addEventListener('input', fit);
    requestAnimationFrame(fit);
  }

  // Trainingsdaten
  const recentCount = workoutsSorted().filter((w) => w.startedAt >= Date.now() - WINDOW_DAYS * DAY_MS).length;
  const active = getActivePlan();
  const dataParts = [];
  if (recentCount) dataParts.push(`${recentCount} ${recentCount === 1 ? 'Training' : 'Trainings'}`);
  if (active) dataParts.push('aktueller Plan');
  if (recentCount) dataParts.push('deine Leistungen');
  const dataSub = dataParts.length
    ? `Letzte 8 Wochen: ${dataParts.slice(0, -1).join(', ')}${dataParts.length > 1 ? ' und ' : ''}${dataParts[dataParts.length - 1]} – damit Claude an deinen Stand anknüpft`
    : 'Noch keine Trainings erfasst – später kannst du sie mitschicken';

  const handoff = draft.handoff;
  const showResume = handoff && handoff.at && Date.now() - handoff.at < 14 * DAY_MS;
  const chat = hasApiKey() ? loadChat() : null;
  const showChatResume = chat && (chat.messages.length || chat.pending);

  mount(root,
    header({ title: 'Claude-Trainer', subtitle: 'Dein Plan – zugeschnitten auf dich.', back: '#/plans', backLabel: 'Pläne' }),

    h('section.hero-card.ai.co-hero',
      h('span.co-hero-deco', cicon('star', { size: 120, stroke: 1.2 })),
      h('div.co-hero-top', h('span.co-hero-icon', icon('sparkles', { size: 20 })), h('span.co-hero-eyebrow', 'So funktioniert’s')),
      h('ol.co-hero-steps',
        h('li', h('span.co-hero-num', '1'), 'Ein paar Fragen beantworten'),
        h('li', h('span.co-hero-num', '2'), 'Mit Claude besprechen'),
        h('li', h('span.co-hero-num', '3'), 'Plan mit einem Tipp übernehmen')),
      h('p.co-hero-foot', icon('check', { size: 15, stroke: 2.8 }), 'Kostenlos mit deinem Claude-Konto – kein API-Schlüssel nötig.')),

    showResume ? h('button.card.co-resume', { type: 'button', onclick: () => navigate(ROUTE + '/claude') },
      h('span.co-resume-icon', icon('paste', { size: 20 })),
      h('span.co-resume-main',
        h('strong', draft.pasted ? 'Weiter mit deinem Plan' : 'Antwort von Claude einfügen'),
        h('span', `Du hast Claude ${relTime(handoff.at)} gefragt – mach hier weiter.`)),
      icon('chevronRight', { size: 18, cls: 'co-chev' })) : null,

    showChatResume ? h('button.card.co-resume', { type: 'button', onclick: () => navigate(ROUTE + '/chat') },
      h('span.co-resume-icon', icon('chat', { size: 20 })),
      h('span.co-resume-main', h('strong', 'Gespräch fortsetzen'), h('span', 'Dein Chat mit Claude ist gespeichert.')),
      icon('chevronRight', { size: 18, cls: 'co-chev' })) : null,

    section('Dein Ziel', goals),

    section('Umfang',
      h('div.card.co-fields',
        h('div.co-field',
          h('div.co-field-head', h('span.co-field-label', 'Trainingstage pro Woche'), daysValue),
          segmented({ options: DAY_OPTS.map((d) => ({ value: d, label: String(d) })), value: draft.days, onchange: (v) => { change({ days: v }); updateValues(); } })),
        h('div.co-field',
          h('div.co-field-head', h('span.co-field-label', 'Zeit pro Training'), minValue),
          segmented({ options: MIN_OPTS.map((m) => ({ value: m, label: String(m) })), value: draft.minutes, onchange: (v) => { change({ minutes: v }); updateValues(); } }),
          h('p.co-field-hint', 'Minuten, inklusive Aufwärmen')))),

    section('Erfahrung',
      h('div.card.co-fields',
        h('div.co-field',
          segmented({ options: EXPERIENCE_OPTS.map((e) => ({ value: e.value, label: e.label })), value: draft.experience, onchange: (v) => { change({ experience: v }); updateExpHint(); } }),
          expHint))),

    section('Ausstattung', equip),

    section('Beschwerden & Verletzungen', limits, h('p.caption', 'Leer lassen, wenn alles in Ordnung ist. Claude passt die Übungen daran an.')),

    section('Wünsche & Schwerpunkte', wishes),

    h('div.list-group.co-options',
      h('label.list-row.co-toggle-row',
        h('span.list-row-icon', { style: '--icon-bg:var(--ai)' }, icon('chart', { size: 18, stroke: 2.2 })),
        h('span.list-row-main', h('span.list-row-title', 'Trainingsdaten mitschicken'), h('span.list-row-subtitle', dataSub)),
        toggle({ checked: draft.includeData, label: 'Trainingsdaten mitschicken', onchange: (v) => change({ includeData: v }) })),
      h('button.list-row', { type: 'button', onclick: () => { save(); showPromptSheet(readDraft()); } },
        h('span.list-row-icon', { style: '--icon-bg:#8e8e93' }, cicon('shield', { size: 18, stroke: 2.2 })),
        h('span.list-row-main', h('span.list-row-title', 'Was wird gesendet?'), h('span.list-row-subtitle', 'Deine komplette Anfrage ansehen')),
        icon('chevronRight', { size: 18, cls: 'list-row-chevron' }))),

    h('div.co-cta',
      h('button.btn.btn-ai.btn-large.btn-block.co-cta-main', { type: 'button', onclick: () => { save(); startHandoff(); } },
        icon('sparkles', { size: 22 }), 'Mit Claude planen'),
      h('p.co-cta-caption', 'Kopiert deine Anfrage und öffnet Claude. Danach fügst du Claudes Antwort hier ein.'),
      hasApiKey()
        ? [
            h('button.btn.btn-ai-tinted.btn-block.co-cta-chat', { type: 'button', onclick: () => { save(); startChatFromForm(); } },
              icon('chat', { size: 20 }), 'Direkt hier mit Claude chatten'),
            h('p.co-cta-caption', 'Über deinen API-Schlüssel – meist nur wenige Cent pro Plan.'),
          ]
        : h('button.co-keyhint', { type: 'button', onclick: () => navigate('#/profile/claude') },
            h('span.co-keyhint-icon', icon('key', { size: 17, stroke: 2.2 })),
            h('span.co-keyhint-main', h('strong', 'Optional: direkt in der App chatten'), h('span', 'Mit eigenem API-Schlüssel – im Profil hinterlegen')),
            icon('chevronRight', { size: 18, cls: 'co-chev' }))),
  );

  return () => { if (saveTimer) save(); };
}

function startHandoff() {
  const d = readDraft();
  const prompt = buildClaudePrompt(d);
  const url = claudeUrl(prompt);
  // Kopieren und Öffnen müssen innerhalb der Tipp-Geste passieren (iOS).
  const copied = copyText(prompt);
  openClaude(url);
  const at = Date.now();
  patchDraft({ handoff: { at, prompt, url, copied: null } });
  copied.then((ok) => {
    const cur = readDraft();
    if (cur.handoff && cur.handoff.at === at) patchDraft({ handoff: { ...cur.handoff, copied: ok } });
  });
  navigate(ROUTE + '/claude');
}

function showPromptSheet(d) {
  const prompt = buildClaudePrompt(d);
  const s = sheet({
    title: 'Deine Anfrage an Claude',
    full: true,
    content: h('div.co-promptview',
      h('p.co-promptview-intro', d.includeData
        ? 'Das bekommt Claude von dir – inklusive einer Zusammenfassung deiner Trainingsdaten. Dein Name wird nicht übertragen.'
        : 'Das bekommt Claude von dir. Trainingsdaten sind ausgeschaltet; dein Name wird nicht übertragen.'),
      h('pre.co-promptview-text', prompt)),
    actions: [
      h('button.btn.btn-secondary', { type: 'button', onclick: () => s.close() }, 'Schließen'),
      h('button.btn.btn-ai-tinted', {
        type: 'button',
        onclick: () => copyText(prompt).then((ok) => toast(ok ? 'Anfrage kopiert' : 'Kopieren hat nicht geklappt', { type: ok ? 'success' : 'error' })),
      }, icon('copy', { size: 18 }), 'Kopieren'),
    ],
  });
}

// ===========================================================================
// Seite 2 (Modus A): Anleitung + Antwort einfügen
// ===========================================================================

function renderHandoff(root) {
  let draft = readDraft();
  const promptText = () => (draft.handoff && draft.handoff.prompt) || buildClaudePrompt(draft);
  const urlText = () => safeClaudeUrl(draft.handoff && draft.handoff.url) || claudeUrl(promptText());
  let disposed = false;

  const offDraft = store.on('meta:coachDraft', () => {
    if (disposed) return;
    const fresh = readDraft();
    const copyChanged = JSON.stringify(fresh.handoff) !== JSON.stringify(draft.handoff);
    draft = fresh;
    if (copyChanged) drawSteps();
  });

  const doCopy = () => copyText(promptText()).then((ok) => {
    const cur = readDraft();
    patchDraft({ handoff: { ...(cur.handoff || { at: Date.now(), prompt: promptText(), url: urlText() }), copied: ok } });
    toast(ok ? 'Anfrage kopiert' : 'Kopieren hat nicht geklappt – markiere den Text und kopiere ihn manuell.', { type: ok ? 'success' : 'error' });
  });

  const steps = h('ol.card.co-steps');
  function step(n, { done = false, title, text, action, extra }) {
    return h('li.co-step' + (done ? '.done' : ''),
      h('span.co-step-num', done ? icon('check', { size: 15, stroke: 3.2 }) : String(n)),
      h('div.co-step-main',
        h('strong.co-step-title', title),
        text ? h('p.co-step-text', text) : null,
        action ? h('div.co-step-action', action) : null,
        extra || null));
  }
  function drawSteps() {
    const ho = draft.handoff;
    const copied = !!(ho && ho.copied === true);
    const failed = !!(ho && ho.copied === false);
    const viaUrl = !!(ho && safeClaudeUrl(ho.url) && ho.url.includes('?q='));
    mount(steps,
      step(1, {
        done: copied,
        title: copied ? 'Anfrage kopiert' : 'Anfrage kopieren',
        text: copied ? 'Deine Angaben und Trainingsdaten liegen in der Zwischenablage.'
          : failed ? 'Automatisches Kopieren hat nicht geklappt. Tippe auf „Kopieren“ oder markiere den Text unten.'
            : 'Kopiere deine Anfrage für Claude.',
        action: h('button.btn.btn-small.btn-secondary', { type: 'button', onclick: doCopy }, icon('copy', { size: 16 }), copied ? 'Nochmal kopieren' : 'Kopieren'),
        extra: failed ? h('textarea.input.co-prompt-box', { readOnly: true, rows: 5, value: promptText(), onfocus: (e) => e.target.select() }) : null,
      }),
      step(2, {
        title: 'In Claude einfügen & absenden',
        text: viaUrl
          ? 'Claude ist geöffnet und deine Anfrage steht meist schon im Textfeld. Falls nicht: ins Feld tippen → „Einsetzen“. Beantworte Claudes Rückfragen, bis der Plan kommt.'
          : 'Tippe in Claude ins Textfeld, wähle „Einsetzen“ und sende ab. Beantworte Claudes Rückfragen, bis der Plan kommt.',
        action: h('a.btn.btn-small.btn-ai', {
          href: urlText(), target: '_blank', rel: 'noopener noreferrer',
          onclick: () => { copyText(promptText()).then((ok) => { if (ok) { const cur = readDraft(); if (cur.handoff) patchDraft({ handoff: { ...cur.handoff, copied: true } }); } }); },
        }, cicon('external', { size: 16 }), 'Claude öffnen'),
      }),
      step(3, {
        title: 'Claudes Antwort kopieren',
        text: h('span', 'Unter Claudes letzter Antwort (mit dem Plan) auf ', h('span.co-inline-icon', icon('copy', { size: 14 })), ' „Kopieren“ tippen.'),
      }),
      step(4, {
        title: 'Hier einfügen',
        text: 'KraftLog erkennt den Plan automatisch – auch wenn Text drumherum steht.',
      }),
    );
  }
  drawSteps();

  // Einfügen
  const ta = h('textarea.input.co-paste-input', {
    placeholder: 'Claudes Antwort hier einfügen …', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', autocorrect: 'off',
    'aria-label': 'Claudes Antwort',
  });
  ta.value = draft.pasted;
  const status = h('div.co-paste-status', { role: 'status', 'aria-live': 'polite' });
  const clearBtn = h('button.co-paste-clear', { type: 'button', onclick: () => { ta.value = ''; onText(); ta.focus(); } }, 'Leeren');
  const showBtn = h('button.btn.btn-primary.btn-block.btn-large', { type: 'button', onclick: () => openPreview() }, 'Plan ansehen', icon('chevronRight', { size: 18, stroke: 2.4 }));

  let parseTimer = null;
  let lastResult = null;
  function setStatus(res, { quiet = false } = {}) {
    lastResult = res;
    if (!res || res.kind === 'empty') { mount(status); status.className = 'co-paste-status'; return; }
    if (res.ok) {
      const p = res.plan;
      const n = p.days.reduce((a, d) => a + d.exercises.length, 0);
      status.className = 'co-paste-status ok';
      mount(status, icon('check', { size: 16, stroke: 3 }), h('span', h('strong', 'Plan erkannt: '), `„${p.name}“ · ${p.days.length} ${p.days.length === 1 ? 'Tag' : 'Tage'} · ${n} Übungen`));
      return;
    }
    if (quiet) { mount(status); status.className = 'co-paste-status'; return; }
    status.className = 'co-paste-status err';
    mount(status, cicon('alert', { size: 17, stroke: 2.2 }), h('span',
      res.error,
      res.kind === 'notfound' ? h('span.co-paste-tip', 'Hat Claude noch Rückfragen gestellt? Beantworte sie in Claude – erst die Antwort mit dem Plan einfügen.') : null));
  }
  function updateButtons() {
    const has = !!ta.value.trim();
    showBtn.disabled = !has;
    clearBtn.hidden = !has;
  }
  function persist() {
    const cur = readDraft();
    if (cur.pasted !== ta.value) patchDraft({ pasted: ta.value, overrides: {}, planName: '' });
  }
  function onText() {
    updateButtons();
    clearTimeout(parseTimer);
    parseTimer = setTimeout(() => { persist(); setStatus(parsePlanText(ta.value)); }, 350);
  }
  ta.addEventListener('input', onText);

  function openPreview() {
    clearTimeout(parseTimer);
    persist();
    const res = parsePlanText(ta.value);
    setStatus(res);
    if (res.ok) navigate(ROUTE + '/preview');
    else { status.classList.remove('shake'); void status.offsetWidth; status.classList.add('shake'); }
  }

  async function pasteFromClipboard() {
    const fallback = (msg) => {
      ta.focus();
      toast(msg || 'Kein Zugriff auf die Zwischenablage – tippe ins Feld und wähle „Einsetzen“.', { duration: 4200 });
    };
    if (!navigator.clipboard || !navigator.clipboard.readText) { fallback(); return; }
    let text;
    try { text = await navigator.clipboard.readText(); } catch { fallback(); return; }
    if (disposed) return;
    if (!text || !text.trim()) { toast('Die Zwischenablage ist leer. Kopiere zuerst Claudes Antwort.', { type: 'error' }); return; }
    ta.value = text;
    updateButtons();
    persist();
    const res = parsePlanText(text);
    setStatus(res);
    if (res.ok) { toast('Plan erkannt', { type: 'success' }); navigate(ROUTE + '/preview'); }
  }

  updateButtons();
  if (draft.pasted) setStatus(parsePlanText(draft.pasted), { quiet: false });

  mount(root,
    header({ title: 'Mit Claude planen', subtitle: 'Vier kurze Schritte – danach landet dein Plan direkt hier.', back: ROUTE, backLabel: 'Fragebogen' }),
    steps,
    section('Claudes Antwort',
      h('div.card.co-paste',
        h('button.btn.btn-ai.btn-block.co-paste-btn', { type: 'button', onclick: pasteFromClipboard }, icon('paste', { size: 21 }), 'Aus Zwischenablage einfügen'),
        h('div.co-or', h('span', 'oder hier einfügen'), clearBtn),
        ta,
        status,
        showBtn)),
    h('p.caption.center.co-foot', 'Kein Plan in Claudes Antwort? Bitte Claude: „Gib mir den Plan bitte als JSON-Block für meine App aus.“'),
  );

  return () => { disposed = true; offDraft(); if (parseTimer) { clearTimeout(parseTimer); persist(); } };
}

// ===========================================================================
// Plan-Vorschau (gemeinsam für Modus A und B)
// ===========================================================================

function estimateMinutes(day) {
  const ex = day.exercises.filter((e) => !e.removed);
  if (!ex.length) return 0;
  let sec = 6 * 60;
  for (const e of ex) sec += e.sets * (45 + e.restSec);
  return Math.max(5, Math.round(sec / 300) * 5);
}

function planStats(resolved) {
  const days = resolved.days.map((d) => ({ ...d, exercises: d.exercises.filter((e) => !e.removed) })).filter((d) => d.exercises.length);
  const exercises = days.reduce((a, d) => a + d.exercises.length, 0);
  const minutes = days.length ? Math.round(days.reduce((a, d) => a + estimateMinutes(d), 0) / days.length / 5) * 5 : 0;
  const unknown = new Set();
  for (const d of days) for (const e of d.exercises) if (e.unknown) unknown.add(compact(e.srcName));
  return { days: days.length, exercises, minutes, unknown: unknown.size };
}

function restLabel(sec) { return `${formatDuration(sec)} Pause`; }

function exerciseRow(e, { onTap } = {}) {
  const color = MUSCLE_COLORS[e.muscleKey] || 'var(--ai)';
  const tag = onTap ? 'button' : 'div';
  return h(`${tag}.co-ex${e.unknown ? '.unknown' : ''}`, onTap ? { type: 'button', onclick: () => onTap(e), 'aria-label': `${e.name} ändern` } : {},
    h('span.co-ex-dot', { style: `--dot:${color}` }),
    h('span.co-ex-main',
      h('span.co-ex-name', e.name),
      h('span.co-ex-meta', `${formatSetsReps(e)} · ${restLabel(e.restSec)}`),
      e.note ? h('span.co-ex-note', e.note) : null,
      e.unknown ? h('span.co-ex-flag', h('span.co-ex-flag-badge', 'Neu'), 'wird als eigene Übung angelegt') : null,
      !e.unknown && e.replaced ? h('span.co-ex-src', `Ersetzt · Claude: „${e.srcName}“`) : null,
      !e.unknown && !e.replaced && e.renamed ? h('span.co-ex-src', `Claude: „${e.srcName}“`) : null),
    onTap ? cicon('more', { size: 18, cls: 'co-ex-more' }) : null);
}

function dayCard(d, i, opts) {
  const list = d.exercises.filter((e) => !e.removed);
  const mins = estimateMinutes(d);
  return h('article.card.co-day',
    h('div.co-day-head',
      h('span.co-day-num', String(i + 1)),
      h('div.co-day-titles',
        h('h3.co-day-name', d.name),
        h('p.co-day-meta', list.length ? `${list.length} ${list.length === 1 ? 'Übung' : 'Übungen'} · ca. ${mins} Min.` : 'Keine Übungen'),
        d.focus ? h('p.co-day-focus', d.focus) : null)),
    list.length ? h('div.co-exlist', list.map((e) => exerciseRow(e, opts))) : null);
}

function statsRow(st) {
  const stat = (v, l) => h('div.co-stat', h('strong', v), h('span', l));
  return h('div.co-stats',
    stat(String(st.days), st.days === 1 ? 'Tag' : 'Tage'),
    stat(String(st.exercises), st.exercises === 1 ? 'Übung' : 'Übungen'),
    stat(st.minutes ? `~${st.minutes}` : '–', 'Min.'));
}

function unknownBox(count) {
  if (!count) return null;
  return h('div.co-unknown-box',
    h('span.co-unknown-icon', icon('plus', { size: 16, stroke: 2.6 })),
    h('span', count === 1
      ? '1 Übung kennt KraftLog noch nicht. Sie wird beim Speichern als eigene Übung angelegt.'
      : `${count} Übungen kennt KraftLog noch nicht. Sie werden beim Speichern als eigene Übungen angelegt.`));
}

function textCard(ic, text) {
  return h('div.card.co-textcard',
    h('span.co-textcard-icon', icon(ic, { size: 18 })),
    h('div.co-textcard-body', String(text).split(/\n+/).filter((l) => l.trim()).map((l) => h('p', l.trim()))));
}

function planDetails(resolved, opts = {}) {
  return [
    section('Trainingstage', h('div.co-days', resolved.days.map((d, i) => dayCard(d, i, opts)).filter(Boolean))),
    resolved.progression ? section('So steigerst du dich', textCard('target', resolved.progression)) : null,
    resolved.notes ? section('Hinweise', textCard('info', resolved.notes)) : null,
  ];
}

// ===========================================================================
// Seite 3 (Modus A): Vorschau + Speichern
// ===========================================================================

function renderPreview(root, ctx) {
  let draft = readDraft();
  const parsed = parsePlanText(draft.pasted);
  if (!parsed.ok) { navigate(ROUTE + '/claude', { replace: true }); return null; }
  ctx.setTabbarHidden(true);
  let saving = false;
  let toasts = [];
  const note = (msg, opts) => { toasts.push(toast(msg, opts)); };
  const dismissToasts = () => { toasts.forEach((d) => d()); toasts = []; };

  const nameInput = h('textarea.co-name-input', {
    rows: 1, maxlength: 80, 'aria-label': 'Name des Plans', enterkeyhint: 'done', spellcheck: 'false',
    oninput: (e) => { e.target.value = e.target.value.replace(/\n/g, ' '); fitName(); },
    onchange: (e) => { patchDraft({ planName: e.target.value.trim() }); },
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } },
  });
  nameInput.value = draft.planName || parsed.plan.name;
  const fitName = () => { nameInput.style.height = 'auto'; nameInput.style.height = `${nameInput.scrollHeight}px`; };

  const body = h('div');

  async function onTap(e) {
    const di = Number(e.key.split('.')[0]);
    const options = [{ label: 'Andere Übung wählen', value: 'replace', icon: 'repeat' }];
    if (draft.overrides[e.key]) options.push({ label: 'Claudes Vorschlag wiederherstellen', value: 'restore', icon: 'history' });
    options.push({ label: 'Aus dem Plan entfernen', value: 'remove', icon: 'trash', danger: true });
    const v = await actionSheet({ title: e.name, options });
    if (!v) return;
    const overrides = { ...readDraft().overrides };
    if (v === 'replace') {
      const ids = await pickExercises({ multiple: false, title: 'Übung ersetzen' });
      if (!ids || !ids.length) return;
      overrides[e.key] = { id: ids[0] };
      draft = patchDraft({ overrides });
      note(`Ersetzt durch „${getExercise(ids[0]).name}“`, { type: 'success' });
    } else if (v === 'restore') {
      delete overrides[e.key];
      draft = patchDraft({ overrides });
    } else if (v === 'remove') {
      const resolvedNow = resolvePlan(parsed.plan, overrides);
      const remaining = resolvedNow.days[di].exercises.filter((x) => !x.removed).length;
      if (remaining <= 1) { note('Ein Trainingstag braucht mindestens eine Übung.', { type: 'error' }); return; }
      overrides[e.key] = { remove: true };
      draft = patchDraft({ overrides });
      note(`„${e.name}“ entfernt`, {
        action: { label: 'Rückgängig', onclick: () => { const o = { ...readDraft().overrides }; delete o[e.key]; draft = patchDraft({ overrides: o }); draw(); } },
      });
    }
    draw();
  }

  function draw() {
    const resolved = resolvePlan(parsed.plan, draft.overrides);
    const st = planStats(resolved);
    const y = window.scrollY;
    mount(body,
      h('div.card.co-prev-head',
        h('label.co-name-wrap', nameInput, icon('edit', { size: 17, cls: 'co-name-edit' })),
        resolved.description ? h('p.co-prev-desc', resolved.description) : null,
        statsRow(st)),
      unknownBox(st.unknown),
      h('p.caption.co-prev-hint', icon('info', { size: 14 }), 'Tippe auf eine Übung, um sie zu ersetzen oder zu entfernen.'),
      planDetails(resolved, { onTap }),
    );
    requestAnimationFrame(() => { fitName(); window.scrollTo(0, y); });
  }

  function save() {
    if (saving) return;
    const resolved = resolvePlan(parsed.plan, readDraft().overrides);
    if (!planStats(resolved).exercises) { toast('Der Plan enthält keine Übungen.', { type: 'error' }); return; }
    saving = true;
    try {
      const saved = materializePlan(resolved, { name: nameInput.value.trim() || resolved.name });
      patchDraft({ handoff: null, pasted: '', overrides: {}, planName: '' });
      dismissToasts();
      toast('Plan gespeichert und aktiviert', { type: 'success' });
      navigate(`#/plans/${encodeURIComponent(saved.id)}`, { replace: true });
    } catch (err) {
      saving = false;
      console.error(err);
      toast('Der Plan konnte nicht gespeichert werden.', { type: 'error' });
    }
  }

  mount(root,
    header({ back: ROUTE + '/claude', backLabel: 'Zurück', large: false }),
    h('div.co-prev-top',
      h('p.co-eyebrow.ok', icon('check', { size: 15, stroke: 3 }), 'Plan von Claude erkannt'),
      h('h1.page-title.co-prev-title', 'Dein neuer Plan')),
    body,
    h('div.co-bar-spacer'),
    h('div.co-bar', h('div.co-bar-inner',
      h('button.btn.btn-primary.btn-large.btn-block', { type: 'button', onclick: save }, icon('check', { size: 20, stroke: 2.6 }), 'Plan speichern & aktivieren'))),
  );
  draw();
  return () => {
    dismissToasts();
    if (!saving && document.activeElement === nameInput) patchDraft({ planName: nameInput.value.trim() });
  };
}

// ===========================================================================
// Modus B: Chat (append-only API-Verlauf in meta coachChat)
// ===========================================================================

let inflight = null; // { chatId } während eine Anfrage läuft (überlebt Seitenwechsel)

function loadChat() {
  const c = store.getMeta('coachChat');
  if (!c || typeof c !== 'object' || !Array.isArray(c.messages)) return null;
  return deepClone({ adopted: {}, pending: null, error: null, ...c });
}
function saveChat(chat) { store.setMeta('coachChat', chat ? deepClone(chat) : null); }

function newChat(system) {
  return { id: uid('chat_'), system, startedAt: Date.now(), messages: [], adopted: {}, pending: null, error: null };
}

function startNewChat({ kickoff = null } = {}) {
  inflight = null;
  const chat = newChat(buildSystemPrompt(readDraft()));
  if (kickoff) { chat.pending = { text: kickoff }; runPending(chat); } else saveChat(chat);
}

async function startChatFromForm() {
  const existing = loadChat();
  if (existing && (existing.messages.length || existing.pending)) {
    const choice = await actionSheet({
      title: 'Du hast schon ein Gespräch mit Claude',
      options: [
        { label: 'Gespräch fortsetzen', value: 'continue', icon: 'chat' },
        { label: 'Neu beginnen mit aktuellen Angaben', value: 'new', icon: 'repeat' },
      ],
    });
    if (!choice) return;
    if (choice === 'new') startNewChat({ kickoff: KICKOFF });
  } else {
    startNewChat({ kickoff: KICKOFF });
  }
  navigate(ROUTE + '/chat');
}

/** Position des letzten fallback-Blocks (serverseitiger Modellwechsel mitten in der Antwort), sonst −1. */
function lastFallbackIdx(content) {
  if (!Array.isArray(content)) return -1;
  for (let i = content.length - 1; i >= 0; i--) if (content[i] && content[i].type === 'fallback') return i;
  return -1;
}

/**
 * Assistent-Nachricht so, wie sie im nächsten Request zurückgeht. Normalerweise unverändert (append-only, inkl.
 * Thinking-Blöcken). Nach einem Modellwechsel mitten in der Antwort gelten die API-Regeln: Vor dem letzten
 * fallback-Block werden thinking-, redacted_thinking-, tool_use- und andere interne Blöcke weggelassen; Text und der
 * fallback-Block selbst bleiben an ihrer Stelle. Der gespeicherte Verlauf bleibt unverändert.
 */
function echoMessage(msg) {
  if (!msg || msg.role !== 'assistant' || !Array.isArray(msg.content)) return msg;
  const fb = lastFallbackIdx(msg.content);
  if (fb < 0) return msg;
  return { ...msg, content: msg.content.filter((b, i) => i >= fb || (b && b.type === 'text')) };
}

/** Verlauf für die API: leere Assistent-Antworten auslassen (die API lehnt leere Nachrichten ab). */
function apiHistory(messages) {
  return messages.map(echoMessage).filter((m) => !(m.role === 'assistant' && Array.isArray(m.content) && !m.content.length));
}

/** tool_use-Blöcke einer Assistent-Nachricht – vor einem Modellwechsel abgebrochene zählen nicht. */
function toolUses(msg) {
  if (!msg || msg.role !== 'assistant' || !Array.isArray(msg.content)) return [];
  const fb = lastFallbackIdx(msg.content);
  return msg.content.filter((b, i) => i > fb && b && b.type === 'tool_use');
}

function toolResultFor(chat, block) {
  if (block.name !== 'propose_plan') {
    return { type: 'tool_result', tool_use_id: block.id, content: 'Unbekanntes Werkzeug.', is_error: true };
  }
  let valid = true;
  try { normalizePlan(block.input); } catch { valid = false; }
  if (!valid) {
    return { type: 'tool_result', tool_use_id: block.id, content: 'Der Plan konnte nicht angezeigt werden: Es fehlen Trainingstage mit Übungen.', is_error: true };
  }
  const planId = chat.adopted && chat.adopted[block.id];
  const plan = planId ? store.get('plans', planId) : null;
  return {
    type: 'tool_result',
    tool_use_id: block.id,
    content: plan
      ? `Plan wurde angezeigt. Nutzer hat ihn übernommen und als aktiven Plan „${plan.name}“ gespeichert.`
      : 'Plan wurde angezeigt. Nutzer hat ihn noch nicht übernommen.',
  };
}

/** Nächste Nutzernachricht: zuerst tool_result-Blöcke für jedes offene tool_use, dann der Text. */
function buildUserMessage(chat, text) {
  const last = chat.messages[chat.messages.length - 1];
  const content = toolUses(last).map((b) => toolResultFor(chat, b));
  content.push({ type: 'text', text });
  return { role: 'user', content };
}

/** Schickt die ausstehende Nachricht. chat: optional bereits geänderte Kopie (wird hier gespeichert). */
function runPending(chatArg) {
  const chat = chatArg || loadChat();
  if (!chat || !chat.pending || inflight) { if (chatArg) saveChat(chatArg); return; }
  const userMsg = buildUserMessage(chat, chat.pending.text);
  const req = { chatId: chat.id, at: Date.now() };
  inflight = req;
  chat.error = null;
  saveChat(chat);
  callClaude({
    system: [{ type: 'text', text: chat.system, cache_control: { type: 'ephemeral' } }],
    messages: [...apiHistory(chat.messages), userMsg],
    tools: [PROPOSE_PLAN_TOOL],
    effort: 'medium',
    maxTokens: 32000, // gestreamt – Platz für Denkphase + kompletten 6-Tage-Plan
  }).then((res) => {
    if (inflight === req) inflight = null;
    const cur = loadChat();
    if (!cur || cur.id !== req.chatId) return;
    cur.messages.push(userMsg, { role: 'assistant', content: deepClone(res.content || []) });
    cur.pending = null;
    cur.error = null;
    saveChat(cur);
  }, (err) => {
    if (inflight === req) inflight = null;
    const cur = loadChat();
    if (!cur || cur.id !== req.chatId) return;
    logAiError('[coach]', err);
    cur.error = err instanceof AiError
      ? { message: err.kind === 'auth' ? 'Der API-Schlüssel ist ungültig. Bitte im Profil unter „Claude-Trainer“ prüfen.' : err.message, kind: err.kind }
      : { message: 'Unerwarteter Fehler: ' + (err && err.message ? err.message : String(err)), kind: 'unknown' };
    saveChat(cur);
  });
}

function sendChat(text) {
  const chat = loadChat() || newChat(buildSystemPrompt(readDraft()));
  if (chat.pending || inflight) return false;
  chat.pending = { text };
  chat.error = null;
  runPending(chat);
  return true;
}

function adoptPlan(toolUseId, input) {
  const chat = loadChat();
  if (!chat) return null;
  let plan;
  try { plan = normalizePlan(input); } catch { toast('Dieser Plan ist unvollständig und kann nicht übernommen werden.', { type: 'error' }); return null; }
  const saved = materializePlan(resolvePlan(plan));
  chat.adopted = { ...(chat.adopted || {}), [toolUseId]: saved.id };
  saveChat(chat);
  toast('Plan gespeichert und aktiviert', {
    type: 'success',
    action: { label: 'Ansehen', onclick: () => navigate(`#/plans/${encodeURIComponent(saved.id)}`) },
  });
  return saved;
}

// ---------------------------------------------------------------- Markdown (sicher, ohne innerHTML)

function mdInline(text) {
  const out = [];
  const re = /(\*\*[^*\n]+\*\*|__[^_\n]+__|`[^`\n]+`|\*[^*\s][^*\n]*\*)/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith('**') || t.startsWith('__')) out.push(h('strong', t.slice(2, -2)));
    else if (t.startsWith('`')) out.push(h('code', t.slice(1, -1)));
    else out.push(h('em', t.slice(1, -1)));
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function renderMarkdown(src) {
  const lines = String(src || '').replace(/\r/g, '').split('\n');
  const out = [];
  let para = [], list = null;
  const flushPara = () => { if (para.length) { out.push(h('p', para.flatMap((l, i) => (i ? [h('br'), ...mdInline(l)] : mdInline(l))))); para = []; } };
  const flushList = () => { if (list) { out.push(list.el); list = null; } };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*(```|~~~)/.test(line)) {
      flushPara(); flushList();
      const code = [];
      i++;
      while (i < lines.length && !/^\s*(```|~~~)/.test(lines[i])) { code.push(lines[i]); i++; }
      out.push(h('pre.co-md-pre', code.join('\n')));
      continue;
    }
    if (!line.trim()) { flushPara(); flushList(); continue; }
    let m;
    if ((m = line.match(/^\s*#{1,6}\s+(.*)$/))) { flushPara(); flushList(); out.push(h('p.co-md-h', mdInline(m[1].replace(/#+\s*$/, '')))); continue; }
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { flushPara(); flushList(); out.push(h('hr.co-md-hr')); continue; }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      flushPara(); flushList();
      const rows = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
        if (!/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) rows.push(lines[i].trim().slice(1, -1).split('|').map((c) => c.trim()));
        i++;
      }
      i--;
      out.push(h('div.co-md-table', h('table', rows.map((r, ri) => h('tr', r.map((c) => h(ri === 0 ? 'th' : 'td', mdInline(c))))))));
      continue;
    }
    if ((m = line.match(/^(\s*)(?:[-*•]|\d+[.)])\s+(.*)$/))) {
      flushPara();
      const ordered = /^\s*\d/.test(line);
      const tag = ordered ? 'ol' : 'ul';
      if (!list || list.tag !== tag) { flushList(); list = { tag, el: h(`${tag}.co-md-list`) }; }
      list.el.appendChild(h('li' + (m[1].length >= 2 ? '.sub' : ''), mdInline(m[2])));
      continue;
    }
    if (list && /^\s{2,}\S/.test(line) && list.el.lastChild) { list.el.lastChild.append(' ', ...mdInline(line.trim())); continue; }
    flushList();
    para.push(line.replace(/^>\s?/, ''));
  }
  flushPara(); flushList();
  return out;
}

// ---------------------------------------------------------------- Chat-Ansicht

function avatar() { return h('span.co-avatar', icon('sparkles', { size: 16, stroke: 2.2 })); }

function userText(msg) {
  if (typeof msg.content === 'string') return msg.content;
  return (msg.content || []).filter((b) => b && b.type === 'text').map((b) => b.text).join('\n');
}

function renderChat(root, ctx) {
  ctx.setTabbarHidden(true);
  const back = () => navigate(ROUTE);
  const head = (actions) => h('header.co-chat-head',
    h('button.nav-back', { type: 'button', 'aria-label': 'Fragebogen', onclick: back }, icon('chevronLeft', { size: 24 }), h('span', 'Zurück')),
    h('div.co-chat-title', avatar(), h('span.co-chat-title-text', h('strong', 'Claude-Trainer'), h('span', 'Dein Coach im Chat'))),
    h('div.co-chat-actions', actions || h('span')));

  if (!hasApiKey()) {
    mount(root,
      head(),
      h('div.co-nokey',
        h('div.co-nokey-icon', icon('key', { size: 30, stroke: 1.8 })),
        h('h3', 'Kein API-Schlüssel hinterlegt'),
        h('p', 'Der Chat in der App braucht einen eigenen Anthropic-API-Schlüssel. Ohne Schlüssel planst du ganz einfach über die Claude-App.'),
        h('button.btn.btn-ai.btn-block', { type: 'button', onclick: () => navigate(ROUTE) }, icon('sparkles', { size: 20 }), 'Mit der Claude-App planen'),
        h('button.btn.btn-secondary.btn-block', { type: 'button', onclick: () => navigate('#/profile/claude') }, icon('key', { size: 18 }), 'Schlüssel im Profil hinterlegen')));
    return null;
  }

  if (!loadChat()) saveChat(newChat(buildSystemPrompt(readDraft())));

  let disposed = false;
  const list = h('div.co-chat-list', { 'aria-live': 'polite' });
  const input = h('textarea.co-chat-input', {
    rows: 1, placeholder: 'Nachricht an Claude', enterkeyhint: 'send', 'aria-label': 'Nachricht an Claude', autocomplete: 'off',
  });
  const sendBtn = h('button.co-send', { type: 'button', 'aria-label': 'Senden', onclick: () => submit() }, cicon('arrowUp', { size: 20, stroke: 2.6 }));
  const bar = h('div.co-chat-bar', h('div.co-chat-bar-inner', input, sendBtn));
  const spacer = h('div.co-chat-spacer');

  const fitInput = () => { input.style.height = 'auto'; input.style.height = `${Math.min(140, input.scrollHeight)}px`; updateSend(); syncSpacer(); };
  const syncSpacer = () => { spacer.style.height = `${bar.offsetHeight + 16}px`; };
  function updateSend() {
    const chat = loadChat();
    const busy = !!inflight || !!(chat && chat.pending);
    sendBtn.disabled = busy || !input.value.trim();
  }
  input.addEventListener('input', fitInput);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
  });

  function submit(text) {
    const t = (text != null ? text : input.value).trim();
    if (!t) return;
    if (!sendChat(t)) { toast('Bitte warte, bis Claude geantwortet hat.'); return; }
    if (text == null) { input.value = ''; fitInput(); }
  }

  async function resetChat() {
    const chat = loadChat();
    if (chat && (chat.messages.length || chat.pending)) {
      const ok = await confirmDialog({
        title: 'Neues Gespräch beginnen?',
        text: 'Der bisherige Verlauf wird gelöscht. Bereits übernommene Pläne bleiben erhalten. Claude bekommt deine aktuellen Angaben aus dem Fragebogen.',
        confirmLabel: 'Neu beginnen',
      });
      if (!ok) return;
    }
    startNewChat();
    toast('Neues Gespräch gestartet');
  }

  function planCard(block, chat) {
    let plan = null;
    try { plan = resolvePlan(normalizePlan(block.input)); } catch { plan = null; }
    if (!plan) return h('div.co-plancard.invalid', h('p', 'Claude hat einen unvollständigen Plan geschickt. Bitte ihn, den Plan nochmal vollständig zu senden.'));
    const st = planStats(plan);
    const adoptedId = chat.adopted && chat.adopted[block.id];
    const adopted = adoptedId ? store.get('plans', adoptedId) : null;
    const adopt = () => { if (adoptPlan(block.id, block.input)) draw(); };
    return h('div.co-plancard' + (adopted ? '.adopted' : ''),
      h('div.co-plancard-top',
        h('span.co-plancard-eyebrow', icon('sparkles', { size: 13, stroke: 2.4 }), 'Planvorschlag'),
        adopted ? h('span.badge.success', icon('check', { size: 12, stroke: 3 }), 'Übernommen') : null),
      h('h3.co-plancard-name', plan.name),
      plan.description ? h('p.co-plancard-desc', plan.description) : null,
      statsRow(st),
      h('ol.co-plancard-days', plan.days.map((d, i) => h('li',
        h('span.co-plancard-num', String(i + 1)),
        h('span.co-plancard-day', h('strong', d.name), h('span', d.exercises.map((e) => e.name).join(' · ')))))),
      st.unknown ? h('p.co-plancard-unknown', icon('plus', { size: 13, stroke: 2.6 }), `${st.unknown} neue ${st.unknown === 1 ? 'Übung wird' : 'Übungen werden'} angelegt`) : null,
      h('div.co-plancard-actions',
        h('button.btn.btn-secondary.btn-small', { type: 'button', onclick: () => showPlanSheet(plan, adopted ? null : adopt) }, 'Details'),
        adopted
          ? h('button.btn.btn-small.btn-ai-tinted', { type: 'button', onclick: () => navigate(`#/plans/${encodeURIComponent(adopted.id)}`) }, 'Plan ansehen', icon('chevronRight', { size: 15, stroke: 2.4 }))
          : h('button.btn.btn-small.btn-ai', { type: 'button', onclick: adopt }, icon('check', { size: 15, stroke: 2.8 }), 'Plan übernehmen')));
  }

  function errorBubble(chat) {
    const e = chat.error || { message: 'Die Antwort ist nicht angekommen (App wurde zwischendurch geschlossen?).', kind: 'lost' };
    return h('div.co-msg.assistant.co-msg-error',
      h('span.co-avatar.err', cicon('alert', { size: 15, stroke: 2.2 })),
      h('div.co-error',
        h('p', e.message),
        h('div.co-error-actions',
          e.kind === 'auth' || e.kind === 'nokey'
            ? h('button.btn.btn-small.btn-secondary', { type: 'button', onclick: () => navigate('#/profile/claude') }, icon('key', { size: 15 }), 'Zum Profil')
            : null,
          h('button.btn.btn-small.btn-ai-tinted', { type: 'button', onclick: () => { runPending(); } }, icon('repeat', { size: 15 }), 'Erneut versuchen'),
          h('button.btn.btn-small.btn-secondary', {
            type: 'button',
            onclick: () => {
              const cur = loadChat(); if (!cur || !cur.pending) return;
              input.value = cur.pending.text; cur.pending = null; cur.error = null; saveChat(cur); fitInput(); input.focus();
            },
          }, icon('edit', { size: 15 }), 'Bearbeiten'))));
  }

  let typingTimers = [];
  function typing(startedAt) {
    const note = h('span.co-typing-note');
    const el = h('div.co-msg.assistant.co-typing-row', avatar(), h('div.co-bubble.co-typing', h('span.co-dots', h('i'), h('i'), h('i')), note));
    typingTimers.forEach(clearTimeout);
    const notes = [[6000, 'Claude denkt nach …'], [22000, 'Ein ganzer Plan braucht etwas – meist unter einer Minute.']];
    const elapsed = Date.now() - (startedAt || Date.now());
    typingTimers = notes.map(([ms, text]) => {
      if (elapsed >= ms) { note.textContent = text; return null; }
      return setTimeout(() => { note.textContent = text; syncSpacer(); }, ms - elapsed);
    }).filter(Boolean);
    return el;
  }

  function welcome() {
    const d = readDraft();
    const chips = [
      'Erstell mir meinen Trainingsplan',
      getActivePlan() ? 'Wie findest du meinen aktuellen Plan?' : 'Welcher Split passt zu mir?',
      'Wie steigere ich mich am besten?',
    ];
    return h('div.co-welcome',
      h('div.co-welcome-avatar', icon('sparkles', { size: 30, stroke: 1.9 })),
      h('h2', 'Hi, ich bin dein Claude-Trainer'),
      h('p', d.includeData
        ? 'Ich kenne deine Angaben aus dem Fragebogen und deine Trainingsdaten der letzten 8 Wochen. Womit fangen wir an?'
        : 'Ich kenne deine Angaben aus dem Fragebogen. Womit fangen wir an?'),
      h('div.co-chips', chips.map((c) => h('button.co-chip', { type: 'button', onclick: () => submit(c) }, c))));
  }

  // Kopf über dem Verlauf: zeigt, was Claude schon über dich weiß (wie die Kontaktkarte in Nachrichten).
  function chatIntro() {
    const d = readDraft();
    const goal = GOAL_OPTS.find((g) => g.key === d.goal);
    const eq = EQUIP_OPTS.find((o) => o.value === d.equipment);
    const tags = [goal && goal.label, `${d.days} Tage · ${d.minutes} Min.`, eq && eq.title].filter(Boolean);
    return h('div.co-intro',
      h('div.co-intro-avatar', icon('sparkles', { size: 26, stroke: 1.9 })),
      h('p.co-intro-title', 'Claude-Trainer'),
      h('p.co-intro-text', d.includeData ? 'Kennt deine Angaben und deine Trainingsdaten der letzten 8 Wochen' : 'Kennt deine Angaben aus dem Fragebogen'),
      h('div.co-intro-tags', tags.map((t) => h('span', t))));
  }

  function draw() {
    if (disposed) return;
    const chat = loadChat();
    if (!chat) return;
    const nearBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 160;
    const prevCount = list.childElementCount;
    const items = [];
    if (!chat.messages.length && !chat.pending) items.push(welcome());
    else items.push(chatIntro());
    const lastIdx = chat.messages.length - 1;
    chat.messages.forEach((msg, idx) => {
      if (msg.role === 'user') {
        const t = userText(msg);
        if (t) items.push(h('div.co-msg.user', h('div.co-bubble', renderMarkdown(t))));
        return;
      }
      if (msg.role !== 'assistant') return;
      const blocks = Array.isArray(msg.content) ? msg.content : [{ type: 'text', text: String(msg.content || '') }];
      // Modellwechsel mitten in der Antwort: Der Text davor wird vom Ersatzmodell fortgesetzt (direkt anhängen),
      // abgebrochene Planvorschläge davor gelten nicht.
      const fb = lastFallbackIdx(blocks);
      let textBuf = [];
      let joinNext = false;
      const flushText = () => {
        const t = textBuf.join('\n\n').trim();
        if (t) items.push(h('div.co-msg.assistant', avatar(), h('div.co-bubble', renderMarkdown(t))));
        textBuf = [];
      };
      blocks.forEach((b, i) => {
        if (!b) return;
        if (b.type === 'fallback') joinNext = textBuf.length > 0;
        else if (b.type === 'text') {
          if (joinNext) textBuf[textBuf.length - 1] += b.text || '';
          else textBuf.push(b.text || '');
          joinNext = false;
        } else if (b.type === 'tool_use' && b.name === 'propose_plan' && i > fb) {
          flushText(); joinNext = false;
          items.push(h('div.co-msg.assistant.co-msg-card', avatar(), planCard(b, chat)));
        }
      });
      flushText();
      if (idx === lastIdx && !blocks.some((b) => b && (b.type === 'text' || b.type === 'tool_use'))) {
        items.push(h('div.co-msg.assistant', avatar(), h('div.co-bubble.muted', 'Claude hat keine Antwort geschrieben. Frag gern nochmal nach.')));
      }
    });
    if (chat.pending) {
      items.push(h('div.co-msg.user.pending', h('div.co-bubble', renderMarkdown(chat.pending.text))));
      if (inflight && inflight.chatId === chat.id) items.push(typing(inflight.at));
      else items.push(errorBubble(chat));
    } else {
      typingTimers.forEach(clearTimeout);
    }
    // Aufeinanderfolgende Antworten von Claude wie in Nachrichten gruppieren: Avatar nur an der letzten Blase.
    for (let i = 0; i < items.length - 1; i++) {
      const a = items[i].classList, b = items[i + 1].classList;
      if (a.contains('assistant') && b.contains('assistant') && !a.contains('co-msg-error') && !b.contains('co-msg-error')) a.add('grouped');
    }
    mount(list, items);
    updateSend();
    requestAnimationFrame(() => {
      syncSpacer();
      if (nearBottom || list.childElementCount !== prevCount) window.scrollTo(0, document.documentElement.scrollHeight);
    });
  }

  // Tastatur (iOS): Eingabeleiste über der Tastatur halten
  const vv = window.visualViewport;
  const onViewport = () => {
    if (!vv) return;
    const kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    bar.style.setProperty('--kb', `${kb}px`);
    bar.classList.toggle('kb-open', kb > 40);
  };
  if (vv) { vv.addEventListener('resize', onViewport); vv.addEventListener('scroll', onViewport); }

  const offChat = store.on('meta:coachChat', draw);
  const offPlans = store.on('plans', draw);

  mount(root,
    head(h('button.icon-btn', { type: 'button', 'aria-label': 'Neues Gespräch', title: 'Neues Gespräch', onclick: resetChat }, cicon('compose', { size: 20 }))),
    list,
    spacer,
    bar);
  root.classList.add('co-chat-page');
  draw();
  fitInput();

  return () => {
    disposed = true;
    offChat(); offPlans();
    typingTimers.forEach(clearTimeout);
    if (vv) { vv.removeEventListener('resize', onViewport); vv.removeEventListener('scroll', onViewport); }
  };
}

function showPlanSheet(resolved, onAdopt) {
  const st = planStats(resolved);
  const s = sheet({
    title: resolved.name,
    full: true,
    content: h('div.co-sheet-plan',
      resolved.description ? h('p.co-prev-desc', resolved.description) : null,
      statsRow(st),
      unknownBox(st.unknown),
      planDetails(resolved)),
    actions: onAdopt
      ? [h('button.btn.btn-ai.btn-block', { type: 'button', onclick: () => { s.close(); onAdopt(); } }, icon('check', { size: 18, stroke: 2.8 }), 'Plan übernehmen')]
      : [h('button.btn.btn-secondary.btn-block', { type: 'button', onclick: () => s.close() }, 'Schließen')],
  });
}
