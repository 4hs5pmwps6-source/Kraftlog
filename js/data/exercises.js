// Übungskatalog (deutsch). Eigene Übungen liegen zusätzlich in store 'exercises' (custom: true).
//
// Felder: id, name, muscle (Hauptmuskel), secondary (weitere), equipment, kind ('compound'|'isolation'),
//         bw (true = Körpergewichtsübung; Gewicht = Zusatzgewicht), aliases (Suchbegriffe, optional)

import { store } from '../store.js';
import { normalize } from '../util.js';

export const MUSCLES = {
  brust: 'Brust',
  ruecken: 'Rücken',
  schultern: 'Schultern',
  bizeps: 'Bizeps',
  trizeps: 'Trizeps',
  unterarme: 'Unterarme',
  quadrizeps: 'Beine (vorne)',
  beinbeuger: 'Beinbeuger',
  gesaess: 'Gesäß',
  waden: 'Waden',
  bauch: 'Bauch & Core',
  nacken: 'Nacken',
};

/** Farbe je Muskelgruppe (für Badges/Diagramme). */
export const MUSCLE_COLORS = {
  brust: '#ff5f1f', ruecken: '#0a84ff', schultern: '#bf5af2', bizeps: '#30b0c7', trizeps: '#5e5ce6',
  unterarme: '#8e8e93', quadrizeps: '#34c759', beinbeuger: '#2fa84f', gesaess: '#ff375f', waden: '#64d2ff',
  bauch: '#ffb21a', nacken: '#a2845e',
};

export const EQUIPMENT = {
  langhantel: 'Langhantel',
  kurzhantel: 'Kurzhantel',
  maschine: 'Maschine',
  kabel: 'Kabelzug',
  koerpergewicht: 'Körpergewicht',
  kettlebell: 'Kettlebell',
  sz: 'SZ-Stange',
  multipresse: 'Multipresse',
  band: 'Widerstandsband',
};

const E = (id, name, muscle, secondary, equipment, kind, extra = {}) => ({ id, name, muscle, secondary, equipment, kind, ...extra });

