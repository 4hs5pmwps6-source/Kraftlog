// Lokale Datenhaltung: IndexedDB mit synchronem In-Memory-Cache.
// Alle Lesezugriffe sind synchron (aus dem Cache), Schreibzugriffe aktualisieren
// den Cache sofort, benachrichtigen Listener und speichern asynchron in IndexedDB.
//
// Sammlungen (Objekte mit Feld `id`):
//   workouts, plans, foodLog, foods, bodyweight, exercises
// Meta (Schlüssel/Wert): onboarded, profile, settings, activeWorkout, activePlanId, restTimer,
//   nutritionTargets, coachChat, coachDraft, lastBackupAt (Zeitpunkt der letzten Sicherung),
//   trStopwatch (Stoppuhr der Timer-Seite)

import { uid } from './util.js';

const DB_NAME = 'kraftlog';
const DB_VERSION = 1;
export const COLLECTIONS = ['workouts', 'plans', 'foodLog', 'foods', 'bodyweight', 'exercises'];
const META = 'meta';

export const DEFAULT_SETTINGS = {
  defaultRest: 90,        // Sekunden Pause zwischen Sätzen
  weightStep: 2.5,        // kg-Schritt bei +/- Knöpfen
  sound: true,            // Ton am Ende der Pause
  autoRest: true,         // Pausentimer startet automatisch nach abgehaktem Satz
  apiKey: '',             // Anthropic-API-Schlüssel für den KI-Coach (nur lokal gespeichert)
  aiModel: 'claude-opus-5-5',
  theme: 'auto',          // 'auto' | 'light' | 'dark'
};

const cache = { meta: new Map() };
for (const c of COLLECTIONS) cache[c] = new Map();

const listeners = new Map(); // key -> Set(fn)
let db = null;
let persistentOk = true;
let errorHandler = (err) => console.error('[store]', err);

function openDb() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in self)) { reject(new Error('IndexedDB nicht verfügbar')); return; }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const d = req.result;
      for (const c of COLLECTIONS) {
        if (!d.objectStoreNames.contains(c)) d.createObjectStore(c, { keyPath: 'id' });
      }
      if (!d.objectStoreNames.contains(META)) d.createObjectStore(META, { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Datenbank blockiert'));
  });
}

function readAll(storeName) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

const pendingWrites = new Set();

function write(storeName, op, value) {
  if (!db) return Promise.resolve();
  const p = new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const os = tx.objectStore(storeName);
    if (op === 'put') os.put(value);
    else if (op === 'delete') os.delete(value);
    else if (op === 'clear') os.clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transaktion abgebrochen'));
  }).catch((err) => { errorHandler(err); throw err; });
  pendingWrites.add(p);
  const done = () => pendingWrites.delete(p);
  p.then(done, done);
  return p;
}

function emit(keys, detail) {
  const list = Array.isArray(keys) ? keys : [keys];
  for (const k of [...list, '*']) {
    const set = listeners.get(k);
    if (!set) continue;
    for (const fn of [...set]) {
      try { fn(detail); } catch (e) { console.error(e); }
    }
  }
}

/** Nach Import/Löschen: alle Sammlungen und alle (alten wie neuen) Meta-Schlüssel benachrichtigen. */
function emitAll(oldMetaKeys, detail) {
  const metaKeys = new Set([...oldMetaKeys, ...cache.meta.keys()]);
  emit([...COLLECTIONS, 'meta', ...[...metaKeys].map((k) => 'meta:' + k)], detail);
}

function assertCollection(col) {
  if (!COLLECTIONS.includes(col)) throw new Error(`Unbekannte Sammlung: ${col}`);
}

