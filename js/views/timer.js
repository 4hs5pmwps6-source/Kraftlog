// Pausentimer (Controller) + eigenständige Timer-Seite (#/training/timer).
//
// Der Timer speichert nur { endAt, total, label } in meta 'restTimer'. Die Restzeit wird IMMER aus
// endAt berechnet (iOS pausiert JavaScript im Hintergrund – Ticks zählen wäre unzuverlässig).
// Dadurch übersteht er Neuladen, App-Wechsel und Bildschirmsperre.
//
//   restTimer.start(sec, { label })  restTimer.add(sec)  restTimer.stop()
//   restTimer.state() → { running, endAt, total, remaining, remainingMs, progress, label }
//   restTimer.on((state, type, info) => ...) → unsubscribe   (type: start|change|tick|stop|done)

import { store } from '../store.js';
import { h, icon, mount, header, segmented, beep, unlockAudio, navigate } from '../ui.js';
import { formatDuration } from '../util.js';

const META_KEY = 'restTimer';
const SW_KEY = 'trStopwatch';
const TICK_MS = 250;
const LATE_MS = 4000; // länger abgelaufen (App war im Hintergrund) → kein Ton mehr

const listeners = new Set();
let loop = null;
let internalWrite = false;
let wakeLock = null;

function raw() {
  const t = store.getMeta(META_KEY);
  return t && typeof t.endAt === 'number' ? t : null;
}

function computeState() {
  const t = raw();
  if (!t) return { running: false, endAt: null, total: 0, remaining: 0, remainingMs: 0, progress: 0, label: '' };
  const ms = Math.max(0, t.endAt - Date.now());
  const total = Math.max(1, Number(t.total) || 1);
  return {
    running: ms > 0,
    endAt: t.endAt,
    total,
    remaining: Math.ceil(ms / 1000),
    remainingMs: ms,
    progress: Math.min(1, ms / (total * 1000)),
    label: t.label || '',
  };
}

function writeMeta(value) {
  internalWrite = true;
  try { store.setMeta(META_KEY, value); } finally { internalWrite = false; }
}

function emit(type, info) {
  const st = computeState();
  for (const fn of [...listeners]) {
    try { fn(st, type, info); } catch (e) { console.error(e); }
  }
}

function ensureLoop() {
  if (raw() && !loop) loop = setInterval(tick, TICK_MS);
  if (!raw() && loop) { clearInterval(loop); loop = null; }
}

function tick() {
  const t = raw();
  if (!t) { ensureLoop(); return; }
  const ms = t.endAt - Date.now();
  if (ms <= 0) finish(-ms);
  else emit('tick');
}

function finish(overdueMs) {
  const late = overdueMs > LATE_MS;
  const label = raw()?.label || '';
  writeMeta(null);
  ensureLoop();
  releaseWakeLock();
  if (!late && store.settings().sound) beep(3);
  emit('done', { late, label });
}

let wakePending = false;
async function requestWakeLock() {
  // Bildschirm während der Pause anlassen, damit der Ton am Ende kommt (iOS 16.4+).
  if (!('wakeLock' in navigator) || wakeLock || wakePending || document.visibilityState !== 'visible') return;
  wakePending = true; // zwei schnelle Starts dürfen keine zweite, nie freigegebene Sperre anfordern
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (!raw()) { lock.release().catch(() => {}); return; }
    wakeLock = lock;
    lock.addEventListener('release', () => { if (wakeLock === lock) wakeLock = null; });
  } catch { wakeLock = null; } finally { wakePending = false; }
}

function releaseWakeLock() {
  const lock = wakeLock;
  wakeLock = null;
  if (lock) lock.release().catch(() => {});
}

// Änderungen von außen (Import, „Alle Daten löschen“) übernehmen.
store.on('meta:' + META_KEY, () => { if (!internalWrite) { ensureLoop(); emit('change'); } });
store.on('*', (d) => { if (d && (d.type === 'import' || d.type === 'clear')) { ensureLoop(); emit('change'); } });

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (raw()) { tick(); if (raw()) requestWakeLock(); }
});

export const restTimer = {
  start(seconds, { label = '' } = {}) {
    const sec = Math.max(1, Math.round(Number(seconds) || 0));
    writeMeta({ endAt: Date.now() + sec * 1000, total: sec, label });
    ensureLoop();
    requestWakeLock();
    emit('start');
  },
  add(sec) {
    const t = raw();
    if (!t) return;
    const ms = t.endAt - Date.now() + sec * 1000;
    if (ms <= 400) { this.stop(); return; }
    writeMeta({ ...t, endAt: t.endAt + sec * 1000, total: Math.max(1, (Number(t.total) || 0) + sec, Math.ceil(ms / 1000)) });
    emit('change');
  },
  stop() {
    const had = !!raw();
    writeMeta(null);
    ensureLoop();
    releaseWakeLock();
    if (had) emit('stop');
  },
  state() { ensureLoop(); return computeState(); },
  on(fn) {
    listeners.add(fn);
    ensureLoop();
    return () => listeners.delete(fn);
  },
  /** Nach dem Start aufrufen: Schleife wieder aufnehmen, falls ein Timer aus der letzten Sitzung läuft. */
  resume() { if (raw()) tick(); ensureLoop(); },
};