export const EXERCISES = [
  // ---------------- Brust
  E('bankdruecken', 'Bankdrücken (Langhantel)', 'brust', ['trizeps', 'schultern'], 'langhantel', 'compound', { aliases: ['bench press', 'flachbank'] }),
  E('schraegbank_lh', 'Schrägbankdrücken (Langhantel)', 'brust', ['schultern', 'trizeps'], 'langhantel', 'compound', { aliases: ['incline'] }),
  E('bankdruecken_kh', 'Bankdrücken (Kurzhantel)', 'brust', ['trizeps', 'schultern'], 'kurzhantel', 'compound'),
  E('schraegbank_kh', 'Schrägbankdrücken (Kurzhantel)', 'brust', ['schultern', 'trizeps'], 'kurzhantel', 'compound'),
  E('negativbank', 'Negativ-Bankdrücken', 'brust', ['trizeps'], 'langhantel', 'compound'),
  E('brustpresse', 'Brustpresse (Maschine)', 'brust', ['trizeps', 'schultern'], 'maschine', 'compound', { aliases: ['chest press'] }),
  E('fliegende_kh', 'Fliegende (Kurzhantel)', 'brust', ['schultern'], 'kurzhantel', 'isolation', { aliases: ['flys', 'flies'] }),
  E('butterfly', 'Butterfly (Maschine)', 'brust', [], 'maschine', 'isolation', { aliases: ['pec deck'] }),
  E('cable_crossover', 'Kabelzug-Crossover', 'brust', ['schultern'], 'kabel', 'isolation', { aliases: ['cable fly'] }),
  E('dips', 'Dips', 'brust', ['trizeps', 'schultern'], 'koerpergewicht', 'compound', { bw: true }),
  E('liegestuetze', 'Liegestütze', 'brust', ['trizeps', 'schultern'], 'koerpergewicht', 'compound', { bw: true, aliases: ['push ups', 'pushups'] }),
  E('bankdruecken_mp', 'Bankdrücken (Multipresse)', 'brust', ['trizeps', 'schultern'], 'multipresse', 'compound', { aliases: ['smith'] }),

  // ---------------- Rücken
  E('kreuzheben', 'Kreuzheben', 'ruecken', ['beinbeuger', 'gesaess', 'unterarme'], 'langhantel', 'compound', { aliases: ['deadlift'] }),
  E('klimmzuege', 'Klimmzüge', 'ruecken', ['bizeps', 'unterarme'], 'koerpergewicht', 'compound', { bw: true, aliases: ['pull ups', 'pullups'] }),
  E('chinups', 'Klimmzüge (Untergriff)', 'ruecken', ['bizeps'], 'koerpergewicht', 'compound', { bw: true, aliases: ['chin ups'] }),
  E('latzug', 'Latzug (breit)', 'ruecken', ['bizeps'], 'kabel', 'compound', { aliases: ['lat pulldown'] }),
  E('latzug_eng', 'Latzug (eng, neutral)', 'ruecken', ['bizeps'], 'kabel', 'compound'),
  E('rudern_lh', 'Langhantelrudern', 'ruecken', ['bizeps', 'unterarme'], 'langhantel', 'compound', { aliases: ['barbell row', 'vorgebeugtes rudern'] }),
  E('rudern_kh', 'Kurzhantelrudern (einarmig)', 'ruecken', ['bizeps'], 'kurzhantel', 'compound', { aliases: ['one arm row'] }),
  E('kabelrudern', 'Rudern am Kabel (sitzend)', 'ruecken', ['bizeps'], 'kabel', 'compound', { aliases: ['seated row', 'kabelrudern', 'rudern am kabel'] }),
  E('rudermaschine', 'Rudermaschine (Brustgestützt)', 'ruecken', ['bizeps'], 'maschine', 'compound', { aliases: ['t-bar'] }),
  E('tbar_rudern', 'T-Bar-Rudern', 'ruecken', ['bizeps'], 'langhantel', 'compound'),
  E('pullover_kabel', 'Überzüge am Kabel (Straight-Arm)', 'ruecken', [], 'kabel', 'isolation', { aliases: ['pullover'] }),
  E('rueckenstrecker', 'Rückenstrecker (Hyperextensions)', 'ruecken', ['gesaess', 'beinbeuger'], 'koerpergewicht', 'isolation', { bw: true, aliases: ['hyperextension'] }),
  E('inverted_row', 'Rudern am Körpergewicht (Australian Pull-up)', 'ruecken', ['bizeps'], 'koerpergewicht', 'compound', { bw: true }),
  E('rack_pulls', 'Rack Pulls', 'ruecken', ['gesaess', 'unterarme'], 'langhantel', 'compound'),
  E('shrugs', 'Shrugs (Kurzhantel)', 'nacken', ['unterarme'], 'kurzhantel', 'isolation', { aliases: ['schulterheben'] }),

  // ---------------- Schultern
  E('schulterdruecken_lh', 'Schulterdrücken stehend (Langhantel)', 'schultern', ['trizeps'], 'langhantel', 'compound', { aliases: ['overhead press', 'ohp', 'military press'] }),
  E('schulterdruecken_kh', 'Schulterdrücken (Kurzhantel)', 'schultern', ['trizeps'], 'kurzhantel', 'compound'),
  E('schulterpresse', 'Schulterpresse (Maschine)', 'schultern', ['trizeps'], 'maschine', 'compound'),
  E('arnold_press', 'Arnold Press', 'schultern', ['trizeps'], 'kurzhantel', 'compound'),
  E('seitheben', 'Seitheben (Kurzhantel)', 'schultern', [], 'kurzhantel', 'isolation', { aliases: ['lateral raise'] }),
  E('seitheben_kabel', 'Seitheben am Kabel', 'schultern', [], 'kabel', 'isolation'),
  E('frontheben', 'Frontheben', 'schultern', [], 'kurzhantel', 'isolation'),
  E('reverse_flys', 'Reverse Flys (Kurzhantel)', 'schultern', ['ruecken'], 'kurzhantel', 'isolation', { aliases: ['hintere schulter'] }),
  E('pike_liegestuetze', 'Pike-Liegestütze', 'schultern', ['trizeps'], 'koerpergewicht', 'compound', { bw: true, aliases: ['pike push ups', 'pike push-ups', 'pike pushups'] }),
  E('ytw_heben', 'Y-T-W-Heben (Bauchlage)', 'schultern', ['ruecken', 'nacken'], 'koerpergewicht', 'isolation', { bw: true, aliases: ['ytw', 'prone ytw', 'hintere schulter ohne geräte'] }),
  E('reverse_butterfly', 'Reverse Butterfly (Maschine)', 'schultern', ['ruecken'], 'maschine', 'isolation'),
  E('face_pulls', 'Face Pulls', 'schultern', ['ruecken'], 'kabel', 'isolation'),
  E('aufrechtes_rudern', 'Aufrechtes Rudern', 'schultern', ['nacken'], 'sz', 'compound', { aliases: ['upright row'] }),

  // ---------------- Bizeps
  E('curls_lh', 'Bizepscurls (Langhantel)', 'bizeps', ['unterarme'], 'langhantel', 'isolation', { aliases: ['barbell curl'] }),
  E('curls_sz', 'Bizepscurls (SZ-Stange)', 'bizeps', ['unterarme'], 'sz', 'isolation'),
  E('curls_kh', 'Bizepscurls (Kurzhantel)', 'bizeps', ['unterarme'], 'kurzhantel', 'isolation'),
  E('hammercurls', 'Hammercurls', 'bizeps', ['unterarme'], 'kurzhantel', 'isolation'),
  E('scottcurls', 'Scottcurls', 'bizeps', [], 'sz', 'isolation', { aliases: ['preacher curl'] }),
  E('schraegbankcurls', 'Schrägbank-Curls', 'bizeps', [], 'kurzhantel', 'isolation', { aliases: ['incline curl'] }),
  E('kabelcurls', 'Bizepscurls am Kabel', 'bizeps', [], 'kabel', 'isolation'),
  E('konzentrationscurls', 'Konzentrationscurls', 'bizeps', [], 'kurzhantel', 'isolation'),

  // ---------------- Trizeps
  E('trizepsdruecken_kabel', 'Trizepsdrücken am Kabel', 'trizeps', [], 'kabel', 'isolation', { aliases: ['pushdown'] }),
  E('trizeps_ueberkopf_kabel', 'Überkopf-Trizepsstrecken (Kabel)', 'trizeps', [], 'kabel', 'isolation', { aliases: ['overhead extension'] }),
  E('french_press', 'French Press (SZ-Stange)', 'trizeps', [], 'sz', 'isolation', { aliases: ['skullcrusher', 'stirndrücken'] }),
  E('enges_bankdruecken', 'Enges Bankdrücken', 'trizeps', ['brust'], 'langhantel', 'compound', { aliases: ['close grip'] }),
  E('trizeps_kh_ueberkopf', 'Überkopf-Trizepsstrecken (Kurzhantel)', 'trizeps', [], 'kurzhantel', 'isolation'),
  E('kickbacks', 'Trizeps-Kickbacks', 'trizeps', [], 'kurzhantel', 'isolation'),
  E('bankdips', 'Bank-Dips', 'trizeps', ['brust'], 'koerpergewicht', 'compound', { bw: true }),

  // ---------------- Unterarme
  E('farmers_walk', 'Farmer\'s Walk', 'unterarme', ['nacken', 'bauch'], 'kurzhantel', 'compound', { aliases: ['farmers carry'] }),
  E('handgelenkcurls', 'Handgelenkcurls', 'unterarme', [], 'langhantel', 'isolation'),

  // ---------------- Beine vorne
  E('kniebeuge', 'Kniebeuge (Langhantel)', 'quadrizeps', ['gesaess', 'beinbeuger', 'bauch'], 'langhantel', 'compound', { aliases: ['squat', 'back squat'] }),
  E('frontkniebeuge', 'Frontkniebeuge', 'quadrizeps', ['gesaess', 'bauch'], 'langhantel', 'compound', { aliases: ['front squat'] }),
  E('goblet_squat', 'Goblet Squat', 'quadrizeps', ['gesaess'], 'kurzhantel', 'compound'),
  E('beinpresse', 'Beinpresse', 'quadrizeps', ['gesaess', 'beinbeuger'], 'maschine', 'compound', { aliases: ['leg press'] }),
  E('hackenschmidt', 'Hackenschmidt-Kniebeuge', 'quadrizeps', ['gesaess'], 'maschine', 'compound', { aliases: ['hack squat'] }),
  E('beinstrecker', 'Beinstrecker', 'quadrizeps', [], 'maschine', 'isolation', { aliases: ['leg extension'] }),
  E('ausfallschritte', 'Ausfallschritte (Kurzhantel)', 'quadrizeps', ['gesaess', 'beinbeuger'], 'kurzhantel', 'compound', { aliases: ['lunges'] }),
  E('bulgarian_split', 'Bulgarische Kniebeuge', 'quadrizeps', ['gesaess'], 'kurzhantel', 'compound', { aliases: ['bulgarian split squat'] }),
  E('step_ups', 'Step-ups (Kurzhantel)', 'quadrizeps', ['gesaess'], 'kurzhantel', 'compound'),
  E('kniebeuge_kg', 'Kniebeuge (Körpergewicht)', 'quadrizeps', ['gesaess'], 'koerpergewicht', 'compound', { bw: true, aliases: ['air squat'] }),
  E('bulgarian_split_kg', 'Bulgarische Kniebeuge (Körpergewicht)', 'quadrizeps', ['gesaess'], 'koerpergewicht', 'compound', { bw: true, aliases: ['bulgarian split squat ohne gewicht'] }),
  E('kniebeuge_mp', 'Kniebeuge (Multipresse)', 'quadrizeps', ['gesaess'], 'multipresse', 'compound'),

  // ---------------- Beinbeuger & Gesäß
  E('rumaenisches_kh', 'Rumänisches Kreuzheben', 'beinbeuger', ['gesaess', 'ruecken'], 'langhantel', 'compound', { aliases: ['rdl', 'romanian deadlift'] }),
  E('rumaenisches_kh_kurz', 'Rumänisches Kreuzheben (Kurzhantel)', 'beinbeuger', ['gesaess', 'ruecken'], 'kurzhantel', 'compound'),
  E('rumaenisches_einbeinig', 'Einbeiniges Kreuzheben (Körpergewicht)', 'beinbeuger', ['gesaess', 'ruecken'], 'koerpergewicht', 'compound', { bw: true, aliases: ['single leg rdl', 'einbeiniges rumänisches kreuzheben'] }),
  E('beinbeuger_liegend', 'Beinbeuger liegend', 'beinbeuger', [], 'maschine', 'isolation', { aliases: ['leg curl'] }),
  E('beinbeuger_sitzend', 'Beinbeuger sitzend', 'beinbeuger', [], 'maschine', 'isolation'),
  E('nordic_curls', 'Nordic Curls', 'beinbeuger', ['gesaess'], 'koerpergewicht', 'isolation', { bw: true, aliases: ['nordic ham curls', 'nordic hamstring curls'] }),
  E('hip_thrust', 'Hip Thrust (Langhantel)', 'gesaess', ['beinbeuger'], 'langhantel', 'compound'),
  E('glute_bridge', 'Glute Bridge', 'gesaess', ['beinbeuger'], 'koerpergewicht', 'compound', { bw: true }),
  E('glute_bridge_einbeinig', 'Glute Bridge (einbeinig)', 'gesaess', ['beinbeuger'], 'koerpergewicht', 'compound', { bw: true, aliases: ['single leg glute bridge'] }),
  E('abduktoren', 'Abduktorenmaschine', 'gesaess', [], 'maschine', 'isolation'),
  E('adduktoren', 'Adduktorenmaschine', 'quadrizeps', [], 'maschine', 'isolation'),
  E('kettlebell_swing', 'Kettlebell Swing', 'gesaess', ['beinbeuger', 'ruecken'], 'kettlebell', 'compound'),
  E('kabel_kickback', 'Gesäß-Kickbacks am Kabel', 'gesaess', [], 'kabel', 'isolation'),

  // ---------------- Waden
  E('wadenheben_stehend', 'Wadenheben stehend', 'waden', [], 'maschine', 'isolation', { aliases: ['calf raise'] }),
  E('wadenheben_sitzend', 'Wadenheben sitzend', 'waden', [], 'maschine', 'isolation'),
  E('wadenheben_bp', 'Wadenheben an der Beinpresse', 'waden', [], 'maschine', 'isolation'),
  E('wadenheben_kh', 'Wadenheben mit Kurzhantel', 'waden', [], 'kurzhantel', 'isolation', { aliases: ['calf raise kurzhantel'] }),
  E('wadenheben_einbeinig', 'Wadenheben einbeinig (Körpergewicht)', 'waden', [], 'koerpergewicht', 'isolation', { bw: true, aliases: ['single leg calf raise'] }),

  // ---------------- Bauch & Core
  E('plank', 'Unterarmstütz (Plank)', 'bauch', [], 'koerpergewicht', 'isolation', { bw: true, timed: true }),
  E('crunches', 'Crunches', 'bauch', [], 'koerpergewicht', 'isolation', { bw: true }),
  E('beinheben_haengend', 'Beinheben hängend', 'bauch', [], 'koerpergewicht', 'isolation', { bw: true, aliases: ['hanging leg raise', 'hängendes beinheben'] }),
  E('kabelcrunch', 'Kabel-Crunch', 'bauch', [], 'kabel', 'isolation'),
  E('ab_wheel', 'Ab-Roller', 'bauch', ['ruecken'], 'koerpergewicht', 'isolation', { bw: true, aliases: ['ab wheel'] }),
  E('russian_twist', 'Russian Twist', 'bauch', [], 'koerpergewicht', 'isolation', { bw: true }),
  E('pallof_press', 'Pallof Press', 'bauch', [], 'kabel', 'isolation'),
  E('seitstuetz', 'Seitstütz', 'bauch', [], 'koerpergewicht', 'isolation', { bw: true, timed: true }),

  // ---------------- Kettlebell / Ganzkörper
  E('kb_goblet', 'Kettlebell Goblet Squat', 'quadrizeps', ['gesaess'], 'kettlebell', 'compound'),
  E('kb_press', 'Kettlebell Schulterdrücken', 'schultern', ['trizeps'], 'kettlebell', 'compound'),
  E('kb_row', 'Kettlebell Rudern', 'ruecken', ['bizeps'], 'kettlebell', 'compound'),

  // ---------------- Widerstandsband
  E('band_pull_apart', 'Band Pull-Aparts', 'schultern', ['ruecken'], 'band', 'isolation'),
  E('band_rudern', 'Rudern mit Band', 'ruecken', ['bizeps'], 'band', 'compound'),
];

