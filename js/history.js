// Auswertungen über abgeschlossene Trainings (store 'workouts').
// Von Training (Vorwerte, Rekorde) und Statistik gemeinsam genutzt.

import { store } from './store.js';
import { e1rm, setVolume } from './util.js';

/** Abgeschlossene Trainings, neueste zuerst. */
export function workoutsSorted() {
  return store.all('workouts').filter((w) => w.endedAt).sort((a, b) => b.startedAt - a.startedAt);
}

function workingSets(ex) {
  return (ex.sets || []).filter((s) => s.done && s.type !== 'warmup' && Number(s.reps) > 0);
}

/**
 * Verlauf einer Übung, neueste zuerst:
 * [{ workoutId, startedAt, sets, bestSet, bestE1rm, maxWeight, volume, totalReps }]
 * Optionen: excludeWorkoutId (dieses Training auslassen), before (nur Trainings, die vor diesem Zeitpunkt begannen).
 */
export function exerciseHistory(exerciseId, { excludeWorkoutId, before } = {}) {
  const out = [];
  for (const w of workoutsSorted()) {
    if (w.id === excludeWorkoutId) continue;
    if (before != null && w.startedAt >= before) continue;
    for (const ex of w.exercises || []) {
      if (ex.exerciseId !== exerciseId) continue;
      const sets = workingSets(ex);
      if (!sets.length) continue;
      let bestSet = null, best = 0, maxWeight = 0, volume = 0, totalReps = 0;
      for (const s of sets) {
        const w1 = Number(s.weight) || 0, r = Number(s.reps) || 0;
        const est = e1rm(w1, r);
        if (est > best || (!bestSet)) { best = est; bestSet = s; }
        if (w1 > maxWeight) maxWeight = w1;
        volume += setVolume(s);
        totalReps += r;
      }
      out.push({ workoutId: w.id, startedAt: w.startedAt, sets, bestSet, bestE1rm: best, maxWeight, volume, totalReps });
    }
  }
  return out;
}

/** Letzte Ausführung einer Übung oder null. */
export function lastPerformance(exerciseId, opts) {
  return exerciseHistory(exerciseId, opts)[0] || null;
}

/** Bestwerte einer Übung: { bestE1rm, maxWeight, maxReps, maxVolume } (0, wenn keine Daten). */
export function exerciseRecords(exerciseId, opts) {
  const hist = exerciseHistory(exerciseId, opts);
  const rec = { bestE1rm: 0, maxWeight: 0, maxReps: 0, maxVolume: 0, sessions: hist.length };
  for (const h of hist) {
    rec.bestE1rm = Math.max(rec.bestE1rm, h.bestE1rm);
    rec.maxWeight = Math.max(rec.maxWeight, h.maxWeight);
    rec.maxVolume = Math.max(rec.maxVolume, h.volume);
    for (const s of h.sets) rec.maxReps = Math.max(rec.maxReps, Number(s.reps) || 0);
  }
  return rec;
}

/**
 * Neue Rekorde eines Trainings im Vergleich zu den anderen Trainings.
 * onlyEarlier: nur mit Trainings vergleichen, die VOR diesem begonnen haben (für Detailansichten älterer
 * Trainings). Ohne die Option wird mit allen anderen verglichen (richtig für ein gerade beendetes Training).
 * Gibt [{ exerciseId, kind: 'e1rm'|'weight'|'volume', value, previous }] zurück.
 */
export function detectRecords(workout, { onlyEarlier = false } = {}) {
  const out = [];
  for (const ex of workout.exercises || []) {
    const sets = workingSets(ex);
    if (!sets.length) continue;
    const prev = exerciseRecords(ex.exerciseId, { excludeWorkoutId: workout.id, before: onlyEarlier ? workout.startedAt : undefined });
    if (!prev.sessions) continue; // erste Ausführung zählt nicht als Rekord
    let bestE = 0, maxW = 0, vol = 0;
    for (const s of sets) {
      bestE = Math.max(bestE, e1rm(Number(s.weight) || 0, Number(s.reps) || 0));
      maxW = Math.max(maxW, Number(s.weight) || 0);
      vol += setVolume(s);
    }
    if (maxW > prev.maxWeight && maxW > 0) out.push({ exerciseId: ex.exerciseId, kind: 'weight', value: maxW, previous: prev.maxWeight });
    else if (bestE > prev.bestE1rm + 0.01 && bestE > 0) out.push({ exerciseId: ex.exerciseId, kind: 'e1rm', value: bestE, previous: prev.bestE1rm });
    if (vol > prev.maxVolume && vol > 0) out.push({ exerciseId: ex.exerciseId, kind: 'volume', value: vol, previous: prev.maxVolume });
  }
  return out;
}

/** IDs der zuletzt genutzten Übungen (für Schnellauswahl), neueste zuerst. */
export function recentExerciseIds(limit = 12) {
  const seen = new Set();
  for (const w of workoutsSorted()) {
    for (const ex of w.exercises || []) {
      if (!seen.has(ex.exerciseId)) seen.add(ex.exerciseId);
      if (seen.size >= limit) return [...seen];
    }
  }
  return [...seen];
}
