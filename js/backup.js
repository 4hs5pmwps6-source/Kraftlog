// Sicherung prüfen und bereinigen (Import).
//
// Eine Sicherungsdatei ist fremder Inhalt: Sie kann beschädigt, von Hand bearbeitet oder absichtlich manipuliert sein
// (z. B. eine „fertige Plan-Sicherung“ aus einem Forum). Deshalb wird jede Datei VOR dem Import vollständig geprüft
// und auf das bekannte Datenmodell zurückgeschnitten – erst danach schreibt store.importAll() (ganz oder gar nicht).
//
//   sanitizeBackup(data) → { app, format, exportedAt?, collections: { workouts: [...], ... }, meta: { ... } }
//   wirft BackupError (deutsche Meldung) bei ungültiger Datei; die vorhandenen Daten bleiben dann unverändert.
//
// Regeln:
//   - nur bekannte Sammlungen und Meta-Schlüssel, nur bekannte Felder (Whitelist); Unbekanntes fällt weg
//   - Schlüssel __proto__ / constructor / prototype werden nie übernommen
//   - Typen werden streng geprüft: Texte sind immer Strings (gekürzt), Zahlen endlich und begrenzt, IDs Strings
//   - kaputte Datensätze (kein Objekt, ungültige ID, fehlende Pflichtwerte) → ganze Datei wird abgelehnt
//   - fehlerhafte Einzelfelder werden verworfen bzw. durch sichere Standardwerte ersetzt
//   - Größen sind begrenzt (Anzahl Einträge, Textlängen, Verschachtelung)
// Die Funktion ist idempotent: sanitizeBackup(sanitizeBackup(x)) ergibt dasselbe wie sanitizeBackup(x).
//
// Hinweis: Die Imports unten werden nur innerhalb von Funktionen benutzt (zirkuläre Abhängigkeit store ↔ exercises).

import { MUSCLES, EQUIPMENT } from './data/exercises.js';
import { FOOD_CATEGORIES } from './data/foods.js';
import { ACTIVITY_LEVELS, GOALS, uid } from './util.js';

export class BackupError extends Error {
  constructor(message) {
    super(message);
    this.name = 'BackupError';
  }
}

export const BACKUP_COLLECTIONS = ['workouts', 'plans', 'foodLog', 'foods', 'bodyweight', 'exercises'];

const LABELS = {
  workouts: 'Trainings', plans: 'Pläne', foodLog: 'Ernährungstagebuch', foods: 'Eigene Lebensmittel',
  bodyweight: 'Körpergewicht', exercises: 'Eigene Übungen',
};

/** Höchstzahl Einträge je Sammlung (weit über realistischer Nutzung, schützt vor absichtlich riesigen Dateien). */
const MAX_ROWS = { workouts: 20000, plans: 2000, foodLog: 200000, foods: 10000, bodyweight: 50000, exercises: 5000 };

const MAX_TS = 4102444800000; // 01.01.2100
const ID_RE = /^[A-Za-z0-9_.:-]{1,100}$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const MSG_NOT_BACKUP = 'Diese Datei ist keine KraftLog-Sicherung.';
const MSG_NEWER = 'Diese Sicherung stammt aus einer neueren KraftLog-Version. Bitte aktualisiere die App.';
const MSG_UNCHANGED = 'Deine aktuellen Daten wurden nicht verändert.';

const broken = (where) => new BackupError(`Die Sicherung ist beschädigt (${where}) und kann nicht importiert werden. ${MSG_UNCHANGED}`);

// ---------------------------------------------------------------------------
// Grundbausteine – geben den bereinigten Wert zurück oder undefined (= Feld verwerfen)
// ---------------------------------------------------------------------------