/** "1:30" für Sekunden. */
export function fmtClock(sec) { return formatDuration(Math.max(0, sec)); }

// ===========================================================================
// Stoppuhr (persistiert in meta 'trStopwatch': { running, startedAt, base, laps[] })
// ===========================================================================

function swState() {
  const s = store.getMeta(SW_KEY);
  return s && typeof s === 'object' ? s : { running: false, startedAt: 0, base: 0, laps: [] };
}
function swElapsed(s = swState()) { return (s.base || 0) + (s.running ? Date.now() - s.startedAt : 0); }
function swSave(s) { store.setMeta(SW_KEY, s); }

function fmtStopwatch(ms) {
  const totalCs = Math.floor(ms / 100); // Zehntelsekunden
  const tenths = totalCs % 10;
  const totalSec = Math.floor(totalCs / 10);
  const hh = Math.floor(totalSec / 3600);
  const mm = Math.floor((totalSec % 3600) / 60);
  const ss = totalSec % 60;
  const core = hh ? `${hh}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  return `${core},${tenths}`;
}

// ===========================================================================
// Timer-Seite
// ===========================================================================

const PRESETS = [30, 60, 90, 120, 180, 300];
let pageMode = 'rest';
let selectedSec = null;

function bigRing(size, stroke) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const el = h('div.tr-tp-ring', { style: `width:${size}px;height:${size}px` });
  el.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--fill)" stroke-width="${stroke}"/>
    <circle class="tr-tp-ring-fg" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}" stroke-linecap="round"
      stroke-dasharray="${c}" stroke-dashoffset="0" transform="rotate(-90 ${size / 2} ${size / 2})"/>
  </svg>`;
  const fg = el.querySelector('.tr-tp-ring-fg');
  el.setProgress = (v) => { fg.style.strokeDashoffset = String(c * (1 - Math.max(0, Math.min(1, v)))); };
  return el;
}