export const store = {
  /** Muss einmal beim Start aufgerufen werden. */
  async init() {
    try {
      db = await openDb();
      for (const c of COLLECTIONS) {
        const rows = await readAll(c);
        for (const r of rows) cache[c].set(r.id, r);
      }
      const metaRows = await readAll(META);
      for (const r of metaRows) cache.meta.set(r.key, r.value);
    } catch (err) {
      persistentOk = false;
      db = null;
      errorHandler(err);
    }
    // Dauerhaften Speicher anfragen (schützt vor automatischem Löschen).
    try { await navigator.storage?.persist?.(); } catch { /* egal */ }
  },

  /** false, wenn nur im Arbeitsspeicher gespeichert werden kann (z. B. privater Modus). */
  get persistent() { return persistentOk; },

  onError(fn) { errorHandler = fn; },

  /** Wartet, bis alle bisher angestoßenen Schreibvorgänge in IndexedDB abgeschlossen sind (z. B. vor location.reload()). */
  async flush() {
    while (pendingWrites.size) await Promise.allSettled([...pendingWrites]);
  },

  // ----- Sammlungen -----

  /** Alle Einträge einer Sammlung (Kopie des Arrays, Objekte NICHT verändern – erst klonen). */
  all(col) { assertCollection(col); return [...cache[col].values()]; },

  get(col, id) { assertCollection(col); return cache[col].get(id) || null; },

  /** Speichert (neu oder ersetzt). Vergibt `id`, `createdAt`, setzt `updatedAt`. Gibt das Objekt zurück. */
  put(col, obj) {
    assertCollection(col);
    const now = Date.now();
    const value = { ...obj };
    if (!value.id) value.id = uid(col.slice(0, 2) + '_');
    if (!value.createdAt) value.createdAt = now;
    value.updatedAt = now;
    cache[col].set(value.id, value);
    emit(col, { type: 'put', col, value });
    write(col, 'put', value).catch(() => {});
    return value;
  },

  /** Mehrere Einträge auf einmal speichern (ein Event). */
  putMany(col, objs) {
    assertCollection(col);
    const out = objs.map((o) => {
      const v = { ...o, id: o.id || uid(col.slice(0, 2) + '_'), createdAt: o.createdAt || Date.now(), updatedAt: Date.now() };
      cache[col].set(v.id, v);
      write(col, 'put', v).catch(() => {});
      return v;
    });
    emit(col, { type: 'putMany', col, values: out });
    return out;
  },

  remove(col, id) {
    assertCollection(col);
    const old = cache[col].get(id);
    cache[col].delete(id);
    emit(col, { type: 'remove', col, id, value: old });
    write(col, 'delete', id).catch(() => {});
  },

  // ----- Meta (Schlüssel/Wert) -----

  getMeta(key, fallback = null) {
    return cache.meta.has(key) ? cache.meta.get(key) : fallback;
  },

  setMeta(key, value) {
    if (value === undefined || value === null) {
      cache.meta.delete(key);
      write(META, 'delete', key).catch(() => {});
    } else {
      cache.meta.set(key, value);
      write(META, 'put', { key, value }).catch(() => {});
    }
    emit(['meta:' + key, 'meta'], { type: 'meta', key, value });
  },

  /** Einstellungen mit Standardwerten. */
  settings() { return { ...DEFAULT_SETTINGS, ...(this.getMeta('settings') || {}) }; },
  updateSettings(patch) { this.setMeta('settings', { ...this.settings(), ...patch }); },

  /** Profil (kann leer sein). */
  profile() { return this.getMeta('profile') || {}; },
  updateProfile(patch) { this.setMeta('profile', { ...this.profile(), ...patch }); },

  // ----- Events -----

  /**
   * Listener für Änderungen. key: Sammlungsname ('workouts'), 'meta', 'meta:<key>' oder '*'.
   * Gibt eine Funktion zum Abmelden zurück.
   */
  on(key, fn) {
    if (!listeners.has(key)) listeners.set(key, new Set());
    listeners.get(key).add(fn);
    return () => listeners.get(key)?.delete(fn);
  },

  // ----- Sicherung -----

  exportAll() {
    const data = { app: 'KraftLog', format: 1, exportedAt: new Date().toISOString(), collections: {}, meta: {} };
    for (const c of COLLECTIONS) data.collections[c] = this.all(c);
    for (const [k, v] of cache.meta) {
      if (k === 'settings') {
        const { apiKey, ...rest } = v || {}; // API-Schlüssel nie exportieren
        data.meta[k] = rest;
      } else {
        data.meta[k] = v;
      }
    }
    return data;
  },

  /** Ersetzt alle Daten durch die Sicherung. Wirft Fehler bei ungültigem Format. */
  async importAll(data) {
    if (!data || data.app !== 'KraftLog' || !data.collections) throw new Error('Keine gültige KraftLog-Sicherung');
    const keepApiKey = this.settings().apiKey;
    for (const c of COLLECTIONS) {
      cache[c].clear();
      await write(c, 'clear').catch(() => {});
      for (const row of data.collections[c] || []) {
        if (!row || !row.id) continue;
        cache[c].set(row.id, row);
        await write(c, 'put', row).catch(() => {});
      }
    }
    const oldMetaKeys = [...cache.meta.keys()];
    cache.meta.clear();
    await write(META, 'clear').catch(() => {});
    for (const [k, v] of Object.entries(data.meta || {})) {
      if (v === undefined || v === null) continue;
      const value = k === 'settings' ? { ...v, apiKey: keepApiKey } : v;
      cache.meta.set(k, value);
      await write(META, 'put', { key: k, value }).catch(() => {});
    }
    emitAll(oldMetaKeys, { type: 'import' });
  },

  async clearAll() {
    for (const c of COLLECTIONS) { cache[c].clear(); await write(c, 'clear').catch(() => {}); }
    const oldMetaKeys = [...cache.meta.keys()];
    cache.meta.clear();
    await write(META, 'clear').catch(() => {});
    emitAll(oldMetaKeys, { type: 'clear' });
  },
};