const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** Einfaches Objekt (kein Array, keine Klasse). */
function isObj(v) {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

/** Eigenes Feld lesen (nie aus der Prototypkette). */
const get = (o, k) => (isObj(o) && hasOwn(o, k) ? o[k] : undefined);

function str(v, max) {
  return typeof v === 'string' ? (v.length > max ? v.slice(0, max) : v) : undefined;
}

function num(v, min, max) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
  return Math.min(max, Math.max(min, v));
}

function int(v, min, max) {
  const n = num(v, min, max);
  return n === undefined ? undefined : Math.round(n);
}

/** Zahl nur im erlaubten Bereich übernehmen, sonst verwerfen (für Profil/Einstellungen: lieber neu eingeben). */
function range(v, min, max, integer = false) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) return undefined;
  return integer ? Math.round(v) : v;
}

const bool = (v) => (typeof v === 'boolean' ? v : undefined);

const oneOf = (v, list) => (typeof v === 'string' && list.includes(v) ? v : undefined);

/** Zeitstempel (ms); außerhalb des Bereichs → verwerfen (nicht begrenzen). */
const ts = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_TS ? Math.round(v) : undefined);

/** IDs sind immer Strings aus harmlosen Zeichen (Zahlen werden zu Strings). */
function id(v) {
  if (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0) v = String(v);
  return typeof v === 'string' && ID_RE.test(v) ? v : undefined;
}

/** null bleibt null, sonst wie fn. */
const nullable = (fn) => (v, ...a) => (v === null ? null : fn(v, ...a));

function dateKey(v) {
  if (typeof v !== 'string') return undefined;
  const m = v.match(DATE_RE);
  if (!m) return undefined;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(y, mo - 1, d);
  return y >= 1900 && y <= 2100 && dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d ? v : undefined;
}

/** Setzt out[key], wenn der Wert gültig ist. */
function put(out, key, value) {
  if (value !== undefined) out[key] = value;
}

/** Array bereinigen: ungültige Elemente fallen weg, Länge begrenzt. */
function list(v, max, fn) {
  if (!Array.isArray(v)) return undefined;
  const out = [];
  for (let i = 0; i < v.length && out.length < max; i++) {
    const x = fn(v[i], i);
    if (x !== undefined) out.push(x);
  }
  return out;
}

const stamps = (src, out) => {
  put(out, 'createdAt', ts(get(src, 'createdAt')));
  put(out, 'updatedAt', ts(get(src, 'updatedAt')));
  return out;
};

/**
 * Beliebiger JSON-Wert (für API-Nachrichten im Claude-Chat, die unverändert zurückgeschickt werden müssen):
 * nur JSON-Typen, keine gefährlichen Schlüssel, begrenzte Tiefe/Größe. Überschreitung → undefined (ganzer Wert fällt weg).
 */
