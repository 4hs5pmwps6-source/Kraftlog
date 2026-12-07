// Allgemeine Hilfsfunktionen (keine DOM-Abhängigkeiten).

export function uid(prefix = '') {
  const rnd = (crypto && crypto.getRandomValues)
    ? Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('')
    : Math.random().toString(16).slice(2) + Math.random().toString(16).slice(2);
  return prefix + Date.now().toString(36) + rnd.slice(0, 10);
}

// ---------- Datum & Zeit ----------

/** Lokaler Tagesschlüssel 'YYYY-MM-DD' (nicht UTC!). */
export function dateKey(d = new Date()) {
  const date = d instanceof Date ? d : new Date(d);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function todayKey() { return dateKey(new Date()); }

/** 'YYYY-MM-DD' -> Date (lokale Mitternacht). */
export function parseDateKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(key, n) {
  const d = parseDateKey(key);
  d.setDate(d.getDate() + n);
  return dateKey(d);
}

/** Montag der Woche (lokal) als dateKey. */
export function weekStartKey(d = new Date()) {
  const date = d instanceof Date ? new Date(d) : parseDateKey(d);
  const day = (date.getDay() + 6) % 7; // 0 = Montag
  date.setDate(date.getDate() - day);
  return dateKey(date);
}

const fmtDate = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
const fmtDateShort = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'short' });
const fmtWeekday = new Intl.DateTimeFormat('de-DE', { weekday: 'long' });
const fmtWeekdayShort = new Intl.DateTimeFormat('de-DE', { weekday: 'short' });
const fmtTime = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });

export function formatDate(d) { return fmtDate.format(toDate(d)); }
export function formatDateShort(d) { return fmtDateShort.format(toDate(d)); }
export function formatWeekday(d) { return fmtWeekday.format(toDate(d)); }
export function formatWeekdayShort(d) { return fmtWeekdayShort.format(toDate(d)); }
export function formatTime(d) { return fmtTime.format(toDate(d)); }

/** "Heute", "Gestern", "Mo., 3. Nov." */
export function formatRelativeDay(d) {
  const key = typeof d === 'string' && d.length === 10 ? d : dateKey(toDate(d));
  const today = todayKey();
  if (key === today) return 'Heute';
  if (key === addDays(today, -1)) return 'Gestern';
  if (key === addDays(today, 1)) return 'Morgen';
  const date = parseDateKey(key);
  return `${fmtWeekdayShort.format(date)}, ${fmtDateShort.format(date)}`;
}

function toDate(d) {
  if (d instanceof Date) return d;
  if (typeof d === 'string' && d.length === 10) return parseDateKey(d);
  return new Date(d);
}