/** Rendert #/training/timer. Gibt Aufräumfunktion zurück. */
export function renderTimerPage(root, ctx) {
  const from = ctx.query.get('from');
  const back = from === 'workout' ? '#/training/workout' : '#/training';
  const backLabel = 'Training';
  if (selectedSec == null) selectedSec = store.settings().defaultRest || 90;

  const cleanups = [];
  const body = h('div.tr-tp-body');
  const seg = segmented({
    options: [{ value: 'rest', label: 'Pausentimer' }, { value: 'stopwatch', label: 'Stoppuhr' }],
    value: pageMode,
    onchange: (v) => { pageMode = v; draw(); },
  });

  mount(root,
    header({ title: 'Timer', back, backLabel }),
    h('div.tr-tp-seg', seg),
    body,
  );

  let teardown = null;
  function draw() {
    if (teardown) { teardown(); teardown = null; }
    teardown = pageMode === 'rest' ? drawRest() : drawStopwatch();
  }

  // ----------------------------------------------------------- Pausentimer
  function drawRest() {
    const ring = bigRing(264, 14);
    const timeEl = h('div.tr-tp-time');
    const subEl = h('div.tr-tp-sub');
    ring.appendChild(h('div.tr-tp-ring-center', timeEl, subEl));

    const presetBtns = PRESETS.map((p) => h('button.tr-tp-preset', {
      type: 'button',
      onclick: () => { unlockAudio(); selectedSec = p; restTimer.start(p, { label: 'Timer' }); update(); },
    }, fmtClock(p)));

    const mainBtn = h('button.tr-tp-main', { type: 'button', onclick: () => {
      unlockAudio();
      if (restTimer.state().running) restTimer.stop();
      else restTimer.start(selectedSec, { label: 'Timer' });
      update();
    } });
    const adj = (d) => h('button.tr-tp-adj', {
      type: 'button',
      'aria-label': d > 0 ? '15 Sekunden mehr' : '15 Sekunden weniger',
      onclick: () => {
        if (restTimer.state().running) restTimer.add(d);
        else selectedSec = Math.min(3600, Math.max(5, selectedSec + d));
        update();
      },
    }, d > 0 ? '+15 s' : '−15 s');

    let flashT = null;
    function update(type) {
      const st = restTimer.state();
      const running = st.running;
      ring.classList.toggle('running', running);
      ring.classList.toggle('ending', running && st.remaining <= 5);
      if (running) {
        timeEl.textContent = fmtClock(st.remaining);
        subEl.textContent = st.label && st.label !== 'Timer' ? `Pause · ${st.label}` : 'Pause läuft';
        ring.setProgress(st.progress);
      } else if (!ring.classList.contains('done')) {
        timeEl.textContent = fmtClock(selectedSec);
        subEl.textContent = 'Bereit';
        ring.setProgress(1);
      }
      for (let i = 0; i < PRESETS.length; i++) {
        presetBtns[i].classList.toggle('active', !running && PRESETS[i] === selectedSec || running && PRESETS[i] === st.total);
      }
      mount(mainBtn, icon(running ? 'stop' : 'play', { size: 30 }), h('span', running ? 'Stopp' : 'Start'));
      mainBtn.classList.toggle('stop', running);
      mainBtn.setAttribute('aria-label', running ? 'Timer stoppen' : 'Timer starten');
      if (type === 'done') {
        ring.classList.add('done');
        timeEl.textContent = 'Fertig';
        subEl.textContent = 'Weiter geht’s!';
        ring.setProgress(1);
        clearTimeout(flashT);
        flashT = setTimeout(() => { ring.classList.remove('done'); update(); }, 2200);
      }
      if (type === 'start') { ring.classList.remove('done'); clearTimeout(flashT); }
    }

    const sound = store.settings().sound;
    mount(body,
      h('div.tr-tp-stage', ring),
      h('div.tr-tp-controls', adj(-15), mainBtn, adj(15)),
      h('div.tr-tp-presets', presetBtns),
      h('p.caption.center.tr-tp-hint',
        'Der Timer läuft weiter, auch wenn du die Seite verlässt oder die App neu startest.',
        sound ? ' Am Ende ertönt ein Signal.' : ' Ton ist aus (Profil → Training).'),
    );
    update();
    const off = restTimer.on((st, type) => update(type));
    return () => { off(); clearTimeout(flashT); };
  }

  // ----------------------------------------------------------- Stoppuhr
  function drawStopwatch() {
    const timeEl = h('div.tr-sw-time');
    const startBtn = h('button.tr-tp-main', { type: 'button', onclick: () => {
      const s = swState();
      if (s.running) swSave({ ...s, running: false, base: swElapsed(s), startedAt: 0 });
      else swSave({ ...s, running: true, startedAt: Date.now() });
      update();
    } });
    const sideBtn = h('button.tr-tp-adj.tr-sw-side', { type: 'button', onclick: () => {
      const s = swState();
      if (s.running) {
        swSave({ ...s, laps: [...(s.laps || []), swElapsed(s)] });
      } else {
        swSave({ running: false, startedAt: 0, base: 0, laps: [] });
      }
      update();
    } });
    const lapsEl = h('div.tr-sw-laps');

    function update() {
      const s = swState();
      const el = swElapsed(s);
      timeEl.textContent = fmtStopwatch(el);
      mount(startBtn, icon(s.running ? 'pause' : 'play', { size: 30 }), h('span', s.running ? 'Pause' : (el > 0 ? 'Weiter' : 'Start')));
      startBtn.classList.toggle('stop', s.running);
      sideBtn.textContent = s.running ? 'Runde' : 'Zurück­setzen';
      sideBtn.disabled = !s.running && el === 0;
      renderLaps(s);
    }
    let lapsKey = '';
    function renderLaps(s) {
      const laps = s.laps || [];
      const key = laps.join(',');
      if (key === lapsKey) return;
      lapsKey = key;
      if (!laps.length) { mount(lapsEl); return; }
      const rows = laps.map((t, i) => ({ n: i + 1, split: t - (i ? laps[i - 1] : 0), total: t })).reverse();
      mount(lapsEl, h('div.list-group', rows.map((r) => h('div.list-row.tr-sw-lap',
        h('span.list-row-main', h('span.list-row-title', `Runde ${r.n}`)),
        h('span.tr-sw-split', fmtStopwatch(r.split)),
        h('span.list-row-value', fmtStopwatch(r.total))))));
    }

    mount(body,
      h('div.tr-tp-stage.tr-sw-stage', h('div.tr-sw-face', timeEl, h('div.tr-tp-sub', 'Stoppuhr'))),
      h('div.tr-tp-controls', sideBtn, startBtn, h('span.tr-tp-adj-spacer')),
      lapsEl,
    );
    update();
    const iv = setInterval(() => { if (swState().running) update(); }, 100);
    return () => clearInterval(iv);
  }

  draw();
  cleanups.push(() => { if (teardown) teardown(); });
  return () => cleanups.forEach((f) => f());
}

// Für Anzeigen in anderen Modulen
export function formatRest(sec) {
  if (!sec) return '–';
  if (sec < 60) return `${sec} s`;
  const m = Math.floor(sec / 60), s = sec % 60;
  return s ? `${m}:${String(s).padStart(2, '0')} Min.` : `${m} Min.`;
}

