// Gemeinsame Funktionen rund um Trainingspläne (store 'plans').
//
// Plan = {
//   id, name, description, source: 'manual'|'assistent'|'claude', createdAt, updatedAt,
//   goal?, notes?, progression?,           // Freitext (z. B. vom Claude-Trainer)
//   days: [{ id, name, focus?, exercises: [{ id, exerciseId, sets, repsMin, repsMax, restSec, note }] }]
// }

import { store } from './store.js';
import { uid, clamp } from './util.js';
import { workoutsSorted } from './history.js';
import { getExercise } from './data/exercises.js';

export function getActivePlan() {
  const id = store.getMeta('activePlanId');
  return id ? store.get('plans', id) : null;
}

export function setActivePlan(id) { store.setMeta('activePlanId', id || null); }

/** Pläne, aktiver zuerst, dann nach Änderungsdatum. */
export function plansSorted() {
  const activeId = store.getMeta('activePlanId');
  return store.all('plans').sort((a, b) => (b.id === activeId) - (a.id === activeId) || (b.updatedAt || 0) - (a.updatedAt || 0));
}

/**
 * Nächster Trainingstag eines Plans: der Tag nach dem zuletzt trainierten Tag dieses Plans
 * (rotierend). Ohne Historie → erster Tag. Gibt { day, index } oder null.
 */
export function nextPlanDay(plan) {
  if (!plan || !plan.days || !plan.days.length) return null;
  const last = workoutsSorted().find((w) => w.planId === plan.id && w.planDayId);
  if (!last) return { day: plan.days[0], index: 0 };
  const idx = plan.days.findIndex((d) => d.id === last.planDayId);
  const next = idx < 0 ? 0 : (idx + 1) % plan.days.length;
  return { day: plan.days[next], index: next };
}

/** Werte bereinigen und fehlende IDs vergeben. Gibt eine neue Plan-Kopie zurück. */
export function sanitizePlan(plan) {
  return {
    ...plan,
    name: (plan.name || 'Mein Plan').trim().slice(0, 80),
    description: (plan.description || '').trim(),
    days: (plan.days || []).map((d, i) => ({
      id: d.id || uid('day_'),
      name: (d.name || `Tag ${i + 1}`).trim().slice(0, 60),
      focus: d.focus || '',
      exercises: (d.exercises || []).filter((e) => e.exerciseId).map((e) => {
        // Halteübungen (Plank …): Sekunden statt Wiederholungen – wie im Plan-Editor bis 600
        const maxReps = getExercise(e.exerciseId).timed ? 600 : 100;
        const repsMin = clamp(Math.round(Number(e.repsMin) || 8), 1, maxReps);
        const repsMax = clamp(Math.round(Number(e.repsMax) || repsMin), repsMin, maxReps);
        return {
          id: e.id || uid('pe_'),
          exerciseId: e.exerciseId,
          sets: clamp(Math.round(Number(e.sets) || 3), 1, 12),
          repsMin,
          repsMax,
          restSec: clamp(Math.round(Number(e.restSec) || 90), 15, 600),
          note: (e.note || '').trim(),
        };
      }),
    })),
  };
}

/** Plan speichern (bereinigt). activate: als aktiven Plan setzen. Gibt gespeicherten Plan zurück. */
export function savePlan(plan, { activate = false } = {}) {
  const saved = store.put('plans', sanitizePlan(plan));
  if (activate) setActivePlan(saved.id);
  return saved;
}

/** "3 × 8–12" – bei Halteübungen (Plank …) sind es Sekunden: "3 × 30–60 s" */
export function formatSetsReps(pe) {
  const reps = pe.repsMin === pe.repsMax ? `${pe.repsMin}` : `${pe.repsMin}–${pe.repsMax}`;
  const timed = pe.exerciseId && getExercise(pe.exerciseId).timed;
  return `${pe.sets} × ${reps}${timed ? ' s' : ''}`;
}