/** Sekunden -> "1:05" bzw. "1:02:05". */
export function formatDuration(totalSec) {
  const s = Math.max(0, Math.round(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  return `${m}:${String(sec).padStart(2, '0')}`;
}

/** Sekunden -> "45 Min." / "1 Std. 5 Min." */
export function formatDurationLong(totalSec) {
  const min = Math.round(totalSec / 60);
  if (min < 60) return `${min} Min.`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} Std. ${m} Min.` : `${h} Std.`;
}

// ---------- Zahlen ----------

const nf0 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });

/** Zahl deutsch formatiert (Komma). digits: max. Nachkommastellen. */
export function fmtNum(n, digits = 1) {
  if (n == null || Number.isNaN(n)) return '–';
  return (digits === 0 ? nf0 : digits === 2 ? nf2 : nf1).format(n);
}

/** Akzeptiert "62,5" und "62.5". Gibt NaN zurück, wenn leer/ungültig. */
export function parseNum(str) {
  if (typeof str === 'number') return str;
  if (str == null) return NaN;
  const s = String(str).trim().replace(/\s/g, '').replace(',', '.');
  if (s === '') return NaN;
  return Number(s);
}

export function round(n, step = 1) { return Math.round(n / step) * step; }
export function clamp(n, min, max) { return Math.min(max, Math.max(min, n)); }
export function sum(arr, fn = (x) => x) { return arr.reduce((a, x) => a + (Number(fn(x)) || 0), 0); }

// ---------- Trainingsberechnungen ----------

/** Geschätztes 1RM (Epley). Bei 1 Wdh. = Gewicht. */
export function e1rm(weight, reps) {
  if (!weight || !reps) return 0;
  if (reps === 1) return weight;
  return weight * (1 + reps / 30);
}

/** Volumen eines Satzes in kg (Gewicht × Wdh.). Aufwärmsätze zählen nicht. */
export function setVolume(set) {
  if (!set || !set.done || set.type === 'warmup') return 0;
  return (Number(set.weight) || 0) * (Number(set.reps) || 0);
}

export function workoutVolume(workout) {
  return sum(workout.exercises || [], (ex) => sum(ex.sets || [], setVolume));
}

export function workoutSetCount(workout) {
  return sum(workout.exercises || [], (ex) => (ex.sets || []).filter((s) => s.done && s.type !== 'warmup').length);
}

// ---------- Ernährung ----------

export const ACTIVITY_LEVELS = [
  { key: 'sitzend', label: 'Kaum aktiv (Bürojob, wenig Bewegung)', factor: 1.2 },
  { key: 'leicht', label: 'Leicht aktiv (1–3× Training/Woche)', factor: 1.375 },
  { key: 'mittel', label: 'Aktiv (3–5× Training/Woche)', factor: 1.55 },
  { key: 'hoch', label: 'Sehr aktiv (6–7× Training/Woche)', factor: 1.725 },
  { key: 'extrem', label: 'Extrem aktiv (körperliche Arbeit + Training)', factor: 1.9 },
];

export const GOALS = [
  { key: 'aufbau', label: 'Muskelaufbau', kcalDelta: 300 },
  { key: 'kraft', label: 'Maximalkraft', kcalDelta: 200 },
  { key: 'erhalt', label: 'Gewicht halten / Fitness', kcalDelta: 0 },
  { key: 'definition', label: 'Fett verlieren (Definition)', kcalDelta: -500 },
];

/** Grundumsatz nach Mifflin-St Jeor. */
export function bmr({ sex, weightKg, heightCm, age }) {
  if (!weightKg || !heightCm || !age) return null;
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
  return sex === 'w' ? base - 161 : base + 5;
}

/**
 * Tagesziele aus Profil: { kcal, protein, carbs, fat } oder null, wenn Profil unvollständig.
 * Protein 2,0 g/kg (Definition 2,2), Fett 0,9 g/kg, Rest Kohlenhydrate.
 */
export function nutritionTargets(profile) {
  if (!profile) return null;
  const age = profile.birthYear ? new Date().getFullYear() - profile.birthYear : null;
  const b = bmr({ sex: profile.sex, weightKg: profile.weightKg, heightCm: profile.heightCm, age });
  if (!b) return null;
  const act = ACTIVITY_LEVELS.find((a) => a.key === profile.activity) || ACTIVITY_LEVELS[2];
  const goal = GOALS.find((g) => g.key === profile.goal) || GOALS[0];
  const kcal = Math.round((b * act.factor + goal.kcalDelta) / 10) * 10;
  const protein = Math.round(profile.weightKg * (goal.key === 'definition' ? 2.2 : 2.0));
  const fat = Math.round(profile.weightKg * 0.9);
  const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4));
  return { kcal, protein, carbs, fat };
}

// ---------- Sonstiges ----------

export function debounce(fn, ms = 300) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Für Suche: Kleinbuchstaben, Umlaute vereinheitlicht. */
export function normalize(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .trim();
}

export function deepClone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }

export function groupBy(arr, keyFn) {
  const m = new Map();
  for (const x of arr) {
    const k = keyFn(x);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(x);
  }
  return m;
}
