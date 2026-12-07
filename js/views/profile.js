// Profil (Tab 5) und Onboarding (#/welcome).
//
// Routen:
//   #/welcome          Einführung in 4 Schritten + Abschluss (Tab-Leiste ausgeblendet)
//   #/profile          Profil & Einstellungen
//   #/profile/claude   wie #/profile, scrollt direkt zum Abschnitt „Claude-Trainer“
//
// Eigene Meta-Schlüssel: lastBackupAt (Zeitpunkt der letzten exportierten Sicherung).

import { store, COLLECTIONS } from '../store.js';
import {
  h, icon, mount, header, iconButton, section, navigate, sheet, confirmDialog, toast, stepper, segmented,
  toggle, promptDialog, beep, unlockAudio,
} from '../ui.js';
import { fmtNum, clamp, todayKey, formatRelativeDay, formatDate, formatTime, nutritionTargets, ACTIVITY_LEVELS, GOALS } from '../util.js';
import { AI_MODELS, callClaude } from '../ai.js';
import { workoutsSorted } from '../history.js';

// ===========================================================================
// Konstanten
// ===========================================================================

const FLASH_KEY = 'kraftlog-flash';
const THIS_YEAR = new Date().getFullYear();

const LOCAL_ICONS = {
  share: '<path d="M12 14.5V3.5M8 7.5l4-4 4 4"/><path d="M8.5 10.5H7a2 2 0 0 0-2 2V19a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6.5a2 2 0 0 0-2-2h-1.5"/>',
  plusSquare: '<rect x="3.5" y="3.5" width="17" height="17" rx="4.5"/><path d="M12 8v8M8 12h8"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M3.5 3.5l17 17"/><path d="M10.4 5.7A9 9 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16.5 16.5 0 0 1-3 3.8M6.6 7.4A16 16 0 0 0 2.5 12s3.5 6.5 9.5 6.5a9 9 0 0 0 4-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
  shield: '<path d="M12 3l7.5 3v5.5c0 4.5-3.2 8.2-7.5 9.5-4.3-1.3-7.5-5-7.5-9.5V6Z"/><path d="M8.7 12.2l2.3 2.3 4.3-4.6"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6L6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4L6 18M18 6l1.4-1.4"/>',
  ruler: '<path d="M3.5 16.5L16.5 3.5l4 4-13 13Z"/><path d="M7.5 12.5l2 2M10.5 9.5l1.5 1.5M13.5 6.5l2 2"/>',
  cake: '<path d="M4.5 20.5h15v-7a2 2 0 0 0-2-2h-11a2 2 0 0 0-2 2Z"/><path d="M4.5 15.5c1.5 0 1.5 1 3 1s1.5-1 3-1 1.5 1 3 1 1.5-1 3-1 1.5 1 3 1M12 11.5V8.5"/><path d="M12 4.2c.8.8.8 1.8 0 2.3-.8-.5-.8-1.5 0-2.3Z"/>',
  home: '<path d="M3.5 11.5L12 4.5l8.5 7"/><path d="M5.5 10v10h13V10"/><path d="M10 20v-5.5h4V20"/>',
  body: '<circle cx="12" cy="4.6" r="2.1"/><path d="M5 9.5l7 1 7-1M12 10.5v4.5M8.8 21l3.2-6 3.2 6"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.4a4.3 4.3 0 0 1 7.5 2.4C19.5 15.4 12 20 12 20Z"/>',
  database: '<ellipse cx="12" cy="6" rx="7.5" ry="2.8"/><path d="M4.5 6v12c0 1.6 3.4 2.8 7.5 2.8s7.5-1.2 7.5-2.8V6M4.5 12c0 1.6 3.4 2.8 7.5 2.8s7.5-1.2 7.5-2.8"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.4 2.4c-.6.3-1 .8-1 1.5v.5M12 16.8h.01"/>',
  external: '<path d="M14 4h6v6M20 4l-8.5 8.5M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>',
  pulse: '<path d="M3 12.5h4l2.5-6 4.5 12 2.5-6H21"/>',
  volume: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4Z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  alert: '<path d="M10.3 4.4L2.9 17.5A2 2 0 0 0 4.6 20.5h14.8a2 2 0 0 0 1.7-3L13.7 4.4a2 2 0 0 0-3.4 0Z"/><path d="M12 9.5v4.5M12 17.2h.01"/>',
  phone: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.8"/><path d="M10.5 18.5h3"/>',
  bandage: '<rect x="2.6" y="8" width="18.8" height="8" rx="4" transform="rotate(-45 12 12)"/><path d="M10.6 10.6h.01M13.4 13.4h.01M13.4 10.6h.01M10.6 13.4h.01"/>',
  checkCircle: '<circle cx="12" cy="12" r="9"/><path d="M8 12.3l2.8 2.8L16.2 9.5"/>',
  wifi: '<path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.4a9.5 9.5 0 0 1 13 0M8.6 15.7a5 5 0 0 1 6.8 0M12 19h.01"/>',
};