function jsonValue(v, budget, depth = 0) {
  if (--budget.nodes < 0 || depth > 32) return undefined;
  if (v === null || typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'string') return v.length <= budget.maxStr ? v : undefined;
  if (Array.isArray(v)) {
    if (v.length > 2000) return undefined;
    const out = [];
    for (const x of v) {
      const c = jsonValue(x, budget, depth + 1);
      if (c === undefined) return undefined;
      out.push(c);
    }
    return out;
  }
  if (isObj(v)) {
    const keys = Object.keys(v);
    if (keys.length > 500) return undefined;
    const out = {};
    for (const k of keys) {
      if (FORBIDDEN_KEYS.has(k) || k.length > 200) continue;
      const c = jsonValue(v[k], budget, depth + 1);
      if (c === undefined) return undefined;
      out[k] = c;
    }
    return out;
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Sammlungen
// ---------------------------------------------------------------------------

const SET_TYPES = ['normal', 'warmup', 'drop', 'failure'];
const MEALS = ['fruehstueck', 'mittag', 'abend', 'snack'];

/** Satz. active: laufendes Training (leere Werte erlaubt, Vorbelegung `pre`). */
function workoutSet(s, active) {
  if (!isObj(s)) return undefined;
  const fallback = active ? null : 0;
  const weight = get(s, 'weight');
  const reps = get(s, 'reps');
  const out = {
    id: id(get(s, 'id')) || uid('s_'),
    weight: weight === null ? fallback : (num(weight, 0, 2000) ?? fallback),
    reps: reps === null ? fallback : (int(reps, 0, 10000) ?? fallback),
    done: get(s, 'done') === true,
    type: oneOf(get(s, 'type'), SET_TYPES) || 'normal',
  };
  if (active) {
    const pre = get(s, 'pre');
    if (isObj(pre)) {
      out.pre = {
        weight: nullable(num)(get(pre, 'weight'), 0, 2000) ?? null,
        reps: nullable(int)(get(pre, 'reps'), 0, 10000) ?? null,
      };
    }
  }
  return out;
}

function workoutExercise(e, active) {
  if (!isObj(e)) return undefined;
  const exerciseId = id(get(e, 'exerciseId'));
  if (!exerciseId) return undefined;
  const out = { id: id(get(e, 'id')) || uid('we_'), exerciseId };
  put(out, 'note', str(get(e, 'note'), 2000));
  put(out, 'restSec', nullable(int)(get(e, 'restSec'), 0, 3600));
  put(out, 'repsMin', nullable(int)(get(e, 'repsMin'), 0, 10000));
  put(out, 'repsMax', nullable(int)(get(e, 'repsMax'), 0, 10000));
  if (active) put(out, 'tipDismissed', bool(get(e, 'tipDismissed')));
  out.sets = list(get(e, 'sets'), 50, (s) => workoutSet(s, active)) || [];
  return out;
}

/** Training (abgeschlossen) bzw. laufendes Training (active). undefined = Struktur kaputt. */
function workout(w, active = false) {
  if (!isObj(w)) return undefined;
  const wid = id(get(w, 'id'));
  const startedAt = ts(get(w, 'startedAt'));
  const exercises = get(w, 'exercises');
  if (!wid || startedAt === undefined || !Array.isArray(exercises)) return undefined;
  const out = { id: wid, name: str(get(w, 'name'), 120) ?? 'Training', startedAt };
  if (!active) {
    const endedAt = ts(get(w, 'endedAt'));
    if (endedAt === undefined || endedAt < startedAt) return undefined;
    out.endedAt = endedAt;
  }
  put(out, 'planId', nullable(id)(get(w, 'planId')));
  put(out, 'planDayId', nullable(id)(get(w, 'planDayId')));
  put(out, 'notes', str(get(w, 'notes'), 10000));
  out.exercises = list(exercises, 60, (e) => workoutExercise(e, active));
  return stamps(w, out);
}

function planExercise(e) {
  if (!isObj(e)) return undefined;
  const exerciseId = id(get(e, 'exerciseId'));
  if (!exerciseId) return undefined;
  const repsMin = int(get(e, 'repsMin'), 1, 600) ?? 8;
  return {
    id: id(get(e, 'id')) || uid('pe_'),
    exerciseId,
    sets: int(get(e, 'sets'), 1, 12) ?? 3,
    repsMin,
    repsMax: Math.max(repsMin, int(get(e, 'repsMax'), 1, 600) ?? repsMin),
    restSec: int(get(e, 'restSec'), 15, 600) ?? 90,
    note: str(get(e, 'note'), 2000) ?? '',
  };
}

function planDay(d, i) {
  if (!isObj(d)) return undefined;
  const out = {
    id: id(get(d, 'id')) || uid('day_'),
    name: str(get(d, 'name'), 60) ?? `Tag ${i + 1}`,
  };
  put(out, 'focus', str(get(d, 'focus'), 120));
  out.exercises = list(get(d, 'exercises'), 40, planExercise) || [];
  return out;
}

function plan(p) {
  if (!isObj(p)) return undefined;
  const pid = id(get(p, 'id'));
  const days = get(p, 'days');
  if (!pid || !Array.isArray(days)) return undefined;
  const out = { id: pid, name: str(get(p, 'name'), 80) ?? 'Mein Plan' };
  put(out, 'description', str(get(p, 'description'), 5000));
  put(out, 'source', oneOf(get(p, 'source'), ['manual', 'assistent', 'claude']));
  put(out, 'goal', oneOf(get(p, 'goal'), GOALS.map((g) => g.key)));
  put(out, 'progression', str(get(p, 'progression'), 10000));
  put(out, 'notes', str(get(p, 'notes'), 10000));
  out.days = list(days, 14, planDay);
  return stamps(p, out);
}

const kcalNum = (v) => num(v, 0, 100000) ?? 0;
const macroNum = (v) => num(v, 0, 10000) ?? 0;

function foodLogEntry(e) {
  if (!isObj(e)) return undefined;
  const eid = id(get(e, 'id'));
  const date = dateKey(get(e, 'date'));
  if (!eid || !date) return undefined;
  const out = {
    id: eid,
    date,
    meal: oneOf(get(e, 'meal'), MEALS) || 'snack',
    name: str(get(e, 'name'), 120) ?? 'Eintrag',
    amount: num(get(e, 'amount'), 0, 100000) ?? 0,
    unit: str(get(e, 'unit'), 30) ?? 'g',
    kcal: kcalNum(get(e, 'kcal')),
    protein: macroNum(get(e, 'protein')),
    carbs: macroNum(get(e, 'carbs')),
    fat: macroNum(get(e, 'fat')),
  };
  put(out, 'foodId', id(get(e, 'foodId')));
  const portion = get(e, 'portion');
  if (isObj(portion)) {
    const p = { label: str(get(portion, 'label'), 40) ?? 'Portion', amount: num(get(portion, 'amount'), 0, 100000) ?? 0 };
    put(p, 'count', num(get(portion, 'count'), 0, 1000));
    out.portion = p;
  }
  put(out, 'quick', bool(get(e, 'quick')));
  put(out, 'source', oneOf(get(e, 'source'), ['claude']));
  return stamps(e, out);
}

function food(f) {
  if (!isObj(f)) return undefined;
  const fid = id(get(f, 'id'));
  if (!fid) return undefined;
  const out = {
    id: fid,
    name: str(get(f, 'name'), 80) ?? 'Lebensmittel',
    kcal: num(get(f, 'kcal'), 0, 1000) ?? 0,
    protein: num(get(f, 'protein'), 0, 100) ?? 0,
    carbs: num(get(f, 'carbs'), 0, 100) ?? 0,
    fat: num(get(f, 'fat'), 0, 100) ?? 0,
    unit: oneOf(get(f, 'unit'), ['g', 'ml']) || 'g',
    portions: list(get(f, 'portions'), 20, (p) => {
      if (!isObj(p)) return undefined;
      const amount = num(get(p, 'amount'), 0, 100000);
      return amount > 0 ? { label: str(get(p, 'label'), 40) ?? 'Portion', amount } : undefined;
    }) || [],
    category: oneOf(get(f, 'category'), Object.keys(FOOD_CATEGORIES)) || 'eigene',
  };
  put(out, 'tags', str(get(f, 'tags'), 300));
  put(out, 'custom', bool(get(f, 'custom')));
  return stamps(f, out);
}

function bodyweight(b) {
  if (!isObj(b)) return undefined;
  const bid = id(get(b, 'id'));
  const date = dateKey(get(b, 'date'));
  const kg = get(b, 'kg');
  if (!bid || !date || typeof kg !== 'number' || !(kg >= 20 && kg <= 400)) return undefined;
  return stamps(b, { id: bid, date, kg });
}

function exercise(e) {
  if (!isObj(e)) return undefined;
  const eid = id(get(e, 'id'));
  if (!eid) return undefined;
  const muscles = Object.keys(MUSCLES);
  const out = {
    id: eid,
    name: str(get(e, 'name'), 80) ?? 'Eigene Übung',
    muscle: oneOf(get(e, 'muscle'), muscles) || 'bauch',
    secondary: list(get(e, 'secondary'), 12, (m) => oneOf(m, muscles)) || [],
    equipment: oneOf(get(e, 'equipment'), Object.keys(EQUIPMENT)) || 'koerpergewicht',
    kind: oneOf(get(e, 'kind'), ['compound', 'isolation']) || 'compound',
    bw: get(e, 'bw') === true,
    custom: true,
  };
  put(out, 'timed', bool(get(e, 'timed')));
  put(out, 'aliases', list(get(e, 'aliases'), 20, (a) => str(a, 60)));
  return stamps(e, out);
}

const ROW = { workouts: (r) => workout(r, false), plans: plan, foodLog: foodLogEntry, foods: food, bodyweight, exercises: exercise };

// ---------------------------------------------------------------------------
// Meta (Einstellungen & Zustand). Ungültige Werte fallen einzeln weg – die Datei wird deshalb nicht abgelehnt.
// ---------------------------------------------------------------------------

function obj(v, fn) { return isObj(v) ? fn(v) : undefined; }

const META = {
  onboarded: (v) => (v === true ? true : undefined),

  profile: (v) => obj(v, (p) => {
    const out = {};
    put(out, 'name', str(get(p, 'name'), 40));
    put(out, 'sex', oneOf(get(p, 'sex'), ['m', 'w']));
    put(out, 'birthYear', range(get(p, 'birthYear'), 1900, 2100, true));
    put(out, 'heightCm', range(get(p, 'heightCm'), 80, 260));
    put(out, 'weightKg', range(get(p, 'weightKg'), 20, 400));
    put(out, 'activity', oneOf(get(p, 'activity'), ACTIVITY_LEVELS.map((a) => a.key)));
    put(out, 'goal', oneOf(get(p, 'goal'), GOALS.map((g) => g.key)));
    put(out, 'experience', oneOf(get(p, 'experience'), ['anfaenger', 'fortgeschritten', 'profi']));
    put(out, 'trainingDays', range(get(p, 'trainingDays'), 1, 7, true));
    put(out, 'sessionMinutes', range(get(p, 'sessionMinutes'), 10, 240, true));
    put(out, 'equipment', oneOf(get(p, 'equipment'), ['studio', 'zuhause', 'koerpergewicht']));
    put(out, 'limitations', str(get(p, 'limitations'), 2000));
    return out;
  }),

  // Der API-Schlüssel wird NIE aus einer Datei übernommen (store.importAll behält den vorhandenen).
  settings: (v) => obj(v, (s) => {
    const out = {};
    put(out, 'defaultRest', range(get(s, 'defaultRest'), 10, 900, true));
    put(out, 'weightStep', range(get(s, 'weightStep'), 0.25, 20));
    put(out, 'sound', bool(get(s, 'sound')));
    put(out, 'autoRest', bool(get(s, 'autoRest')));
    const model = str(get(s, 'aiModel'), 80);
    if (model && /^claude-[a-z0-9.-]+$/.test(model)) out.aiModel = model;
    put(out, 'theme', oneOf(get(s, 'theme'), ['auto', 'light', 'dark']));
    return out;
  }),

  activeWorkout: (v) => workout(v, true),

  activePlanId: (v) => id(v), // zusätzlich geprüft: Plan muss in der Sicherung existieren

  restTimer: (v) => obj(v, (t) => {
    const endAt = ts(get(t, 'endAt'));
    if (endAt === undefined) return undefined;
    return { endAt, total: int(get(t, 'total'), 1, 36000) ?? 1, label: str(get(t, 'label'), 120) ?? '' };
  }),

  trStopwatch: (v) => obj(v, (s) => ({
    running: get(s, 'running') === true,
    startedAt: ts(get(s, 'startedAt')) ?? 0,
    base: num(get(s, 'base'), 0, 1e10) ?? 0,
    laps: list(get(s, 'laps'), 500, (x) => num(x, 0, 1e10)) || [],
  })),

  nutritionTargets: (v) => obj(v, (t) => {
    const out = { auto: get(t, 'auto') !== false };
    put(out, 'kcal', range(get(t, 'kcal'), 0, 20000, true));
    put(out, 'protein', range(get(t, 'protein'), 0, 2000, true));
    put(out, 'carbs', range(get(t, 'carbs'), 0, 5000, true));
    put(out, 'fat', range(get(t, 'fat'), 0, 2000, true));
    return out;
  }),

  lastBackupAt: (v) => ts(v),

  coachDraft: (v) => obj(v, (d) => {
    const out = {};
    put(out, 'goal', str(get(d, 'goal'), 30));
    put(out, 'days', range(get(d, 'days'), 1, 7, true));
    put(out, 'minutes', range(get(d, 'minutes'), 10, 240, true));
    put(out, 'experience', str(get(d, 'experience'), 30));
    put(out, 'equipment', str(get(d, 'equipment'), 30));
    put(out, 'limitations', str(get(d, 'limitations'), 2000));
    put(out, 'wishes', str(get(d, 'wishes'), 2000));
    put(out, 'includeData', bool(get(d, 'includeData')));
    const ho = get(d, 'handoff');
    if (ho === null) out.handoff = null;
    else if (isObj(ho)) {
      const url = str(get(ho, 'url'), 20000);
      const h = { at: ts(get(ho, 'at')) ?? 0, prompt: str(get(ho, 'prompt'), 200000) ?? '', copied: nullable(bool)(get(ho, 'copied')) ?? null };
      // Nur Links zu claude.ai – alles andere (javascript:, fremde Seiten) wird verworfen; die App baut den Link neu.
      if (url && url.startsWith('https://claude.ai/')) h.url = url;
      out.handoff = h;
    }
    put(out, 'pasted', str(get(d, 'pasted'), 200000));
    const ov = get(d, 'overrides');
    if (isObj(ov)) {
      const o = {};
      for (const k of Object.keys(ov).slice(0, 1000)) {
        if (FORBIDDEN_KEYS.has(k) || k.length > 40) continue;
        const x = ov[k];
        if (isObj(x) && get(x, 'remove') === true) o[k] = { remove: true };
        else if (isObj(x) && id(get(x, 'id'))) o[k] = { id: id(get(x, 'id')) };
      }
      out.overrides = o;
    }
    put(out, 'planName', str(get(d, 'planName'), 80));
    return out;
  }),

  // Claude-Chat: API-Verlauf muss unverändert bleiben (Signaturen der Denkblöcke) → Struktur prüfen, Inhalte nur
  // als JSON-Werte übernehmen. Ist etwas faul, fällt der ganze Chat weg (er ist nur ein Gesprächsverlauf).
  coachChat: (v) => obj(v, (c) => {
    const messages = get(c, 'messages');
    const cid = id(get(c, 'id'));
    if (!cid || !Array.isArray(messages) || messages.length > 500) return undefined;
    const budget = { nodes: 500000, maxStr: 1000000 };
    const out = { id: cid, system: str(get(c, 'system'), 1000000) ?? '', messages: [] };
    put(out, 'startedAt', ts(get(c, 'startedAt')));
    for (const m of messages) {
      if (!isObj(m)) return undefined;
      const role = oneOf(get(m, 'role'), ['user', 'assistant']);
      const content = get(m, 'content');
      if (!role) return undefined;
      if (typeof content === 'string') {
        if (content.length > budget.maxStr) return undefined;
        out.messages.push({ role, content });
        continue;
      }
      if (!Array.isArray(content)) return undefined;
      const blocks = [];
      for (const b of content) {
        if (!isObj(b) || typeof get(b, 'type') !== 'string') return undefined;
        const type = get(b, 'type');
        // Felder, die angezeigt oder ausgewertet werden, müssen den richtigen Typ haben.
        if (type === 'text' && typeof get(b, 'text') !== 'string') return undefined;
        if (type === 'tool_use' && (typeof get(b, 'id') !== 'string' || typeof get(b, 'name') !== 'string')) return undefined;
        const copy = jsonValue(b, budget);
        if (copy === undefined) return undefined;
        blocks.push(copy);
      }
      out.messages.push({ role, content: blocks });
    }
    const adopted = get(c, 'adopted');
    out.adopted = {};
    if (isObj(adopted)) {
      for (const k of Object.keys(adopted).slice(0, 1000)) {
        if (FORBIDDEN_KEYS.has(k) || k.length > 200) continue;
        const pid = id(adopted[k]);
        if (pid) out.adopted[k] = pid;
      }
    }
    const pending = get(c, 'pending');
    out.pending = isObj(pending) && typeof get(pending, 'text') === 'string' ? { text: str(get(pending, 'text'), 100000) } : null;
    const error = get(c, 'error');
    out.error = isObj(error) && typeof get(error, 'message') === 'string'
      ? { message: str(get(error, 'message'), 500), kind: str(get(error, 'kind'), 30) ?? 'unknown' }
      : null;
    return out;
  }),
};

// ---------------------------------------------------------------------------
// Einstieg
// ---------------------------------------------------------------------------

/**
 * Prüft eine eingelesene Sicherung (Ergebnis von JSON.parse) und gibt eine bereinigte Kopie zurück.
 * Wirft BackupError mit verständlicher deutscher Meldung, wenn die Datei nicht importiert werden kann.
 */
export function sanitizeBackup(data) {
  if (!isObj(data) || get(data, 'app') !== 'KraftLog') throw new BackupError(MSG_NOT_BACKUP);
  const collections = get(data, 'collections');
  if (!isObj(collections)) throw new BackupError(MSG_NOT_BACKUP);
  const format = get(data, 'format');
  if (format !== undefined && Number(format) > 1) throw new BackupError(MSG_NEWER);
  const meta = get(data, 'meta');
  if (meta != null && !isObj(meta)) throw broken('Einstellungen');

  const out = { app: 'KraftLog', format: 1, collections: {}, meta: {} };
  const exportedAt = str(get(data, 'exportedAt'), 40);
  if (exportedAt && !Number.isNaN(Date.parse(exportedAt))) out.exportedAt = exportedAt;

  // Sammlungen: jede Zeile muss gültig sein – sonst wird die ganze Datei abgelehnt (kein halber Import).
  for (const c of BACKUP_COLLECTIONS) {
    const rows = get(collections, c);
    if (rows == null) { out.collections[c] = []; continue; }
    if (!Array.isArray(rows)) throw broken(LABELS[c]);
    if (rows.length > MAX_ROWS[c]) {
      throw new BackupError(`Die Sicherung enthält ungewöhnlich viele Einträge (${LABELS[c]}) und kann nicht importiert werden. ${MSG_UNCHANGED}`);
    }
    const seen = new Map();
    for (let i = 0; i < rows.length; i++) {
      const row = ROW[c](rows[i]);
      if (row === undefined) throw broken(`${LABELS[c]}, Eintrag ${i + 1}`);
      seen.set(row.id, row); // doppelte ID: der letzte Eintrag gilt (wie beim Speichern)
    }
    out.collections[c] = [...seen.values()];
  }

  // Meta: nur bekannte Schlüssel.
  if (meta) {
    for (const k of Object.keys(META)) {
      const v = get(meta, k);
      if (v === undefined || v === null) continue;
      const clean = META[k](v);
      if (clean !== undefined) out.meta[k] = clean;
    }
  }
  if (out.meta.activePlanId && !out.collections.plans.some((p) => p.id === out.meta.activePlanId)) delete out.meta.activePlanId;
  return out;
}
