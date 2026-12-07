// Demo-Daten für Tests/Screenshots. Läuft im Browser-Kontext (page.evaluate(seed)) – daher selbstständig.
export async function seed() {
  const { store } = await import('./js/store.js');
  const { savePlan, setActivePlan } = await import('./js/plan-utils.js');
  const { dateKey } = await import('./js/util.js');

  store.setMeta('onboarded', true);
  store.updateProfile({ name: 'Alex', sex: 'm', birthYear: 1990, heightCm: 182, weightKg: 84, activity: 'mittel', goal: 'aufbau', experience: 'fortgeschritten', trainingDays: 4, equipment: 'studio', sessionMinutes: 60 });

  const plan = savePlan({
    name: 'Oberkörper / Unterkörper',
    description: '4 Tage pro Woche, Fokus Muskelaufbau mit doppelter Progression.',
    source: 'claude',
    days: [
      { name: 'Oberkörper A', exercises: [
        { exerciseId: 'bankdruecken', sets: 4, repsMin: 6, repsMax: 8, restSec: 150 },
        { exerciseId: 'rudern_lh', sets: 4, repsMin: 8, repsMax: 10, restSec: 120 },
        { exerciseId: 'schulterdruecken_kh', sets: 3, repsMin: 8, repsMax: 12, restSec: 90 },
        { exerciseId: 'latzug', sets: 3, repsMin: 10, repsMax: 12, restSec: 90 },
        { exerciseId: 'curls_kh', sets: 3, repsMin: 10, repsMax: 15, restSec: 60 },
        { exerciseId: 'trizepsdruecken_kabel', sets: 3, repsMin: 10, repsMax: 15, restSec: 60 },
      ] },
      { name: 'Unterkörper A', exercises: [
        { exerciseId: 'kniebeuge', sets: 4, repsMin: 5, repsMax: 8, restSec: 180 },
        { exerciseId: 'rumaenisches_kh', sets: 3, repsMin: 8, repsMax: 10, restSec: 150 },
        { exerciseId: 'beinpresse', sets: 3, repsMin: 10, repsMax: 12, restSec: 120 },
        { exerciseId: 'beinbeuger_liegend', sets: 3, repsMin: 10, repsMax: 15, restSec: 75 },
        { exerciseId: 'wadenheben_stehend', sets: 4, repsMin: 10, repsMax: 15, restSec: 60 },
      ] },
      { name: 'Oberkörper B', exercises: [
        { exerciseId: 'schraegbank_kh', sets: 4, repsMin: 8, repsMax: 10, restSec: 120 },
        { exerciseId: 'klimmzuege', sets: 4, repsMin: 6, repsMax: 10, restSec: 120 },
        { exerciseId: 'seitheben', sets: 4, repsMin: 12, repsMax: 15, restSec: 60 },
        { exerciseId: 'kabelrudern', sets: 3, repsMin: 10, repsMax: 12, restSec: 90 },
        { exerciseId: 'face_pulls', sets: 3, repsMin: 12, repsMax: 15, restSec: 60 },
      ] },
      { name: 'Unterkörper B', exercises: [
        { exerciseId: 'kreuzheben', sets: 3, repsMin: 4, repsMax: 6, restSec: 180 },
        { exerciseId: 'bulgarian_split', sets: 3, repsMin: 8, repsMax: 10, restSec: 90 },
        { exerciseId: 'beinstrecker', sets: 3, repsMin: 12, repsMax: 15, restSec: 60 },
        { exerciseId: 'hip_thrust', sets: 3, repsMin: 8, repsMax: 12, restSec: 90 },
        { exerciseId: 'plank', sets: 3, repsMin: 1, repsMax: 1, restSec: 60 },
      ] },
    ],
  });
  setActivePlan(plan.id);
  savePlan({ name: 'Ganzkörper 3×', description: 'Einfacher Ganzkörperplan', source: 'assistent', days: [
    { name: 'Ganzkörper A', exercises: [{ exerciseId: 'kniebeuge', sets: 3, repsMin: 8, repsMax: 10, restSec: 120 }, { exerciseId: 'bankdruecken', sets: 3, repsMin: 8, repsMax: 10, restSec: 120 }] },
  ] });

  // 6 Wochen Trainings, 4×/Woche, mit Progression
  const startWeights = { bankdruecken: 70, rudern_lh: 60, schulterdruecken_kh: 20, latzug: 55, curls_kh: 12, trizepsdruecken_kabel: 25,
    kniebeuge: 90, rumaenisches_kh: 80, beinpresse: 160, beinbeuger_liegend: 40, wadenheben_stehend: 70,
    schraegbank_kh: 26, klimmzuege: 0, seitheben: 8, kabelrudern: 55, face_pulls: 20,
    kreuzheben: 120, bulgarian_split: 16, beinstrecker: 45, hip_thrust: 90, plank: 0 };
  const now = new Date();
  const workouts = [];
  let dayIdx = 0;
  for (let week = 6; week >= 0; week--) {
    for (const offset of [0, 1, 3, 4]) { // Mo, Di, Do, Fr
      const d = new Date(now);
      d.setDate(d.getDate() - week * 7 - ((d.getDay() + 6) % 7) + offset);
      d.setHours(18, 5, 0, 0);
      if (d > now) continue;
      const day = plan.days[dayIdx % 4];
      dayIdx++;
      const prog = 6 - week;
      const exercises = day.exercises.map((pe, i) => {
        const base = startWeights[pe.exerciseId] ?? 20;
        const w = base === 0 ? 0 : Math.round((base + prog * (base > 60 ? 2.5 : 1)) / 1.25) * 1.25;
        return {
          id: 'we_' + week + '_' + offset + '_' + i,
          exerciseId: pe.exerciseId,
          restSec: pe.restSec,
          sets: Array.from({ length: pe.sets }, (_, s) => ({
            id: `s_${week}_${offset}_${i}_${s}`, weight: w, reps: Math.max(pe.repsMin, pe.repsMax - s - (week % 2)), done: true, type: 'normal',
          })),
        };
      });
      const startedAt = d.getTime();
      workouts.push({ name: day.name, planId: plan.id, planDayId: day.id, startedAt, endedAt: startedAt + (55 + (dayIdx % 4) * 6) * 60000, exercises, notes: '' });
    }
  }
  store.putMany('workouts', workouts);

  // Körpergewicht
  const bw = [];
  for (let i = 42; i >= 0; i -= 3) {
    const d = new Date(now); d.setDate(d.getDate() - i);
    bw.push({ date: dateKey(d), kg: Math.round((82.2 + (42 - i) * 0.045 + Math.sin(i) * 0.3) * 10) / 10 });
  }
  store.putMany('bodyweight', bw);

  // Ernährung heute & gestern
  const today = dateKey(now);
  const y = new Date(now); y.setDate(y.getDate() - 1);
  const yesterday = dateKey(y);
  const entries = [];
  for (const date of [yesterday, today]) {
    entries.push(
      { date, meal: 'fruehstueck', name: 'Haferflocken', amount: 80, unit: 'g', kcal: 300, protein: 11, carbs: 47, fat: 6 },
      { date, meal: 'fruehstueck', name: 'Milch 1,5 %', amount: 250, unit: 'ml', kcal: 118, protein: 8.5, carbs: 12, fat: 3.8 },
      { date, meal: 'mittag', name: 'Hähnchenbrust', amount: 200, unit: 'g', kcal: 220, protein: 46, carbs: 0, fat: 3 },
      { date, meal: 'mittag', name: 'Reis (gekocht)', amount: 250, unit: 'g', kcal: 325, protein: 6.5, carbs: 70, fat: 0.8 },
    );
  }
  entries.push({ date: yesterday, meal: 'abend', name: 'Magerquark', amount: 250, unit: 'g', kcal: 168, protein: 30, carbs: 10, fat: 0.5 });
  store.putMany('foodLog', entries);
  await new Promise((r) => setTimeout(r, 300));
}