/** Icon aus ui.js oder lokale Ergänzung. */
function xicon(name, { size = 22, stroke = 2, cls = '' } = {}) {
  if (!LOCAL_ICONS[name]) return icon(name, { size, stroke, cls });
  const span = document.createElement('span');
  span.className = 'icon' + (cls ? ' ' + cls : '');
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${LOCAL_ICONS[name]}</svg>`;
  return span;
}

const SEX_UI = { m: 'Männlich', w: 'Weiblich' };

const GOAL_UI = {
  aufbau: { title: 'Muskelaufbau', desc: 'Mehr Muskeln, bessere Form', icon: 'dumbbell', color: '#ff5f1f' },
  kraft: { title: 'Maximalkraft', desc: 'Schwerer heben, stärker werden', icon: 'trophy', color: '#5e5ce6' },
  definition: { title: 'Fett verlieren', desc: 'Straffer werden, Muskeln halten', icon: 'flame', color: '#ff375f' },
  erhalt: { title: 'Fitness & Gesundheit', desc: 'Fit und gesund bleiben', icon: 'heart', color: '#24b852' },
};

const XP_UI = {
  anfaenger: { title: 'Einsteiger', desc: 'unter 1 Jahr', long: 'Weniger als 1 Jahr regelmäßiges Training', level: 1 },
  fortgeschritten: { title: 'Fortgeschritten', desc: '1–3 Jahre', long: '1–3 Jahre, die Grundübungen sitzen', level: 2 },
  profi: { title: 'Erfahren', desc: 'über 3 Jahre', long: 'Mehr als 3 Jahre konsequentes Training', level: 3 },
};

const EQ_UI = {
  studio: { title: 'Fitnessstudio', short: 'Fitnessstudio', desc: 'Langhantel, Kabelzug, Maschinen', icon: 'dumbbell', color: '#0a84ff' },
  zuhause: { title: 'Zuhause mit Kurzhanteln', short: 'Zuhause', desc: 'Kurzhanteln und eine Bank', icon: 'home', color: '#ff9f0a' },
  koerpergewicht: { title: 'Nur Körpergewicht', short: 'Körpergewicht', desc: 'Keine Geräte – überall machbar', icon: 'body', color: '#30b0c7' },
};

const DAYS_UI = {
  2: 'Ganzkörper – ideal für den Einstieg',
  3: 'Ganzkörper – der bewährte Klassiker',
  4: 'Ober-/Unterkörper – mehr Volumen pro Muskel',
  5: 'Ober-/Unterkörper plus Push/Pull/Beine',
  6: 'Push/Pull/Beine zweimal pro Woche',
};
const MINUTES = [30, 45, 60, 75, 90];
const MINUTES_UI = { 30: 'Kompakt – etwa 4 Übungen', 45: 'Kurz und effektiv – etwa 5 Übungen', 60: 'Der Standard – etwa 6 Übungen', 75: 'Ausführlich – etwa 7 Übungen', 90: 'Viel Zeit – bis zu 8 Übungen' };
const REST_PRESETS = [30, 45, 60, 90, 120, 150, 180, 240, 300];
const WEIGHT_STEPS = [0.5, 1, 1.25, 2.5, 5];

const ACT_UI = ACTIVITY_LEVELS.map((a, i) => {
  const m = a.label.match(/^(.*?)\s*\((.*)\)$/);
  return { key: a.key, title: m ? m[1] : a.label, desc: m ? m[2] : '', level: i + 1 };
});

const MODEL_UI = AI_MODELS.map((m) => {
  const mm = m.label.match(/^(.*?)\s*\((.*)\)$/);
  const desc = mm ? mm[2] : '';
  return { id: m.id, title: mm ? mm[1] : m.label, desc: desc ? desc[0].toUpperCase() + desc.slice(1) : '' };
});

// ===========================================================================
// Kleine Helfer
// ===========================================================================

function plural(n, one, many) { return `${fmtNum(n, 0)} ${n === 1 ? one : many}`; }
function ageOf(p) { return p && p.birthYear ? THIS_YEAR - Number(p.birthYear) : null; }
function fmtKg(v) { return `${fmtNum(v, 1)} kg`; }
function fmtRest(sec) {
  const m = Math.floor(sec / 60), s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
function fmtBytes(b) {
  if (!b || b < 1024 * 1024) return `${fmtNum(Math.max(1, Math.round((b || 0) / 1024)), 0)} KB`;
  return `${fmtNum(b / 1024 / 1024, 1)} MB`;
}

function isStandalone() {
  try {
    return navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
  } catch { return false; }
}
function isIos() {
  const ua = navigator.userAgent || '';
  return /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/** Aktuelles Tagesziel (manuell aus Ernährung oder automatisch aus dem Profil). */
function currentTargets(profile = store.profile()) {
  const meta = store.getMeta('nutritionTargets');
  if (meta && meta.auto === false && meta.kcal) return { ...meta, manual: true };
  const t = nutritionTargets(profile);
  return t ? { ...t, manual: false } : null;
}

function profileComplete(p) {
  return !!(p.sex && p.birthYear && p.heightCm && p.weightKg && p.goal);
}

/** Körpergewicht von heute eintragen bzw. aktualisieren (für Statistik). */
function upsertBodyweight(kg) {
  if (!kg) return;
  const today = todayKey();
  const existing = store.all('bodyweight').find((b) => b.date === today);
  store.put('bodyweight', existing ? { ...existing, kg } : { date: today, kg });
}

function bodyDefaults(sex) {
  return sex === 'w' ? { heightCm: 166, weightKg: 63 } : sex === 'm' ? { heightCm: 180, weightKg: 80 } : { heightCm: 174, weightKg: 72 };
}

/** Stepper: Zahl und Einheit zusammen zentrieren (Eingabefeld so breit wie der Inhalt). */
function autosizeStepper(el) {
  const fit = () => { el.input.style.width = `${Math.max(1, el.input.value.length) + 0.4}ch`; };
  el.classList.add('pr-autosize');
  el.addEventListener('click', () => requestAnimationFrame(fit));
  el.input.addEventListener('input', fit);
  el.input.addEventListener('change', fit);
  el.input.addEventListener('blur', () => setTimeout(fit, 0));
  const setValue = el.setValue;
  el.setValue = (v) => { setValue(v); fit(); };
  fit();
  return el;
}

function leadTile(content, color) { return h('span.pr-opt-lead', { style: `--opt:${color}` }, content); }

function levelGlyph(level, max = 3) {
  return h('span.pr-level', Array.from({ length: max }, (_, i) =>
    h('span' + (i < level ? '.on' : ''), { style: `height:${Math.round(6 + (i + 1) * (14 / max))}px` })));
}

/** Auswahlkarte (Ziel, Ausstattung …). */
function optCard({ title, desc, lead, selected, onclick, compact = false }) {
  return h('button.pr-opt' + (selected ? '.selected' : '') + (compact ? '.compact' : ''), {
    type: 'button', role: 'radio', 'aria-checked': selected ? 'true' : 'false', onclick,
  },
    lead || null,
    h('span.pr-opt-main',
      h('span.pr-opt-title', title),
      desc ? h('span.pr-opt-desc', desc) : null),
    h('span.pr-opt-check', selected ? icon('check', { size: 15, stroke: 3.2 }) : null));
}

/** Listenzeile mit beliebigem Icon-Element (wie listRow aus ui.js). */
function row({ ic, color, title, subtitle, value, onclick, right, chevron = !!onclick, cls = '', attrs = {} }) {
  const tag = onclick ? 'button' : 'div';
  return h(`${tag}.list-row${cls ? '.' + cls : ''}`, onclick ? { type: 'button', onclick, ...attrs } : attrs,
    ic ? h('span.list-row-icon', { style: color ? `--icon-bg:${color}` : null }, xicon(ic, { size: 18, stroke: 2.2 })) : null,
    h('span.list-row-main',
      h('span.list-row-title', title),
      subtitle ? h('span.list-row-subtitle', subtitle) : null),
    value != null ? h('span.list-row-value', value) : null,
    right || null,
    chevron ? icon('chevronRight', { size: 18, cls: 'list-row-chevron' }) : null);
}

function missingValue(text = '–') { return h('span.pr-missing-val', { 'aria-label': 'Nicht angegeben' }, text); }

function flash(msg, type = 'success') {
  try { sessionStorage.setItem(FLASH_KEY, JSON.stringify({ msg, type })); } catch { /* egal */ }
}

// ===========================================================================
// Init (einmal beim Start)
// ===========================================================================

let deferredInstall = null;

export function init() {
  // Meldung nach Neustart (z. B. nach Import oder Löschen) anzeigen.
  try {
    const raw = sessionStorage.getItem(FLASH_KEY);
    if (raw) {
      sessionStorage.removeItem(FLASH_KEY);
      const f = JSON.parse(raw);
      if (f && f.msg) setTimeout(() => toast(f.msg, { type: f.type || 'success', duration: 3600 }), 450);
    }
  } catch { /* egal */ }
  // Android/Chrome: Installationsdialog merken (iOS kennt das Ereignis nicht).
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; });
  window.addEventListener('appinstalled', () => { deferredInstall = null; });
}

// ===========================================================================
// Render-Einstieg
// ===========================================================================

export function render(root, ctx) {
  if (ctx.parts[0] === 'welcome') return renderWelcome(root, ctx);
  return renderProfile(root, ctx);
}

// ===========================================================================
// Installationshinweis (Onboarding + Hilfe)
// ===========================================================================

function inlineChip(ic, label) {
  return h('span.pr-ichip', xicon(ic, { size: 15, stroke: 2.2 }), label);
}

function installSteps() {
  if (!isIos()) {
    return [
      ['Öffne das Browsermenü', h('span', 'Meist oben rechts (⋮) oder unten in der Leiste.')],
      ['Wähle „App installieren“', h('span', 'oder „Zum Startbildschirm hinzufügen“.')],
      ['Bestätigen – fertig', h('span', 'KraftLog startet jetzt wie eine App, im Vollbild und offline.')],
    ];
  }
  return [
    [h('span', 'Tippe in Safari auf ', inlineChip('share', 'Teilen')), h('span', 'Bei neueren iOS-Versionen zuerst auf „•••“ tippen.')],
    [h('span', 'Wähle ', inlineChip('plusSquare', 'Zum Home-Bildschirm')), h('span', 'Eventuell etwas nach unten scrollen.')],
    [h('span', 'Tippe auf „Hinzufügen“'), h('span', 'KraftLog startet jetzt wie eine App – im Vollbild und offline.')],
  ];
}

function installGuideSheet() {
  const installed = isStandalone();
  const content = h('div.pr-help',
    installed
      ? h('div.pr-help-ok', xicon('checkCircle', { size: 22 }), h('span', 'KraftLog ist auf deinem Home-Bildschirm installiert.'))
      : null,
    h('p.pr-help-lead', 'Als App auf dem Home-Bildschirm startet KraftLog im Vollbild, ohne Browserleiste und funktioniert auch offline.'),
    h('ol.pr-steps', installSteps().map(([t, d], i) =>
      h('li.pr-step', h('span.pr-step-num', String(i + 1)), h('span.pr-step-main', h('span.pr-step-title', t), h('span.pr-step-desc', d))))),
    deferredInstall && !installed
      ? h('button.btn.btn-primary.btn-block.mt-16', { type: 'button', onclick: () => promptInstall(s) }, xicon('plusSquare', { size: 20 }), 'Jetzt installieren')
      : null,
    h('div.info-box.pr-help-note', xicon('info', { size: 20 }),
      h('span', 'Am besten installierst du KraftLog, bevor du Daten einträgst: Safari und die installierte App speichern ihre Daten getrennt. Außerdem kann Safari Website-Daten nach längerer Nichtnutzung löschen – bei der installierten App passiert das nicht.')),
  );
  const s = sheet({ title: 'Als App installieren', content });
  return s;
}

async function promptInstall(s) {
  if (!deferredInstall) return;
  try {
    deferredInstall.prompt();
    const res = await deferredInstall.userChoice;
    if (res && res.outcome === 'accepted') { toast('KraftLog wird installiert', { type: 'success' }); s && s.close(); }
  } catch { /* egal */ }
  deferredInstall = null;
}

// ===========================================================================
// ONBOARDING (#/welcome)
// ===========================================================================

function renderWelcome(root, ctx) {
  // Eigene Einblend-Animation statt .page-enter: transform am Elternelement würde die fixe Leiste verschieben.
  root.classList.remove('page-enter');
  root.classList.add('pr-ob-page');
  ctx.setTabbarHidden(true);

  const p = store.profile();
  const wasOnboarded = !!store.getMeta('onboarded');
  const defaults = bodyDefaults(p.sex);
  const st = {
    step: 0,
    name: p.name || '',
    sex: SEX_UI[p.sex] ? p.sex : null,
    birthYear: Number(p.birthYear) || 1995,
    heightCm: Number(p.heightCm) || defaults.heightCm,
    weightKg: Number(p.weightKg) || defaults.weightKg,
    touchedBody: !!(p.heightCm || p.weightKg),
    goal: GOAL_UI[p.goal] ? p.goal : null,
    experience: XP_UI[p.experience] ? p.experience : null,
    activity: ACT_UI.some((a) => a.key === p.activity) ? p.activity : null,
    trainingDays: DAYS_UI[p.trainingDays] ? Number(p.trainingDays) : null,
    sessionMinutes: MINUTES.includes(Number(p.sessionMinutes)) ? Number(p.sessionMinutes) : null,
    equipment: EQ_UI[p.equipment] ? p.equipment : null,
    missing: new Set(),
    completed: -1, // höchster mit „Weiter“ abgeschlossener Schritt
  };
  const STEP_COUNT = 4;
  const STEP_FIELDS = [
    [],
    ['name', 'sex', 'birthYear', 'heightCm', 'weightKg'],
    ['goal', 'experience', 'activity'],
    ['trainingDays', 'sessionMinutes', 'equipment'],
  ];
  const REQUIRED = [[], ['sex'], ['goal', 'experience', 'activity'], ['trainingDays', 'sessionMinutes', 'equipment']];
  let steppers = {};

  function draw(anim) {
    steppers = {};
    const content = st.step === 0 ? stepWelcome()
      : st.step === 1 ? stepAbout()
        : st.step === 2 ? stepGoal()
          : st.step === 3 ? stepTraining()
            : stepDone();
    const body = h('div.pr-ob-body' + (anim ? `.pr-anim-${anim}` : ''), content);
    const isDone = st.step >= STEP_COUNT;
    mount(root,
      h('div.pr-ob' + (st.step === 0 ? '.pr-ob-first' : '') + (isDone ? '.pr-ob-finish' : ''),
        st.step === 0 || isDone ? h('div.pr-glow' + (isDone ? '.success' : ''), { 'aria-hidden': 'true' }) : null,
        topBar(),
        body,
        isDone ? null : h('div.pr-ob-spacer'),
        isDone ? null : bottomBar()));
    if (anim) window.scrollTo(0, 0);
  }

  function topBar() {
    const isDone = st.step >= STEP_COUNT;
    return h('div.pr-ob-top',
      st.step > 0 && !isDone
        ? h('button.nav-back.pr-ob-back', { type: 'button', onclick: back }, icon('chevronLeft', { size: 24 }), h('span', 'Zurück'))
        : h('span'),
      isDone ? h('span') : h('div.pr-dots', { 'aria-label': `Schritt ${st.step + 1} von ${STEP_COUNT}` },
        Array.from({ length: STEP_COUNT }, (_, i) => h('span' + (i === st.step ? '.on' : i < st.step ? '.done' : '')))),
      isDone ? h('span') : h('button.pr-skip', { type: 'button', onclick: skip }, wasOnboarded ? 'Schließen' : 'Überspringen'));
  }

  function bottomBar() {
    const label = st.step === 0 ? (wasOnboarded ? 'Weiter' : 'Profil einrichten') : st.step === STEP_COUNT - 1 ? 'Los geht’s' : 'Weiter';
    return h('div.pr-ob-bar', h('div.pr-ob-bar-inner',
      h('button.btn.btn-primary.btn-large.btn-block.pr-ob-next', { type: 'button', onclick: next },
        label, st.step === STEP_COUNT - 1 ? null : icon('chevronRight', { size: 20, stroke: 2.4 })),
      st.step === 0 ? h('p.pr-ob-note', 'Dauert weniger als eine Minute') : null));
  }

  function stepHead(n, title, sub) {
    return h('div.pr-ob-head',
      h('p.pr-eyebrow', `Schritt ${n} von ${STEP_COUNT}`),
      h('h1.pr-ob-title', title),
      sub ? h('p.pr-ob-sub', sub) : null);
  }

  function question(key, title, ...children) {
    const miss = st.missing.has(key);
    return h('div.pr-q' + (miss ? '.missing' : ''), { dataset: { key } },
      h('h3.pr-q-title', title, miss ? h('span.pr-q-hint', 'Bitte auswählen') : null),
      ...children);
  }

  // ----- Schritt 1: Willkommen -----
  function stepWelcome() {
    const props = [
      { ic: 'shield', color: '#24b852', title: 'Werbefrei', desc: 'Keine Werbung, kein Abo, kein Konto.' },
      { ic: 'lock', color: '#0a84ff', title: 'Deine Daten bleiben auf deinem iPhone', desc: 'Nur lokal gespeichert – auch offline nutzbar.' },
      { ic: 'sparkles', color: 'ai', title: 'Claude-Trainer', desc: 'Pläne nach Maß – auch ohne API-Schlüssel.' },
    ];
    return [
      h('div.pr-hero-brand',
        h('div.pr-appicon-wrap', h('img.pr-appicon', { src: 'icons/icon-192.png', alt: '', width: 92, height: 92 })),
        h('h1.pr-brand', 'KraftLog'),
        h('p.pr-tagline', wasOnboarded ? 'Hier kannst du deine Angaben in Ruhe anpassen.' : 'Dein Trainingstagebuch fürs Krafttraining – schön, schnell und ohne Ablenkung.')),
      h('div.pr-props', props.map((pp, i) =>
        h('div.pr-prop', { style: `animation-delay:${120 + i * 90}ms` },
          h('span.pr-prop-icon' + (pp.color === 'ai' ? '.ai' : ''), { style: pp.color === 'ai' ? null : `--opt:${pp.color}` }, xicon(pp.ic, { size: 22, stroke: 2.1 })),
          h('span.pr-prop-main', h('strong', pp.title), h('span', pp.desc))))),
      isStandalone() ? null : installCard(),
      wasOnboarded ? null : restoreLink(),
    ];
  }

  /** Neues Gerät / nach „Alle Daten löschen“: Sicherung direkt hier einspielen, ohne Onboarding. */
  function restoreLink() {
    const input = h('input.pr-file', { type: 'file', 'aria-label': 'Sicherung auswählen', tabindex: '-1' });
    input.addEventListener('change', () => {
      const f = input.files && input.files[0];
      input.value = '';
      if (f) importFile(f);
    });
    return h('div.pr-ob-restore', { style: 'animation-delay:480ms' },
      input,
      h('button.pr-link-btn', { type: 'button', onclick: () => input.click() },
        xicon('download', { size: 17, stroke: 2.3 }), 'Sicherung wiederherstellen'));
  }

  function installCard() {
    return h('button.pr-install', { type: 'button', style: 'animation-delay:420ms', onclick: () => installGuideSheet() },
      h('span.pr-install-icon', xicon('phone', { size: 19, stroke: 2.2 })),
      h('span.pr-install-main',
        h('strong', 'Tipp: Als App installieren'),
        isIos()
          ? h('span', 'Tippe auf ', xicon('share', { size: 16, stroke: 2.3, cls: 'pr-inline-icon' }), ' und dann auf „Zum Home-Bildschirm“ – am besten, bevor du loslegst.')
          : h('span', 'Browsermenü öffnen und „App installieren“ wählen – am besten, bevor du loslegst.')),
      icon('chevronRight', { size: 18, stroke: 2.4, cls: 'pr-install-chev' }));
  }

  // ----- Schritt 2: Über dich -----
  function stepAbout() {
    const nameInput = h('input.pr-inline-input', {
      type: 'text', value: st.name, placeholder: 'Optional', maxlength: 40, autocomplete: 'given-name',
      autocapitalize: 'words', enterkeyhint: 'done', 'aria-label': 'Vorname',
      oninput: (e) => { st.name = e.target.value; },
      onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); },
    });
    const ageEl = h('span.list-row-subtitle', ageText(st.birthYear));
    const mkStepper = (key, opts) => {
      const s = stepper({
        compact: true, ...opts, value: st[key],
        onchange: (v) => {
          if (v == null) return;
          st[key] = v;
          if (key === 'birthYear') ageEl.textContent = ageText(v);
          if (key === 'heightCm' || key === 'weightKg') st.touchedBody = true;
        },
      });
      s.classList.add('pr-row-stepper');
      autosizeStepper(s);
      steppers[key] = { el: s, min: opts.min, max: opts.max };
      return s;
    };
    const sexSeg = segmented({
      options: [{ value: 'm', label: 'Männlich' }, { value: 'w', label: 'Weiblich' }],
      value: st.sex,
      cls: 'pr-seg',
      onchange: (v) => {
        st.sex = v;
        st.missing.delete('sex');
        sexRow.classList.remove('missing');
        // Vorschlagswerte anpassen, solange Größe/Gewicht nicht angefasst wurden
        if (!st.touchedBody) {
          const d = bodyDefaults(v);
          st.heightCm = d.heightCm; st.weightKg = d.weightKg;
          steppers.heightCm?.el.setValue(d.heightCm);
          steppers.weightKg?.el.setValue(d.weightKg);
        }
      },
    });
    const sexRow = h('div.list-row.pr-sex-row' + (st.missing.has('sex') ? '.missing' : ''), { dataset: { key: 'sex' } },
      h('span.list-row-main', h('span.list-row-title', 'Geschlecht'), h('span.pr-row-hint', 'Bitte auswählen')),
      sexSeg);

    return [
      stepHead(2, 'Über dich', 'Damit KraftLog deinen Kalorienbedarf berechnen und Pläne passend vorschlagen kann.'),
      h('div.list-group.pr-ob-group',
        h('label.list-row.pr-name-row', h('span.list-row-main', h('span.list-row-title', 'Vorname')), nameInput)),
      h('div.list-group.pr-ob-group',
        sexRow,
        h('div.list-row.pr-stepper-row',
          h('span.list-row-main', h('span.list-row-title', 'Geburtsjahr'), ageEl),
          mkStepper('birthYear', { step: 1, min: 1920, max: THIS_YEAR - 10, digits: 0, label: 'Geburtsjahr' })),
        h('div.list-row.pr-stepper-row',
          h('span.list-row-main', h('span.list-row-title', 'Größe')),
          mkStepper('heightCm', { step: 1, min: 120, max: 230, digits: 0, unit: 'cm', label: 'Größe in cm' })),
        h('div.list-row.pr-stepper-row',
          h('span.list-row-main', h('span.list-row-title', 'Gewicht')),
          mkStepper('weightKg', { step: 0.5, min: 30, max: 300, digits: 1, unit: 'kg', label: 'Gewicht in kg' }))),
      h('p.caption.pr-ob-caption', xicon('lock', { size: 13, stroke: 2.4 }), 'Bleibt nur auf deinem Gerät. Tippe auf eine Zahl, um sie direkt einzugeben.'),
    ];
  }

  function ageText(year) {
    const a = THIS_YEAR - Number(year);
    return Number.isFinite(a) && a > 0 ? `${a} Jahre` : '';
  }

  // ----- Schritt 3: Ziel -----
  function stepGoal() {
    return [
      stepHead(3, 'Dein Ziel', 'Danach richten sich dein Kalorienziel und deine Trainingspläne.'),
      question('goal', 'Was möchtest du erreichen?',
        h('div.pr-opts', { role: 'radiogroup', 'aria-label': 'Ziel' }, Object.entries(GOAL_UI).map(([key, g]) =>
          optCard({
            title: g.title, desc: g.desc, selected: st.goal === key, compact: true,
            lead: leadTile(xicon(g.icon, { size: 22, stroke: 2.1 }), g.color),
            onclick: () => choose('goal', key),
          })))),
      question('experience', 'Trainingserfahrung',
        h('div.pr-tiles', { role: 'radiogroup', 'aria-label': 'Trainingserfahrung' }, Object.entries(XP_UI).map(([key, x]) =>
          h('button.pr-tile' + (st.experience === key ? '.selected' : ''), {
            type: 'button', role: 'radio', 'aria-checked': st.experience === key ? 'true' : 'false',
            onclick: () => choose('experience', key),
          }, levelGlyph(x.level), h('strong', x.title), h('span', x.desc))))),
      question('activity', 'Wie aktiv bist du im Alltag?',
        h('div.list-group.pr-radio-list', { role: 'radiogroup', 'aria-label': 'Aktivität' }, ACT_UI.map((a) =>
          radioRow({ title: a.title, subtitle: a.desc, selected: st.activity === a.key, lead: h('span.pr-act-glyph', levelGlyph(a.level, 5)), onclick: () => choose('activity', a.key) })))),
    ];
  }

  // ----- Schritt 4: Training -----
  function stepTraining() {
    return [
      stepHead(4, 'Dein Training', 'So oft und so lange möchtest du trainieren – du kannst das jederzeit ändern.'),
      question('trainingDays', 'Trainingstage pro Woche',
        h('div.pr-nums', { role: 'radiogroup', 'aria-label': 'Trainingstage pro Woche' }, [2, 3, 4, 5, 6].map((n) =>
          h('button.pr-num' + (st.trainingDays === n ? '.selected' : ''), {
            type: 'button', role: 'radio', 'aria-checked': st.trainingDays === n ? 'true' : 'false', 'aria-label': `${n} Tage`,
            onclick: () => choose('trainingDays', n),
          }, h('strong', String(n)), h('span', 'Tage')))),
        h('p.pr-num-hint', st.trainingDays ? DAYS_UI[st.trainingDays] : 'Wie oft möchtest du pro Woche trainieren?')),
      question('sessionMinutes', 'Zeit pro Training',
        h('div.pr-nums', { role: 'radiogroup', 'aria-label': 'Zeit pro Training' }, MINUTES.map((m) =>
          h('button.pr-num' + (st.sessionMinutes === m ? '.selected' : ''), {
            type: 'button', role: 'radio', 'aria-checked': st.sessionMinutes === m ? 'true' : 'false', 'aria-label': `${m} Minuten`,
            onclick: () => choose('sessionMinutes', m),
          }, h('strong', String(m)), h('span', 'Min.')))),
        h('p.pr-num-hint', st.sessionMinutes ? MINUTES_UI[st.sessionMinutes] : 'Wie viel Zeit hast du pro Einheit?')),
      question('equipment', 'Wo trainierst du?',
        h('div.pr-opts', { role: 'radiogroup', 'aria-label': 'Ausstattung' }, Object.entries(EQ_UI).map(([key, e]) =>
          optCard({
            title: e.title, desc: e.desc, selected: st.equipment === key, compact: true,
            lead: leadTile(xicon(e.icon, { size: 22, stroke: 2.1 }), e.color),
            onclick: () => choose('equipment', key),
          })))),
    ];
  }

  // ----- Abschluss -----
  function stepDone() {
    const prof = store.profile();
    const t = currentTargets(prof);
    const name = (prof.name || '').trim();
    const goal = GOAL_UI[prof.goal];
    const check = h('div.pr-done-badge', { 'aria-hidden': 'true' });
    check.innerHTML = '<svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path class="pr-done-path" d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
    return [
      h('div.pr-done',
        check,
        h('h1.pr-ob-title.center', name ? `Alles bereit, ${name}!` : 'Alles bereit!'),
        h('p.pr-ob-sub.center', 'Dein Profil ist gespeichert. Jetzt fehlt nur noch ein Trainingsplan, der zu dir passt.')),
      h('div.card.pr-done-summary',
        h('div.pr-done-stat', h('strong', t ? fmtNum(t.kcal, 0) : '–'), h('span', 'kcal pro Tag')),
        h('div.pr-done-stat', h('strong', prof.trainingDays ? `${prof.trainingDays}×` : '–'), h('span', 'pro Woche')),
        h('div.pr-done-stat', h('strong', prof.sessionMinutes ? String(prof.sessionMinutes) : '–'), h('span', 'Min. pro Training')),
        goal ? h('div.pr-done-goal', leadTile(xicon(goal.icon, { size: 16, stroke: 2.3 }), goal.color), h('span', 'Ziel: ', h('strong', goal.title))) : null),
      h('div.hero-card.ai.pr-done-ai',
        h('div.pr-done-ai-head', h('span.pr-done-ai-icon', icon('sparkles', { size: 22 })), h('h3', 'Dein Plan nach Maß')),
        h('p', 'Claude stellt dir einen Plan zusammen, der zu Ziel, Zeit und Ausstattung passt. Klappt auch ohne API-Schlüssel – über die Claude-App.'),
        h('button.btn.btn-block.pr-done-ai-btn', { type: 'button', onclick: () => navigate('#/plans/coach') }, icon('sparkles', { size: 18 }), 'Plan mit Claude erstellen')),
      h('button.btn.btn-secondary.btn-block.btn-large.pr-done-later', { type: 'button', onclick: () => navigate('#/training') }, 'Erstmal umschauen'),
      h('button.pr-link-btn.pr-done-offline', { type: 'button', onclick: () => navigate('#/plans/generator') },
        'Oder offline mit dem Plan-Assistenten', icon('chevronRight', { size: 15, stroke: 2.4 })),
    ];
  }

  // ----- Ablauf -----
  function radioRow({ title, subtitle, selected, lead, onclick }) {
    return h('button.list-row.pr-radio-row' + (selected ? '.selected' : ''), { type: 'button', role: 'radio', 'aria-checked': selected ? 'true' : 'false', onclick },
      lead || null,
      h('span.list-row-main', h('span.list-row-title', title), subtitle ? h('span.list-row-subtitle', subtitle) : null),
      h('span.pr-radio-check', selected ? icon('check', { size: 18, stroke: 2.8 }) : null));
  }

  function choose(key, value) {
    st[key] = value;
    st.missing.delete(key);
    draw(null);
  }

  /** Werte der Stepper übernehmen (falls direkt getippt und nicht bestätigt). */
  function readSteppers() {
    for (const [key, s] of Object.entries(steppers)) {
      const v = s.el.getValue();
      if (v != null && Number.isFinite(v)) st[key] = clamp(v, s.min, s.max);
    }
    if (st.weightKg) st.weightKg = Math.round(st.weightKg * 10) / 10;
    st.birthYear = Math.round(st.birthYear);
    st.heightCm = Math.round(st.heightCm);
  }

  function validate() {
    const miss = REQUIRED[st.step].filter((k) => st[k] == null);
    st.missing = new Set(miss);
    if (!miss.length) return true;
    draw(null);
    const el = root.querySelector(`[data-key="${miss[0]}"]`);
    if (el) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.classList.remove('pr-shake');
      void el.offsetWidth;
      el.classList.add('pr-shake');
    }
    return false;
  }

  function next() {
    if (st.step === 1) readSteppers();
    if (!validate()) return;
    st.completed = Math.max(st.completed, st.step);
    if (st.step < STEP_COUNT - 1) { st.step++; draw('fwd'); return; }
    finish();
  }

  function back() {
    if (st.step === 1) readSteppers();
    if (st.step <= 0) return;
    st.missing.clear();
    st.step--;
    draw('back');
  }

  function patchFromSteps(maxStep) {
    const patch = {};
    for (let i = 1; i <= maxStep; i++) {
      for (const f of STEP_FIELDS[i]) {
        if (f === 'name') patch.name = (st.name || '').trim();
        else if (st[f] != null) patch[f] = st[f];
      }
    }
    return patch;
  }

  function finish() {
    const patch = patchFromSteps(STEP_COUNT - 1);
    store.updateProfile(patch);
    upsertBodyweight(patch.weightKg);
    store.setMeta('onboarded', true);
    unlockAudio();
    st.step = STEP_COUNT;
    draw('fwd');
  }

  function skip() {
    if (st.step === 1) readSteppers();
    if (wasOnboarded) { navigate('#/profile'); return; }
    const patch = patchFromSteps(st.completed);
    // Bewusst getroffene Auswahl im aktuellen/späteren Schritt (Ziel, Training) ebenfalls übernehmen –
    // diese Felder haben keine Vorgabewerte, sind also nur gesetzt, wenn tatsächlich gewählt.
    for (let i = Math.max(2, st.completed + 1); i < STEP_COUNT; i++) {
      for (const f of STEP_FIELDS[i]) if (st[f] != null) patch[f] = st[f];
    }
    if (Object.keys(patch).length) {
      store.updateProfile(patch);
      if (patch.weightKg) upsertBodyweight(patch.weightKg);
    }
    store.setMeta('onboarded', true);
    navigate('#/training');
    setTimeout(() => toast('Du kannst dein Profil jederzeit im Tab „Profil“ ergänzen.'), 350);
  }

  draw('in');
}

// ===========================================================================
// Sicherung importieren (Profil und Willkommen)
// ===========================================================================

function counts() {
  return {
    workouts: store.all('workouts').filter((w) => w.endedAt).length,
    plans: store.all('plans').length,
    foodLog: store.all('foodLog').length,
    bodyweight: store.all('bodyweight').length,
    exercises: store.all('exercises').length,
  };
}

function countsText(c) {
  return [plural(c.workouts, 'Training', 'Trainings'), plural(c.plans, 'Plan', 'Pläne'), plural(c.foodLog, 'Mahlzeit', 'Mahlzeiten')].map((x) => x.replace(/ /g, '\u00a0')).join(' · ');
}

function validateBackup(data) {
  if (!data || typeof data !== 'object' || data.app !== 'KraftLog' || !data.collections || typeof data.collections !== 'object') {
    throw new Error('Diese Datei ist keine KraftLog-Sicherung.');
  }
  if (Number(data.format) > 1) throw new Error('Diese Sicherung stammt aus einer neueren KraftLog-Version. Bitte aktualisiere die App.');
  for (const c of COLLECTIONS) {
    const v = data.collections[c];
    if (v != null && !Array.isArray(v)) throw new Error('Die Sicherung ist beschädigt und kann nicht importiert werden.');
  }
  if (data.meta != null && (typeof data.meta !== 'object' || Array.isArray(data.meta))) {
    throw new Error('Die Sicherung ist beschädigt und kann nicht importiert werden.');
  }
}

async function importFile(file) {
  let data;
  try {
    if (file.size > 50 * 1024 * 1024) throw new Error('Die Datei ist zu groß für eine KraftLog-Sicherung.');
    const text = await file.text();
    try { data = JSON.parse(text); } catch { throw new Error('Diese Datei ist keine KraftLog-Sicherung (kein gültiges Format).'); }
    validateBackup(data);
  } catch (err) {
    const es = sheet({
      title: 'Import nicht möglich',
      content: h('div.pr-import-err',
        h('div.pr-import-err-icon', xicon('alert', { size: 28, stroke: 2.1 })),
        h('p.pr-import-err-msg', err.message),
        h('p.pr-sheet-hint', 'Wähle eine Datei, die du in KraftLog mit „Sicherung exportieren“ erstellt hast – sie heißt z. B. „KraftLog-Sicherung-2026-01-31.json“.')),
      actions: [h('button.btn.btn-primary', { type: 'button', onclick: () => es.close() }, 'OK')],
    });
    return;
  }
  const col = data.collections;
  const n = (k) => (Array.isArray(col[k]) ? col[k].filter((r) => r && r.id).length : 0);
  const nWorkouts = Array.isArray(col.workouts) ? col.workouts.filter((w) => w && w.id && w.endedAt).length : 0;
  const when = data.exportedAt && !Number.isNaN(Date.parse(data.exportedAt)) ? new Date(data.exportedAt) : null;
  const cur = counts();
  const curHas = cur.workouts + cur.plans + cur.foodLog + cur.bodyweight > 0;
  const pName = data.meta && data.meta.profile && data.meta.profile.name;

  const content = h('div.pr-import',
    h('div.pr-import-file',
      h('span.pr-import-icon', xicon('database', { size: 22 })),
      h('div',
        h('strong', when ? `Sicherung vom ${formatDate(when)}` : 'KraftLog-Sicherung'),
        h('span', [when ? `${formatTime(when)} Uhr` : null, pName ? `Profil: ${pName}` : null].filter(Boolean).join(' · ') || file.name))),
    h('div.pr-import-grid',
      importStat(nWorkouts, 'Trainings'),
      importStat(n('plans'), 'Pläne'),
      importStat(n('foodLog'), 'Mahlzeiten'),
      importStat(n('bodyweight'), 'Gewichte')),
    h('div.pr-import-warn', xicon('alert', { size: 18, stroke: 2.3 }),
      h('span', curHas
        ? `Deine aktuellen Daten (${countsText(cur)}) werden dabei vollständig ersetzt.`
        : 'Die Daten werden auf diesem Gerät wiederhergestellt.',
      ' Dein API-Schlüssel bleibt erhalten.')));

  let go = false;
  const s = sheet({
    title: 'Sicherung importieren?',
    content,
    actions: [
      h('button.btn.btn-secondary', { type: 'button', onclick: () => s.close() }, 'Abbrechen'),
      h('button.btn.btn-primary.pr-import-confirm', { type: 'button', onclick: () => { go = true; s.close(); } }, 'Importieren'),
    ],
    onClose: async () => {
      if (!go) return;
      try {
        await store.importAll(data);
        if (!store.getMeta('onboarded')) store.setMeta('onboarded', true);
        if (when) store.setMeta('lastBackupAt', when.getTime());
        await store.flush();
        flash(`Sicherung importiert – ${plural(nWorkouts, 'Training', 'Trainings')} wiederhergestellt`);
        history.replaceState(null, '', '#/profile');
        location.reload();
      } catch (err) {
        console.error(err);
        toast('Import fehlgeschlagen: ' + (err && err.message ? err.message : err), { type: 'error', duration: 5000 });
      }
    },
  });
}

function importStat(n, label) {
  return h('div.pr-import-stat', h('strong', fmtNum(n, 0)), h('span', label));
}

// ===========================================================================
// PROFIL (#/profile)
// ===========================================================================

function renderProfile(root, ctx) {
  root.classList.add('pr-page');
  const local = {
    keyVisible: false,
    keyTest: { state: 'idle', msg: '' },
    keyAbort: null,
    testPressed: false,
    storage: null, // { usage }
  };
  let disposed = false;
  let pending = false;
  let deferred = false;

  const fileInput = h('input.pr-file', { type: 'file', 'aria-label': 'Sicherung auswählen', tabindex: '-1' });
  fileInput.addEventListener('change', () => {
    const f = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (f) importFile(f);
  });

  function isEditing() {
    const a = document.activeElement;
    return !!(a && root.contains(a) && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA'));
  }

  function schedule() {
    if (pending || disposed) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      if (disposed) return;
      if (isEditing()) { deferred = true; return; }
      draw();
    });
  }
  root.addEventListener('focusout', () => { if (deferred) { deferred = false; setTimeout(schedule, 0); } });

  function draw() {
    const p = store.profile();
    const s = store.settings();
    mount(root,
      header({ title: 'Profil' }),
      heroCard(p),
      bodySection(p),
      goalSection(p),
      trainingPlanSection(p),
      trainingSettingsSection(s),
      appearanceSection(s),
      claudeSection(s),
      dataSection(),
      helpSection(),
      footer(),
      fileInput,
    );
    refreshStorage();
  }

  // ----------------------------------------------------------------- Kopf

  function heroCard(p) {
    const name = (p.name || '').trim();
    const goal = GOAL_UI[p.goal];
    const age = ageOf(p);
    const sub = [goal ? goal.title : null, age ? `${age} Jahre` : null].filter(Boolean).join(' · ');
    const t = currentTargets(p);
    const count = workoutsSorted().length;
    const complete = profileComplete(p);
    return h('div.card.pr-hero',
      h('div.pr-hero-top',
        h('button.pr-avatar', { type: 'button', 'aria-label': 'Namen ändern', onclick: editName },
          name ? h('span', name[0].toUpperCase()) : icon('user', { size: 30, stroke: 2 })),
        h('div.pr-hero-main',
          h('h2.pr-hero-name', name || 'Dein Profil'),
          h('p.pr-hero-sub', sub || 'Noch keine Angaben')),
        iconButton('edit', { label: 'Namen ändern', onclick: editName })),
      h('div.pr-hero-stats',
        heroStat(fmtNum(count, 0), count === 1 ? 'Training' : 'Trainings'),
        heroStat(p.weightKg ? fmtNum(p.weightKg, 1) : '–', 'kg Gewicht'),
        heroStat(t ? fmtNum(t.kcal, 0) : '–', 'kcal / Tag')),
      complete ? null : h('button.pr-hero-cta', { type: 'button', onclick: () => navigate('#/welcome') },
        h('span.pr-hero-cta-icon', xicon('alert', { size: 17, stroke: 2.3 })),
        h('span.pr-hero-cta-main', h('strong', 'Profil vervollständigen'), h('span', 'Für dein Kalorienziel und passende Pläne')),
        icon('chevronRight', { size: 18, stroke: 2.4 })));
  }

  function heroStat(value, label) {
    return h('div.pr-hero-stat', h('strong', value), h('span', label));
  }

  async function editName() {
    const v = await promptDialog({ title: 'Dein Name', label: 'Vorname', value: store.profile().name || '', placeholder: 'z. B. Alex' });
    if (v == null) return;
    store.updateProfile({ name: v.slice(0, 40) });
    toast(v ? 'Name gespeichert' : 'Name entfernt', { type: 'success' });
  }

  // ----------------------------------------------------------- Körperdaten

  function bodySection(p) {
    const age = ageOf(p);
    return section('Körperdaten',
      h('div.list-group',
        row({ ic: 'user', color: '#5e5ce6', title: 'Geschlecht', value: SEX_UI[p.sex] || missingValue(), onclick: editSex }),
        row({ ic: 'cake', color: '#ff375f', title: 'Geburtsjahr', subtitle: age ? `${age} Jahre` : null, value: p.birthYear ? String(p.birthYear) : missingValue(), onclick: () => editNumber('birthYear') }),
        row({ ic: 'ruler', color: '#30b0c7', title: 'Größe', value: p.heightCm ? `${fmtNum(p.heightCm, 0)} cm` : missingValue(), onclick: () => editNumber('heightCm') }),
        row({ ic: 'scale', color: '#ff9f0a', title: 'Gewicht', value: p.weightKg ? fmtKg(p.weightKg) : missingValue(), onclick: () => editNumber('weightKg') })),
      h('p.caption', 'Wird für deinen Kalorienbedarf genutzt. Neues Gewicht landet auch in deinem Gewichtsverlauf.'));
  }

  function editSex() {
    const cur = store.profile().sex;
    choiceSheet({
      title: 'Geschlecht',
      options: Object.entries(SEX_UI).map(([value, title]) => ({ value, title })),
      value: cur,
      onSelect: (v) => { store.updateProfile({ sex: v }); toast('Geschlecht gespeichert', { type: 'success' }); },
    });
  }

  const NUM_FIELDS = {
    birthYear: { title: 'Geburtsjahr', step: 1, min: 1920, max: THIS_YEAR - 10, digits: 0, fallback: 1995, hint: (v) => `${THIS_YEAR - v} Jahre` },
    heightCm: { title: 'Größe', unit: 'cm', step: 1, min: 120, max: 230, digits: 0, fallback: 175 },
    weightKg: { title: 'Gewicht', unit: 'kg', step: 0.5, min: 30, max: 300, digits: 1, fallback: 75, hint: () => 'Wird auch als heutiger Wert in deinem Gewichtsverlauf gespeichert.' },
  };

  function editNumber(key) {
    const f = NUM_FIELDS[key];
    const p = store.profile();
    const start = Number(p[key]) || (key === 'heightCm' || key === 'weightKg' ? bodyDefaults(p.sex)[key] : f.fallback);
    const hintEl = h('p.pr-sheet-hint', f.hint ? f.hint(start) : '');
    const st = stepper({
      value: start, step: f.step, min: f.min, max: f.max, digits: f.digits, unit: f.unit, label: f.title,
      onchange: (v) => { if (v != null && f.hint) hintEl.textContent = f.hint(v); },
    });
    st.classList.add('pr-big-stepper');
    autosizeStepper(st);
    const save = () => {
      let v = st.getValue();
      if (v == null || !Number.isFinite(v)) { toast('Bitte eine Zahl eingeben', { type: 'error' }); return; }
      v = clamp(v, f.min, f.max);
      v = f.digits === 0 ? Math.round(v) : Math.round(v * 10) / 10;
      store.updateProfile({ [key]: v });
      if (key === 'weightKg') upsertBodyweight(v);
      s.close();
      toast(`${f.title} gespeichert`, { type: 'success' });
    };
    st.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') setTimeout(save, 0); });
    const s = sheet({
      title: f.title,
      content: h('div.pr-sheet-num', st, f.hint ? hintEl : null),
      actions: [
        h('button.btn.btn-secondary', { type: 'button', onclick: () => s.close() }, 'Abbrechen'),
        h('button.btn.btn-primary', { type: 'button', onclick: save }, 'Speichern'),
      ],
    });
  }

  // ------------------------------------------------------- Ziel & Aktivität

  function goalSection(p) {
    const goal = GOAL_UI[p.goal];
    const xp = XP_UI[p.experience];
    const act = ACT_UI.find((a) => a.key === p.activity);
    const t = currentTargets(p);
    const auto = nutritionTargets(p);
    const kcalRow = h('div.pr-kcal',
      h('div.pr-kcal-main',
        h('span.pr-kcal-label', xicon('flame', { size: 16, stroke: 2.3 }), t && t.manual ? 'Dein Tagesziel (manuell)' : 'Dein Tagesbedarf'),
        t ? h('span.pr-kcal-value', h('strong', fmtNum(t.kcal, 0)), ' kcal') : h('span.pr-kcal-missing', 'Körperdaten fehlen')),
      t ? h('div.pr-macros',
        macro('Eiweiß', t.protein, 'var(--protein)'),
        macro('Kohlenh.', t.carbs, 'var(--carbs)'),
        macro('Fett', t.fat, 'var(--fat)')) : null);
    return section('Ziel & Aktivität',
      h('div.list-group',
        row({ ic: 'target', color: goal ? goal.color : '#8e8e93', title: 'Ziel', value: goal ? goal.title : missingValue(), onclick: editGoal }),
        row({ ic: 'chart', color: '#5e5ce6', title: 'Erfahrung', value: xp ? xp.title : missingValue(), onclick: editExperience }),
        row({ ic: 'pulse', color: '#34c759', title: 'Aktivität', value: act ? act.title : missingValue(), onclick: editActivity }),
        kcalRow),
      h('p.caption', t && t.manual
        ? `Du hast dein Ziel in „Ernährung“ selbst festgelegt.${auto ? ` Berechnet wären ${fmtNum(auto.kcal, 0)} kcal.` : ''}`
        : 'Berechnet aus Körperdaten, Alltag und Ziel (Mifflin-St-Jeor). Wird automatisch als Ziel in „Ernährung“ genutzt.'));
  }

  function macro(label, g, color) {
    return h('span.pr-macro', h('i', { style: `background:${color}` }), h('span', label), h('strong', `${fmtNum(g, 0)} g`));
  }

  function editGoal() {
    choiceSheet({
      title: 'Dein Ziel',
      options: Object.entries(GOAL_UI).map(([value, g]) => {
        const delta = (GOALS.find((x) => x.key === value) || {}).kcalDelta || 0;
        return {
          value, title: g.title,
          desc: `${g.desc} · ${delta > 0 ? `+${delta}` : delta < 0 ? `−${Math.abs(delta)}` : '±0'} kcal`,
          lead: leadTile(xicon(g.icon, { size: 22, stroke: 2.1 }), g.color),
        };
      }),
      value: store.profile().goal,
      onSelect: (v) => { store.updateProfile({ goal: v }); toast('Ziel gespeichert', { type: 'success' }); },
    });
  }

  function editExperience() {
    choiceSheet({
      title: 'Trainingserfahrung',
      options: Object.entries(XP_UI).map(([value, x]) => ({ value, title: x.title, desc: x.long, lead: leadTile(levelGlyph(x.level), '#5e5ce6') })),
      value: store.profile().experience,
      onSelect: (v) => { store.updateProfile({ experience: v }); toast('Erfahrung gespeichert', { type: 'success' }); },
    });
  }

  function editActivity() {
    choiceSheet({
      title: 'Aktivität im Alltag',
      options: ACT_UI.map((a) => ({ value: a.key, title: a.title, desc: a.desc, lead: leadTile(levelGlyph(a.level, 5), '#34c759') })),
      value: store.profile().activity,
      onSelect: (v) => { store.updateProfile({ activity: v }); toast('Aktivität gespeichert', { type: 'success' }); },
    });
  }

  // ------------------------------------------------------- Dein Training

  function trainingPlanSection(p) {
    const eq = EQ_UI[p.equipment];
    const lim = (p.limitations || '').trim();
    return section('Dein Training',
      h('div.list-group',
        row({ ic: 'calendar', color: '#ff5f1f', title: 'Tage pro Woche', value: p.trainingDays ? `${p.trainingDays}×` : missingValue(), onclick: editDays }),
        row({ ic: 'clock', color: '#30b0c7', title: 'Zeit pro Training', value: p.sessionMinutes ? `${p.sessionMinutes} Min.` : missingValue(), onclick: editMinutes }),
        row({ ic: eq ? eq.icon : 'dumbbell', color: eq ? eq.color : '#0a84ff', title: 'Ausstattung', value: eq ? eq.short : missingValue(), onclick: editEquipment }),
        row({ ic: 'bandage', color: '#ff375f', title: 'Beschwerden', subtitle: lim || 'Keine angegeben', onclick: editLimitations })),
      h('p.caption', 'Nutzen der Plan-Assistent und der Claude-Trainer als Ausgangspunkt. Das Wochenziel im Training richtet sich nach deinen Tagen.'));
  }

  function editDays() {
    choiceSheet({
      title: 'Trainingstage pro Woche',
      options: [2, 3, 4, 5, 6].map((n) => ({ value: n, title: `${n} Tage`, desc: DAYS_UI[n], lead: leadTile(h('span.pr-lead-num', String(n)), 'var(--accent)') })),
      value: Number(store.profile().trainingDays),
      onSelect: (v) => { store.updateProfile({ trainingDays: v }); toast(`${v} Trainingstage pro Woche`, { type: 'success' }); },
    });
  }

  function editMinutes() {
    choiceSheet({
      title: 'Zeit pro Training',
      options: MINUTES.map((m) => ({ value: m, title: `${m} Minuten`, desc: MINUTES_UI[m], lead: leadTile(h('span.pr-lead-num.small', String(m)), '#30b0c7') })),
      value: Number(store.profile().sessionMinutes),
      onSelect: (v) => { store.updateProfile({ sessionMinutes: v }); toast(`${v} Minuten pro Training`, { type: 'success' }); },
    });
  }

  function editEquipment() {
    choiceSheet({
      title: 'Ausstattung',
      options: Object.entries(EQ_UI).map(([value, e]) => ({ value, title: e.title, desc: e.desc, lead: leadTile(xicon(e.icon, { size: 22, stroke: 2.1 }), e.color) })),
      value: store.profile().equipment,
      onSelect: (v) => { store.updateProfile({ equipment: v }); toast('Ausstattung gespeichert', { type: 'success' }); },
    });
  }

  function editLimitations() {
    const ta = h('textarea.input.pr-textarea', {
      rows: 4, maxlength: 500, placeholder: 'z. B. Knie links empfindlich, keine Überkopf-Übungen …', 'aria-label': 'Beschwerden',
    });
    ta.value = store.profile().limitations || '';
    const save = () => {
      store.updateProfile({ limitations: ta.value.trim() });
      s.close();
      toast(ta.value.trim() ? 'Beschwerden gespeichert' : 'Keine Beschwerden eingetragen', { type: 'success' });
    };
    const s = sheet({
      title: 'Beschwerden & Verletzungen',
      content: h('div',
        h('p.dialog-text', 'Der Claude-Trainer berücksichtigt das bei deinem Plan. Lass das Feld leer, wenn alles in Ordnung ist.'),
        ta),
      actions: [
        h('button.btn.btn-secondary', { type: 'button', onclick: () => s.close() }, 'Abbrechen'),
        h('button.btn.btn-primary', { type: 'button', onclick: save }, 'Speichern'),
      ],
    });
    setTimeout(() => ta.focus(), 320);
  }

  // ------------------------------------------------- Training-Einstellungen

  function trainingSettingsSection(s) {
    return section('Training',
      h('div.list-group',
        row({ ic: 'timer', color: '#ff9f0a', title: 'Standard-Pause', value: `${fmtRest(s.defaultRest)} Min.`, onclick: editRest }),
        row({ ic: 'scale', color: '#8e8e93', title: 'Gewichtsschritt', value: `${fmtNum(s.weightStep, 2)} kg`, onclick: editWeightStep }),
        h('label.list-row.pr-toggle-row',
          h('span.list-row-icon', { style: '--icon-bg:#34c759' }, xicon('bolt', { size: 18, stroke: 2.2 })),
          h('span.list-row-main', h('span.list-row-title', 'Pausentimer automatisch'), h('span.list-row-subtitle', 'Startet, sobald du einen Satz abhakst')),
          toggle({ checked: s.autoRest, label: 'Pausentimer automatisch', onchange: (v) => store.updateSettings({ autoRest: v }) })),
        h('label.list-row.pr-toggle-row',
          h('span.list-row-icon', { style: '--icon-bg:#ff375f' }, xicon('volume', { size: 18, stroke: 2.2 })),
          h('span.list-row-main', h('span.list-row-title', 'Ton am Pausenende'), h('span.list-row-subtitle', 'Im Stumm-Modus des iPhones nicht hörbar')),
          toggle({
            checked: s.sound, label: 'Ton am Pausenende',
            onchange: (v) => { store.updateSettings({ sound: v }); if (v) { unlockAudio(); beep(2); } },
          }))),
      h('p.caption', 'Die Pause gilt für Übungen ohne eigene Pausenzeit. Der Gewichtsschritt wird bei Tipps zur Steigerung verwendet.'));
  }

  function editRest() {
    const cur = store.settings().defaultRest;
    gridSheet({
      title: 'Standard-Pause',
      hint: 'Kurze Pausen (1–1:30) für Isolationsübungen, längere (2–3 Min.) für schwere Grundübungen.',
      options: REST_PRESETS.map((sec) => ({ value: sec, big: fmtRest(sec), small: 'Min.' })),
      value: cur,
      onSelect: (v) => { store.updateSettings({ defaultRest: v }); toast(`Standard-Pause: ${fmtRest(v)} Min.`, { type: 'success' }); },
    });
  }

  function editWeightStep() {
    gridSheet({
      title: 'Gewichtsschritt',
      hint: 'Um so viel erhöhst du das Gewicht, wenn du dich steigerst. 2,5 kg passt für die meisten Langhantelübungen.',
      options: WEIGHT_STEPS.map((v) => ({ value: v, big: fmtNum(v, 2), small: 'kg' })),
      value: store.settings().weightStep,
      cols: 5,
      onSelect: (v) => { store.updateSettings({ weightStep: v }); toast(`Gewichtsschritt: ${fmtNum(v, 2)} kg`, { type: 'success' }); },
    });
  }

  // -------------------------------------------------------------- Darstellung

  function appearanceSection(s) {
    const opts = [
      { value: 'auto', label: 'Automatisch' },
      { value: 'light', label: 'Hell' },
      { value: 'dark', label: 'Dunkel' },
    ];
    const cur = ['light', 'dark'].includes(s.theme) ? s.theme : 'auto';
    return section('Darstellung',
      h('div.card.pr-themes', { role: 'radiogroup', 'aria-label': 'Darstellung' }, opts.map((o) =>
        h('button.pr-theme' + (o.value === cur ? '.selected' : ''), {
          type: 'button', role: 'radio', 'aria-checked': o.value === cur ? 'true' : 'false', dataset: { theme: o.value },
          onclick: () => { if (o.value !== store.settings().theme) store.updateSettings({ theme: o.value }); },
        },
          h('span.pr-theme-preview.pr-tp-' + o.value,
            h('span.pr-tp-half.pr-tp-l', h('i'), h('i'), h('i')),
            o.value === 'auto' ? h('span.pr-tp-half.pr-tp-d', h('i'), h('i'), h('i')) : null),
          h('span.pr-theme-label', o.label),
          h('span.pr-theme-radio', o.value === cur ? icon('check', { size: 13, stroke: 3.4 }) : null)))),
      h('p.caption', '„Automatisch“ folgt der Einstellung deines iPhones (hell am Tag, dunkel am Abend).'));
  }

  // ------------------------------------------------------------ Claude-Trainer

  function claudeSection(s) {
    const key = (s.apiKey || '').trim();
    const has = !!key;
    return h('section#pr-claude.section',
      h('h2.section-title', 'Claude-Trainer'),
      h('div.card.pr-ai',
        h('div.pr-ai-head',
          h('span.pr-ai-icon', icon('sparkles', { size: 22, stroke: 2 })),
          h('div.pr-ai-headtext',
            h('h3', 'Dein persönlicher Trainer'),
            h('p', 'Claude erstellt Pläne, die zu deinem Ziel, deiner Zeit und deinen Beschwerden passen.'))),
        h('div.pr-modes',
          modeRow('1', 'Ohne API-Schlüssel', 'Standard', !has,
            'KraftLog bereitet alles vor und öffnet Claude (App oder claude.ai). Dort besprichst du den Plan und fügst Claudes Antwort hier ein. Dein normales Claude-Konto reicht.'),
          modeRow('2', 'Mit API-Schlüssel', 'Optional', has,
            'Du chattest direkt in KraftLog und der Plan wird automatisch übernommen. Abrechnung nach Nutzung – meist nur wenige Cent pro Plan.')),
        h('button.btn.btn-ai.btn-block.pr-ai-open', { type: 'button', onclick: () => navigate('#/plans/coach') },
          icon('sparkles', { size: 18 }), 'Claude-Trainer öffnen')),
      keyCard(s),
      has ? modelGroup(s) : null,
      h('div.pr-key-guide',
        h('p.pr-guide-title', xicon('key', { size: 15, stroke: 2.3 }), 'So bekommst du einen Schlüssel'),
        h('ol.pr-guide-steps',
          h('li', 'Auf ', h('strong', 'console.anthropic.com'), ' anmelden und Guthaben aufladen.'),
          h('li', 'Unter ', h('strong', '„API Keys“'), ' auf „Create Key“ tippen.'),
          h('li', 'Schlüssel kopieren und oben einfügen.')),
        h('a.pr-ext-link', { href: 'https://console.anthropic.com/settings/keys', target: '_blank', rel: 'noopener noreferrer' },
          'Anthropic Console öffnen', xicon('external', { size: 15, stroke: 2.3 })),
        h('p.pr-guide-note', xicon('lock', { size: 13, stroke: 2.4 }),
          'Der Schlüssel bleibt nur auf diesem Gerät, wird direkt an Anthropic gesendet und nie in Sicherungen exportiert.')));
  }

  function modeRow(num, title, tag, active, text) {
    return h('div.pr-mode' + (active ? '.active' : ''),
      h('span.pr-mode-num', num),
      h('div.pr-mode-main',
        h('div.pr-mode-title', h('strong', title), h('span.badge' + (active ? '.ai' : ''), active ? 'Aktiv' : tag)),
        h('p', text)));
  }

  function keyCard(s) {
    const saved = (s.apiKey || '').trim();
    const has = !!saved;
    const t = local.keyTest;
    const input = h('input.pr-key-input', {
      type: local.keyVisible ? 'text' : 'password', value: saved, placeholder: 'sk-ant-…',
      autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'done',
      'aria-label': 'API-Schlüssel',
    });
    input.addEventListener('change', () => saveKey(input.value, { silent: local.testPressed }));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
    const eye = h('button.pr-key-eye', {
      type: 'button', 'aria-label': local.keyVisible ? 'Schlüssel verbergen' : 'Schlüssel anzeigen',
      onclick: () => {
        local.keyVisible = !local.keyVisible;
        input.type = local.keyVisible ? 'text' : 'password';
        eye.setAttribute('aria-label', local.keyVisible ? 'Schlüssel verbergen' : 'Schlüssel anzeigen');
        mount(eye, xicon(local.keyVisible ? 'eyeOff' : 'eye', { size: 20 }));
      },
    }, xicon(local.keyVisible ? 'eyeOff' : 'eye', { size: 20 }));

    let status = null;
    if (t.state === 'running') {
      status = h('div.pr-key-status.running', h('span.pr-mini-spinner'), 'Verbindung wird getestet …');
    } else if (t.state === 'ok') {
      status = h('div.pr-key-status.ok', xicon('checkCircle', { size: 18, stroke: 2.3 }), h('span', t.msg));
    } else if (t.state === 'error') {
      status = h('div.pr-key-status.error', xicon('alert', { size: 18, stroke: 2.3 }), h('span', t.msg));
    }

    const canPaste = !!(navigator.clipboard && navigator.clipboard.readText);
    const buttons = has
      ? h('div.btn-row.pr-key-actions',
          h('button.btn.btn-ai-tinted.pr-key-test', { type: 'button', disabled: t.state === 'running', onclick: () => testKey(input) },
            xicon('wifi', { size: 18, stroke: 2.2 }), 'Schlüssel testen'),
          h('button.btn.btn-danger-tinted.pr-key-remove', { type: 'button', onclick: removeKey }, icon('trash', { size: 18 }), 'Entfernen'))
      : h('div.btn-row.pr-key-actions',
          canPaste ? h('button.btn.btn-secondary.pr-key-paste', { type: 'button', onclick: () => pasteKey(input) }, icon('paste', { size: 18 }), 'Einfügen') : null,
          h('button.btn.btn-ai-tinted.pr-key-save', { type: 'button', onclick: () => { if (input.value.trim()) testKey(input); else input.focus(); } },
            'Speichern & testen'));

    // Tippt man direkt auf „Testen“, speichert das Verlassen des Feldes still (der Test meldet sich ohnehin).
    for (const b of buttons.querySelectorAll('.pr-key-test, .pr-key-save')) {
      b.addEventListener('pointerdown', () => { local.testPressed = true; setTimeout(() => { local.testPressed = false; }, 800); });
    }
    return h('div.card.pr-key',
      h('div.pr-key-head',
        h('span.pr-key-label', xicon('key', { size: 16, stroke: 2.3 }), 'API-Schlüssel', h('span.pr-key-opt', '(optional)')),
        h('span.badge' + (has ? (t.state === 'ok' ? '.success' : '.ai') : ''), has ? (t.state === 'ok' ? 'Funktioniert' : 'Gespeichert') : 'Nicht hinterlegt')),
      h('div.pr-key-field', input, eye),
      status,
      buttons);
  }

  function saveKey(raw, { silent = false } = {}) {
    const v = String(raw || '').replace(/\s+/g, '');
    const cur = (store.settings().apiKey || '').trim();
    if (v === cur) return false;
    local.keyTest = { state: 'idle', msg: '' };
    store.updateSettings({ apiKey: v });
    if (!silent) toast(v ? 'API-Schlüssel gespeichert' : 'API-Schlüssel entfernt', { type: 'success' });
    return true;
  }

  async function pasteKey(input) {
    try {
      const text = (await navigator.clipboard.readText() || '').trim();
      if (!text) { toast('Die Zwischenablage ist leer.', { type: 'error' }); return; }
      input.value = text;
      testKey(input);
    } catch {
      toast('Einfügen nicht erlaubt – tippe lange ins Feld und wähle „Einfügen“.', { type: 'error', duration: 4000 });
      input.focus();
    }
  }

  async function testKey(input) {
    if (input) {
      input.blur();
      saveKey(input.value, { silent: true });
    }
    if (!(store.settings().apiKey || '').trim()) return;
    if (local.keyAbort) local.keyAbort.abort();
    const ac = new AbortController();
    local.keyAbort = ac;
    local.keyTest = { state: 'running', msg: '' };
    schedule();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; ac.abort(); }, 30000);
    let result;
    try {
      await callClaude({
        system: 'Dies ist ein Verbindungstest. Antworte nur mit „OK“.',
        messages: [{ role: 'user', content: 'Test' }],
        effort: 'low', maxTokens: 64, signal: ac.signal,
      });
      result = { state: 'ok' };
    } catch (err) {
      const kind = err && err.kind;
      if (kind === 'truncated' || kind === 'refusal') result = { state: 'ok' }; // Claude hat geantwortet → Schlüssel gültig
      else if (kind === 'aborted' && !timedOut) result = null; // abgebrochen (z. B. Seite verlassen)
      else if (timedOut) result = { state: 'error', msg: 'Zeitüberschreitung – Claude hat nicht geantwortet. Bitte Internet prüfen und erneut testen.' };
      else if (kind === 'auth' && /ungültig/.test((err && err.message) || '')) result = { state: 'error', msg: 'Der Schlüssel wurde abgelehnt – er ist ungültig oder wurde gelöscht. Prüfe, ob du ihn vollständig kopiert hast.' };
      else result = { state: 'error', msg: (err && err.message) || 'Unbekannter Fehler.' };
    } finally {
      clearTimeout(timer);
    }
    if (local.keyAbort === ac) local.keyAbort = null;
    if (disposed || !result) return;
    if (result.state === 'ok') {
      const model = MODEL_UI.find((m) => m.id === store.settings().aiModel);
      result.msg = `Der Schlüssel funktioniert${model ? ` (${model.title})` : ''}. Im Claude-Trainer kannst du jetzt direkt chatten.`;
      toast('Schlüssel funktioniert', { type: 'success' });
    }
    local.keyTest = result;
    schedule();
  }

  async function removeKey() {
    const ok = await confirmDialog({
      title: 'API-Schlüssel entfernen?',
      text: 'Der Claude-Trainer funktioniert danach weiter über die Claude-App. Du kannst den Schlüssel jederzeit erneut einfügen.',
      confirmLabel: 'Entfernen', danger: true,
    });
    if (!ok) return;
    if (local.keyAbort) local.keyAbort.abort();
    local.keyTest = { state: 'idle', msg: '' };
    local.keyVisible = false;
    store.updateSettings({ apiKey: '' });
    toast('API-Schlüssel entfernt', { type: 'success' });
  }

  function modelGroup(s) {
    const cur = s.aiModel || (MODEL_UI[0] && MODEL_UI[0].id);
    return h('div.pr-models',
      h('p.pr-sub-title', 'Modell'),
      h('div.list-group', { role: 'radiogroup', 'aria-label': 'Modell' }, MODEL_UI.map((m) =>
        h('button.list-row.pr-radio-row' + (m.id === cur ? '.selected' : ''), {
          type: 'button', role: 'radio', 'aria-checked': m.id === cur ? 'true' : 'false', dataset: { model: m.id },
          onclick: () => {
            if (m.id === store.settings().aiModel) return;
            local.keyTest = { state: 'idle', msg: '' };
            store.updateSettings({ aiModel: m.id });
            toast(`Modell: ${m.title}`, { type: 'success' });
          },
        },
          h('span.list-row-main', h('span.list-row-title', m.title), m.desc ? h('span.list-row-subtitle', m.desc) : null),
          h('span.pr-radio-check', m.id === cur ? icon('check', { size: 18, stroke: 2.8 }) : null)))),
      h('p.caption', 'Gilt nur für den Chat mit API-Schlüssel. Opus liefert die durchdachtesten Pläne, Sonnet antwortet schneller und kostet weniger.'));
  }

  // -------------------------------------------------------------------- Daten

  function dataSection() {
    const last = store.getMeta('lastBackupAt');
    const c = counts();
    const hasData = c.workouts + c.plans + c.foodLog + c.bodyweight > 0;
    const days = last ? Math.floor((Date.now() - last) / 86400000) : null;
    const stale = hasData && (last == null || days >= 30);
    const lastText = last ? `Zuletzt: ${formatRelativeDay(last)}${days >= 2 ? ` (vor ${days} Tagen)` : ''}` : 'Noch keine Sicherung erstellt';
    return section('Daten',
      stale ? h('div.pr-backup-warn',
        xicon('alert', { size: 20, stroke: 2.2 }),
        h('span', last ? `Deine letzte Sicherung ist ${days} Tage alt.` : 'Du hast noch keine Sicherung.', ' Ohne Sicherung sind deine Daten weg, wenn du die App löschst.')) : null,
      h('div.list-group',
        row({ ic: 'share', color: '#0a84ff', title: 'Sicherung exportieren', subtitle: lastText, onclick: exportBackup, cls: 'pr-export' }),
        row({ ic: 'download', color: '#34c759', title: 'Sicherung importieren', subtitle: 'Ersetzt die Daten auf diesem Gerät', onclick: () => fileInput.click(), cls: 'pr-import' }),
        row({ ic: 'database', color: '#8e8e93', title: 'Speicher', subtitle: countsText(c), cls: 'pr-storage-row', right: h('span.list-row-value.pr-storage-val', local.storage ? fmtBytes(local.storage.usage) : '…') })),
      h('p.caption', 'Alles liegt nur auf diesem Gerät. Speichere die Sicherung z. B. über „In Dateien sichern“ in iCloud Drive.'),
      h('div.list-group.mt-16',
        row({ ic: 'trash', color: '#ff3b30', title: 'Alle Daten löschen', onclick: clearAllFlow, chevron: false, cls: 'danger.pr-clear-row' })));
  }

  function refreshStorage() {
    if (!(navigator.storage && navigator.storage.estimate)) {
      const el = root.querySelector('.pr-storage-val');
      if (el) el.textContent = '';
      return;
    }
    navigator.storage.estimate().then((e) => {
      if (disposed) return;
      local.storage = { usage: e.usage || 0 };
      const el = root.querySelector('.pr-storage-val');
      if (el) el.textContent = fmtBytes(local.storage.usage);
    }).catch(() => {});
  }

  /** Sicherung als Datei: iOS-Teilen-Menü („In Dateien sichern“), sonst Download. */
  async function exportBackup() {
    let json;
    try {
      json = JSON.stringify(store.exportAll());
    } catch (err) {
      console.error(err);
      toast('Sicherung konnte nicht erstellt werden.', { type: 'error' });
      return;
    }
    const name = `KraftLog-Sicherung-${todayKey()}.json`;
    let file = null;
    if (navigator.share && typeof File === 'function') {
      for (const type of ['application/json', 'text/plain']) {
        try {
          const f = new File([json], name, { type });
          if (!navigator.canShare || navigator.canShare({ files: [f] })) { file = f; break; }
        } catch { /* nächster Typ */ }
      }
    }
    if (file) {
      try {
        await navigator.share({ files: [file] });
        store.setMeta('lastBackupAt', Date.now());
        toast('Sicherung erstellt', { type: 'success' });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return; // Nutzer hat abgebrochen
        console.warn('Teilen fehlgeschlagen, lade herunter', err);
      }
    }
    try {
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      const a = h('a', { href: url, download: name, style: 'display:none' });
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      store.setMeta('lastBackupAt', Date.now());
      toast('Sicherung heruntergeladen', { type: 'success' });
    } catch (err) {
      console.error(err);
      toast('Sicherung konnte nicht gespeichert werden.', { type: 'error' });
    }
  }

  function clearAllFlow() {
    const c = counts();
    const word = 'LÖSCHEN';
    const input = h('input.input.pr-clear-input', {
      type: 'text', placeholder: word, autocomplete: 'off', autocapitalize: 'characters', autocorrect: 'off', spellcheck: 'false',
      'aria-label': `Zur Bestätigung ${word} eingeben`, enterkeyhint: 'done',
    });
    const btn = h('button.btn.btn-danger.pr-clear-confirm', { type: 'button', disabled: true, onclick: () => doClear() }, 'Alles löschen');
    input.addEventListener('input', () => { btn.disabled = input.value.trim().toUpperCase() !== word; });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !btn.disabled) doClear(); });
    const items = [
      plural(c.workouts, 'Training', 'Trainings'),
      plural(c.plans, 'Trainingsplan', 'Trainingspläne'),
      plural(c.foodLog, 'Ernährungseintrag', 'Ernährungseinträge'),
      plural(c.bodyweight, 'Gewichtseintrag', 'Gewichtseinträge'),
      'Profil, Einstellungen und API-Schlüssel',
    ];
    const content = h('div.pr-clear',
      h('div.pr-clear-icon', icon('trash', { size: 30, stroke: 2 })),
      h('p.pr-clear-lead', 'Das löscht unwiderruflich alles auf diesem Gerät:'),
      h('ul.pr-clear-list', items.map((t) => h('li', t))),
      h('button.btn.btn-tinted.btn-block.pr-clear-export', { type: 'button', onclick: exportBackup }, xicon('share', { size: 18 }), 'Vorher Sicherung exportieren'),
      h('label.field.mt-16', h('span.field-label', `Zur Bestätigung „${word}“ eingeben`), input));
    let s = null;
    async function doClear() {
      if (btn.disabled) return;
      btn.disabled = true;
      try {
        if (local.keyAbort) local.keyAbort.abort();
        await store.clearAll();
        try { localStorage.clear(); } catch { /* egal */ }
        flash('Alle Daten wurden gelöscht', 'info');
        s && s.close();
        history.replaceState(null, '', '#/welcome');
        location.reload();
      } catch (err) {
        console.error(err);
        toast('Löschen fehlgeschlagen: ' + (err && err.message ? err.message : err), { type: 'error' });
        btn.disabled = false;
      }
    }
    s = sheet({
      title: 'Alle Daten löschen?',
      content,
      actions: [h('button.btn.btn-secondary', { type: 'button', onclick: () => s.close() }, 'Abbrechen'), btn],
    });
  }

  // -------------------------------------------------------------------- Hilfe

  function helpSection() {
    const installed = isStandalone();
    return section('Hilfe',
      h('div.list-group',
        row({ ic: 'phone', color: '#0a84ff', title: 'Als App installieren', value: installed ? 'Installiert' : null, onclick: () => installGuideSheet(), cls: 'pr-help-install' }),
        row({ ic: 'lock', color: '#34c759', title: 'Wo sind meine Daten?', onclick: dataHelpSheet, cls: 'pr-help-data' }),
        row({ ic: 'sparkles', color: '#7b61ff', title: 'Claude-Trainer – so geht’s', onclick: claudeHelpSheet, cls: 'pr-help-claude' }),
        row({ ic: 'repeat', color: '#ff9f0a', title: 'Einführung erneut ansehen', onclick: () => navigate('#/welcome') })),
      h('p.caption.pr-loss-note', 'Daten gehen verloren, wenn du die App vom Home-Bildschirm löschst – mach regelmäßig Sicherungen.'));
  }

  function helpItems(items) {
    return h('div.pr-help-list', items.map(([ic, color, title, text]) =>
      h('div.pr-help-item',
        h('span.list-row-icon', { style: `--icon-bg:${color}` }, xicon(ic, { size: 18, stroke: 2.2 })),
        h('div', h('strong', title), h('p', text)))));
  }

  function dataHelpSheet() {
    sheet({
      title: 'Wo sind meine Daten?',
      content: h('div.pr-help', helpItems([
        ['lock', '#34c759', 'Nur auf diesem Gerät', 'KraftLog speichert alles lokal auf deinem iPhone. Kein Konto, keine Cloud, keine Werbung, kein Tracking.'],
        ['alert', '#ff9f0a', 'Achtung beim Löschen der App', 'Daten gehen verloren, wenn du die App vom Home-Bildschirm löschst – mach regelmäßig Sicherungen.'],
        ['share', '#0a84ff', 'Sicherung erstellen', 'Profil → Daten → „Sicherung exportieren“. Wähle im Teilen-Menü „In Dateien sichern“, z. B. in iCloud Drive.'],
        ['download', '#5e5ce6', 'Auf neues iPhone umziehen', 'KraftLog dort installieren, dann „Sicherung importieren“ und die Datei auswählen.'],
        ['key', '#8e8e93', 'API-Schlüssel', 'Wird nie in Sicherungen gespeichert. Nach einem Umzug fügst du ihn einfach neu ein.'],
        ['wifi', '#7b61ff', 'Internet', 'KraftLog funktioniert offline. Nur der Claude-Trainer braucht Internet – dabei gehen deine Angaben an Claude (Anthropic).'],
      ])),
    });
  }

  function claudeHelpSheet() {
    sheet({
      title: 'Der Claude-Trainer',
      content: h('div.pr-help', helpItems([
        ['sparkles', '#7b61ff', 'Was er macht', 'Claude kennt dein Profil und – wenn du willst – deine bisherigen Trainings und stellt daraus einen Plan zusammen, der zu dir passt.'],
        ['phone', '#0a84ff', 'Ohne API-Schlüssel (Standard)', 'KraftLog kopiert eine fertige Anfrage und öffnet Claude. Besprich den Plan dort, kopiere Claudes letzte Antwort und füge sie im Trainer ein.'],
        ['key', '#ff9f0a', 'Mit API-Schlüssel (optional)', 'Du chattest direkt in der App. Abgerechnet wird bei Anthropic nach Nutzung – ein Plan kostet meist nur wenige Cent.'],
        ['checkCircle', '#34c759', 'Plan übernehmen', 'Der fertige Plan wird als aktiver Plan gespeichert und erscheint sofort im Training-Tab.'],
      ]),
      h('button.btn.btn-ai.btn-block.mt-16', { type: 'button', onclick: () => { closeAllSheets(); navigate('#/plans/coach'); } },
        icon('sparkles', { size: 18 }), 'Claude-Trainer öffnen')),
    });
  }

  function footer() {
    return h('footer.pr-footer',
      h('img.pr-footer-icon', { src: 'icons/icon-192.png', alt: '', width: 44, height: 44 }),
      h('strong', 'KraftLog 1.0'),
      h('span', 'Werbefrei · Ohne Konto · Deine Daten bleiben bei dir'));
  }

  // ---------------------------------------------------------- Sheet-Bausteine

  function choiceSheet({ title, options, value, onSelect }) {
    let done = false;
    const list = h('div.pr-opts.pr-sheet-opts', { role: 'radiogroup', 'aria-label': title }, options.map((o) =>
      optCard({
        title: o.title, desc: o.desc, lead: o.lead, selected: o.value === value, compact: !o.desc,
        onclick: (e) => {
          if (done) return;
          done = true;
          list.querySelectorAll('.pr-opt').forEach((b) => { b.classList.remove('selected'); mount(b.querySelector('.pr-opt-check')); });
          const btn = e.currentTarget;
          btn.classList.add('selected');
          mount(btn.querySelector('.pr-opt-check'), icon('check', { size: 15, stroke: 3.2 }));
          setTimeout(() => {
            s.close();
            if (o.value !== value) onSelect(o.value);
          }, 180);
        },
      })));
    const s = sheet({ title, content: list });
    return s;
  }

  function gridSheet({ title, hint, options, value, onSelect, cols = 3 }) {
    let done = false;
    const grid = h('div.pr-grid' + (cols === 5 ? '.cols-5' : ''), { role: 'radiogroup', 'aria-label': title }, options.map((o) =>
      h('button.pr-grid-item' + (o.value === value ? '.selected' : ''), {
        type: 'button', role: 'radio', 'aria-checked': o.value === value ? 'true' : 'false',
        onclick: (e) => {
          if (done) return;
          done = true;
          grid.querySelectorAll('.pr-grid-item').forEach((b) => b.classList.remove('selected'));
          e.currentTarget.classList.add('selected');
          setTimeout(() => { s.close(); if (o.value !== value) onSelect(o.value); }, 180);
        },
      }, h('strong', o.big), h('span', o.small))));
    const s = sheet({ title, content: h('div', grid, hint ? h('p.pr-sheet-hint', hint) : null) });
    return s;
  }

  // ------------------------------------------------------------------- Start

  const unsubs = [
    'meta:profile', 'meta:settings', 'meta:nutritionTargets', 'meta:lastBackupAt',
    'workouts', 'plans', 'foodLog', 'bodyweight', 'exercises',
  ].map((k) => store.on(k, schedule));

  draw();
  if (ctx.parts[0] === 'claude') {
    requestAnimationFrame(() => {
      const el = document.getElementById('pr-claude');
      if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 12 });
    });
  }

  return () => {
    disposed = true;
    unsubs.forEach((u) => u());
    if (local.keyAbort) local.keyAbort.abort();
  };
}

/** Alle offenen Sheets schließen (z. B. nach Navigation aus einem Sheet heraus). */
function closeAllSheets() {
  document.querySelectorAll('#overlay-root .sheet-wrap .sheet-close').forEach((b) => b.click());
}