const BUILTIN = new Map(EXERCISES.map((e) => [e.id, e]));

/** Alle Übungen (Katalog + eigene), alphabetisch. */
export function allExercises() {
  const custom = store.all('exercises');
  return [...EXERCISES, ...custom].sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

/** Übung nach ID (Katalog oder eigene). Unbekannt → Platzhalter, damit alte Daten nie abstürzen. */
export function getExercise(id) {
  return BUILTIN.get(id) || store.get('exercises', id) || { id, name: 'Unbekannte Übung', muscle: 'bauch', secondary: [], equipment: 'koerpergewicht', kind: 'isolation', missing: true };
}

export function exerciseName(id) { return getExercise(id).name; }

/** Suche nach Name/Alias/Muskel. muscle optional als Filter. */
export function searchExercises(query, { muscle, equipment } = {}) {
  const q = normalize(query);
  return allExercises().filter((e) => {
    if (muscle && e.muscle !== muscle) return false;
    if (equipment && e.equipment !== equipment) return false;
    if (!q) return true;
    const hay = normalize([e.name, ...(e.aliases || []), MUSCLES[e.muscle], EQUIPMENT[e.equipment]].join(' '));
    return q.split(/\s+/).every((part) => hay.includes(part));
  });
}

/**
 * Übung anhand eines (evtl. ungenauen) Namens finden – z. B. für Pläne vom KI-Trainer.
 * Gibt ID oder null zurück.
 */
export function matchExerciseByName(name) {
  const q = normalize(name);
  if (!q) return null;
  const all = allExercises();
  let hit = all.find((e) => normalize(e.name) === q || e.id === name);
  if (hit) return hit.id;
  hit = all.find((e) => (e.aliases || []).some((a) => normalize(a) === q));
  if (hit) return hit.id;
  // Teiltreffer: alle Wörter der Anfrage im Namen (oder Alias) enthalten – bester Treffer per Punktwertung:
  // gleicher Grundname (ohne Klammerzusatz) > Name beginnt mit der Anfrage > kürzerer (allgemeinerer) Name > Katalogreihenfolge.
  const words = q.replace(/[()]/g, ' ').split(/\s+/).filter((w) => w.length > 2);
  if (!words.length) return null;
  const baseOf = (n) => normalize(n).replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  const qBase = baseOf(name);
  // Gleichstand: Katalogreihenfolge (die gebräuchliche Variante steht zuerst, z. B. Bankdrücken → Langhantel).
  const rank = (e) => { const i = EXERCISES.indexOf(BUILTIN.get(e.id)); return i < 0 ? EXERCISES.length : i; };
  let best = null, bestScore = -Infinity;
  for (const e of all) {
    const n = normalize(e.name);
    const hay = [n, ...(e.aliases || []).map(normalize)].join(' ');
    if (!words.every((w) => hay.includes(w))) continue;
    let score = 0;
    // Gleicher Grundname: nur der Klammerzusatz unterscheidet sich → Katalogreihenfolge entscheidet, nicht die Länge.
    if (baseOf(e.name) === qBase) score += 100;
    else score -= n.length * 0.1;
    if (n.startsWith(words[0])) score += 20;
    if (words.every((w) => n.includes(w))) score += 10;
    if (!e.custom) score += 1;
    score -= rank(e) * 1e-4;
    if (score > bestScore) { best = e; bestScore = score; }
  }
  return best ? best.id : null;
}

/** Eigene Übung anlegen und ID zurückgeben. */
export function createCustomExercise({ name, muscle = 'bauch', equipment = 'koerpergewicht', kind = 'compound', bw = false }) {
  const ex = store.put('exercises', { name: name.trim(), muscle, secondary: [], equipment, kind, bw, custom: true });
  return ex.id;
}
