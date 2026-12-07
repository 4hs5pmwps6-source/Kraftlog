// Abhängigkeitsfreie SVG-Diagramme im Stil von Apple Health.
//
//   lineChart({ data:[{x, y, ...}], color, height, yFormat, onSelect, ... })  → Element
//   barChart({ data:[{label, value, ...}], color, height, yFormat, onSelect, ... }) → Element
//   (alternativ lineChart(el, opts) / barChart(el, opts): rendert in ein vorhandenes Element)
//   heatmap({ weeks, end, days: Map(dateKey → {level, ...}), onSelect })      → Element
//   hBars({ rows:[{label, value, valueLabel, color, sub}] })                  → Element
//
// Alle Farben kommen aus CSS-Variablen (hell/dunkel). Die Diagramme messen ihre Breite selbst
// (ResizeObserver) und zeichnen sich passend neu, Texte bleiben dadurch immer 1:1 scharf.
// Antippen/Ziehen wählt einen Wert: mit `onSelect(punkt|null)` übernimmt die aufrufende View
// die Anzeige (z. B. im Kartenkopf), sonst erscheint ein eingebauter Tooltip.

import { h, mount } from './ui.js';
import { fmtNum, dateKey, parseDateKey, addDays, weekStartKey, todayKey } from './util.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const DAY = 86400000;
let uidCounter = 0;

function s(tag, attrs = {}, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.setAttribute('class', v);
    else if (k === 'text') el.textContent = v;
    else el.setAttribute(k, String(v));
  }
  for (const c of children) if (c) el.appendChild(c);
  return el;
}

const r1 = (n) => Math.round(n * 10) / 10;

// ---------------------------------------------------------------------------
// Skalen & Achsen
// ---------------------------------------------------------------------------

/** "Schöne" Schrittweite (1, 2, 2,5, 5 × 10^n). */
export function niceStep(range, count = 4) {
  if (!(range > 0)) return 1;
  const raw = range / Math.max(1, count);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return step * mag;
}

/**
 * Wertebereich mit runden Teilstrichen.
 * zero: Achse beginnt bei 0 (Balken). minSpan: Mindestspanne (z. B. 2 kg beim Körpergewicht).
 */
export function niceTicks(min, max, { count = 3, zero = false, minSpan = 0, integer = false } = {}) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) { min = 0; max = 1; }
  const nonNeg = min >= 0;
  if (zero) min = Math.min(0, min);
  if (max - min < minSpan) {
    if (zero) max = min + minSpan;
    else { const mid = (max + min) / 2; min = mid - minSpan / 2; max = mid + minSpan / 2; }
  }
  if (max - min <= 0) { const pad = Math.abs(max) * 0.1 || 1; max += pad; if (!zero) min -= pad; }
  if (!zero) { const span = max - min; min -= span * 0.1; max += span * 0.1; }
  if (nonNeg && min < 0) min = 0;
  const step = integer ? Math.max(1, Math.round(niceStep(max - min, count))) : niceStep(max - min, count);
  const lo = zero ? 0 : Math.floor(min / step + 1e-9) * step;
  let hi = Math.ceil(max / step - 1e-9) * step;
  if (hi <= lo) hi = lo + step;
  const ticks = [];
  for (let v = lo; v <= hi + step * 1e-6; v += step) ticks.push(Math.round(v / step) * step);
  return { min: lo, max: hi, ticks, step };
}

const fmtMonth = new Intl.DateTimeFormat('de-DE', { month: 'short' });
const fmtDayMonth = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'short' });

function monthLabel(d, withYear) {
  const m = fmtMonth.format(d);
  return withYear ? `${m} ${String(d.getFullYear()).slice(2)}` : m;
}

/** Zeit-Teilstriche (Tag/Woche/Monat/Quartal/Jahr) für einen ms-Bereich. */
export function timeTicks(minX, maxX, maxTicks = 5) {
  const days = (maxX - minX) / DAY;
  const out = [];
  const startKey = dateKey(new Date(minX));
  const crossYear = new Date(minX).getFullYear() !== new Date(maxX).getFullYear();
  if (days <= 8) {
    for (let k = startKey; parseDateKey(k).getTime() <= maxX; k = addDays(k, 1)) {
      const d = parseDateKey(k);
      if (d.getTime() >= minX - 1) out.push({ x: d.getTime(), label: fmtDayMonth.format(d) });
    }
    return out;
  }
  if (days <= 75) {
    const stepW = days <= 38 ? 1 : 2;
    let k = weekStartKey(new Date(minX));
    if (parseDateKey(k).getTime() < minX) k = addDays(k, 7);
    for (; parseDateKey(k).getTime() <= maxX; k = addDays(k, 7 * stepW)) {
      const d = parseDateKey(k);
      out.push({ x: d.getTime(), label: fmtDayMonth.format(d) });
    }
    return out;
  }
  const months = days / 30.4;
  const stepM = months <= 5 ? 1 : months <= 10 ? 2 : months <= 18 ? 3 : months <= 36 ? 6 : 12;
  const d0 = new Date(minX);
  let d = new Date(d0.getFullYear(), d0.getMonth(), 1);
  if (d.getTime() < minX) d = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  while (d.getMonth() % stepM !== 0 && stepM > 1) d = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  for (; d.getTime() <= maxX; d = new Date(d.getFullYear(), d.getMonth() + stepM, 1)) {
    const yearly = stepM >= 12;
    out.push({ x: d.getTime(), label: yearly ? String(d.getFullYear()) : monthLabel(d, crossYear && (d.getMonth() === 0 || stepM >= 6)) });
  }
  return out;
}

/** Monotone kubische Interpolation (kein Überschwingen) – wie d3.curveMonotoneX. */
export function smoothPath(pts) {
  const n = pts.length;
  if (!n) return '';
  if (n === 1) return `M${r1(pts[0][0])},${r1(pts[0][1])}`;
  if (n === 2) return `M${r1(pts[0][0])},${r1(pts[0][1])}L${r1(pts[1][0])},${r1(pts[1][1])}`;
  const sign = (v) => (v < 0 ? -1 : 1);
  const t = new Array(n).fill(0);
  const sl = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = pts[i + 1][0] - pts[i][0];
    sl.push(dx ? (pts[i + 1][1] - pts[i][1]) / dx : 0);
  }
  for (let i = 1; i < n - 1; i++) {
    const h0 = pts[i][0] - pts[i - 1][0], h1 = pts[i + 1][0] - pts[i][0];
    const s0 = sl[i - 1], s1 = sl[i];
    const p = (s0 * h1 + s1 * h0) / ((h0 + h1) || 1);
    t[i] = (sign(s0) + sign(s1)) * Math.min(Math.abs(s0), Math.abs(s1), 0.5 * Math.abs(p)) || 0;
  }
  t[0] = (3 * sl[0] - t[1]) / 2;
  t[n - 1] = (3 * sl[n - 2] - t[n - 2]) / 2;
  // Endtangenten begrenzen (sonst Überschwingen an den Rändern)
  if (sign(t[0]) !== sign(sl[0]) || Math.abs(t[0]) > 3 * Math.abs(sl[0])) t[0] = sl[0];
  if (sign(t[n - 1]) !== sign(sl[n - 2]) || Math.abs(t[n - 1]) > 3 * Math.abs(sl[n - 2])) t[n - 1] = sl[n - 2];
  let d = `M${r1(pts[0][0])},${r1(pts[0][1])}`;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
    const dx = (x1 - x0) / 3;
    d += `C${r1(x0 + dx)},${r1(y0 + t[i] * dx)} ${r1(x1 - dx)},${r1(y1 - t[i + 1] * dx)} ${r1(x1)},${r1(y1)}`;
  }
  return d;
}

/** Ungefähre Textbreite (11px Systemschrift). */
function textW(str, size = 11) { return String(str).length * size * 0.56 + 2; }

/**
 * Achsenbeschriftungen ohne Überlappung platzieren: von rechts (aktuell) nach links,
 * bei Platzmangel nur jede 2./3./… Beschriftung. items: [{ x, label, x0?, x1? }] aufsteigend.
 */
function placeLabels(items, minX, maxX, gap = 7) {
  for (let stride = 1; stride <= Math.max(1, items.length); stride++) {
    const pick = [];
    for (let i = items.length - 1; i >= 0; i -= stride) pick.unshift(items[i]);
    const placed = [];
    let lastRight = -Infinity, ok = true;
    for (const it of pick) {
      const w = textW(it.label);
      let anchor = 'middle', tx = it.x, left = it.x - w / 2;
      if (left < minX) { anchor = 'start'; tx = Math.max(minX, it.x0 ?? it.x); left = tx; }
      if (left + w > maxX) { anchor = 'end'; tx = Math.min(maxX, it.x1 ?? it.x); left = tx - w; }
      if (left < lastRight + gap) { ok = false; break; }
      lastRight = left + w;
      placed.push({ ...it, anchor, tx });
    }
    if (ok) return placed;
  }
  return [];
}

// ---------------------------------------------------------------------------
// Größenbeobachtung (ein gemeinsamer ResizeObserver)
// ---------------------------------------------------------------------------

let ro = null;
function observe(el) {
  if (typeof ResizeObserver === 'undefined') return;
  if (!ro) {
    ro = new ResizeObserver((entries) => {
      for (const e of entries) {
        const t = e.target;
        if (!t.isConnected) { if (t._stSeen) ro.unobserve(t); continue; }
        const w = Math.round(e.contentRect.width);
        if (w <= 0) continue;
        t._stSeen = true;
        if (Math.abs(w - (t._stW || 0)) >= 1 && t._stRedraw) t._stRedraw(w);
      }
    });
  }
  ro.observe(el);
}

function guessWidth(inset = 64) {
  const vw = typeof window !== 'undefined' ? window.innerWidth || 390 : 390;
  return Math.max(200, Math.min(vw, 720) - inset);
}

// ---------------------------------------------------------------------------
// Auswahl / Tooltip (gemeinsam für Linie & Balken)
// ---------------------------------------------------------------------------

function setupInteraction(wrap, { count, indexAt, apply, onSelect, describe }) {
  let sel = -1;
  let docListener = null;
  const tip = onSelect ? null : h('div.st-tip', { hidden: true, role: 'status' });
  if (tip) wrap.appendChild(tip);

  function detachDoc() { if (docListener) { document.removeEventListener('pointerdown', docListener, true); docListener = null; } }
  function select(i) {
    if (i === sel) return;
    sel = i;
    apply(i);
    if (i < 0) {
      detachDoc();
      if (tip) tip.hidden = true;
      onSelect && onSelect(null, -1);
      return;
    }
    const info = describe(i);
    if (tip) {
      mount(tip, h('strong', info.value, info.unit ? h('span', ' ' + info.unit) : null), info.title ? h('small', info.title) : null);
      tip.hidden = false;
      const w = tip.offsetWidth;
      const cw = wrap.clientWidth;
      const left = Math.max(0, Math.min(cw - w, info.x - w / 2));
      tip.style.left = left + 'px';
    }
    onSelect && onSelect(info.datum, i);
    if (!docListener) {
      docListener = (e) => { if (!wrap.contains(e.target)) select(-1); };
      document.addEventListener('pointerdown', docListener, true);
    }
  }
  let fresh = false; // Auswahl wurde durch die aktuelle Berührung erst gesetzt
  wrap.addEventListener('pointerdown', (e) => {
    if (!count()) return;
    const i = indexAt(e);
    if (i < 0) return;
    // Erneutes Tippen auf denselben Wert (Touch) hebt die Auswahl auf
    if (e.pointerType !== 'mouse' && i === sel && !wrap._stDragged) { select(-1); return; }
    wrap._stDragged = false;
    fresh = sel < 0;
    select(i);
  });
  // Beginnt stattdessen ein Scrollen der Seite, die gerade gesetzte Auswahl wieder entfernen
  wrap.addEventListener('pointercancel', () => { if (fresh) select(-1); fresh = false; });
  wrap.addEventListener('pointerup', () => { fresh = false; });
  wrap.addEventListener('pointermove', (e) => {
    if (!count()) return;
    if (e.pointerType === 'mouse' || e.buttons || e.pressure > 0) {
      const i = indexAt(e);
      if (i >= 0 && i !== sel) { wrap._stDragged = e.pointerType !== 'mouse'; select(i); }
    }
  });
  wrap.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') select(-1); });
  wrap.addEventListener('keydown', (e) => {
    const n = count();
    if (!n) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); select(sel < 0 ? n - 1 : Math.min(n - 1, sel + 1)); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); select(sel < 0 ? n - 1 : Math.max(0, sel - 1)); }
    else if (e.key === 'Escape') select(-1);
  });
  wrap.addEventListener('blur', () => select(-1));
  return {
    get index() { return sel; },
    select,
    reapply() { if (sel >= 0) { apply(sel); const info = describe(sel); if (tip && !tip.hidden) { const w = tip.offsetWidth; tip.style.left = Math.max(0, Math.min(wrap.clientWidth - w, info.x - w / 2)) + 'px'; } } },
  };
}

/** lineChart(el, opts) / barChart(el, opts): Diagramm in ein vorhandenes Element einsetzen. */
function intoElement(el, chart) {
  mount(el, chart);
  return chart;
}

function emptyOverlay(text) {
  return h('div.st-chart-empty', h('span', text));
}

// ---------------------------------------------------------------------------
// Liniendiagramm
// ---------------------------------------------------------------------------

/**
 * Liniendiagramm mit Verlaufsfläche.
 * data: [{ x: ms, y: number, title?, valueText?, unit? }] (wird nach x sortiert)
 * Optionen: color (CSS-Farbe), height, yFormat(v) für Achse, valueFormat(v) für Tooltip, unit,
 *   zero (y ab 0), minSpan, integer (nur ganze Teilstriche), dots ('auto'|true|false), area (true),
 *   onSelect(d|null), empty (Text), label (aria), animate (Einblenden, Standard true)
 */
export function lineChart(target, maybeOpts) {
  if (target instanceof Element) return intoElement(target, lineChart(maybeOpts || {}));
  const opts = target || {};
  const {
    color = 'var(--accent)', height = 190, yFormat = (v) => fmtNum(v, 1), valueFormat, unit = '',
    zero = false, minSpan = 0, integer = false, dots = 'auto', area = true, onSelect, empty = 'Noch keine Daten', label = 'Liniendiagramm',
    xDomain,
  } = opts;
  const data = (opts.data || []).filter((d) => Number.isFinite(d.x) && Number.isFinite(d.y)).sort((a, b) => a.x - b.x);
  const gid = 'stg' + (++uidCounter);
  const wrap = h('div.st-chart.st-line-chart', {
    style: `--st-c:${color}`, tabindex: data.length ? '0' : null, role: 'img', 'aria-label': label,
  });
  let geo = null;
  let svg = null;
  let crossEl = null, selDot = null;
  const born = performance.now();

  function draw(width) {
    wrap._stW = width;
    const W = width, H = height;
    const tickInfo = data.length ? niceTicks(Math.min(...data.map((d) => d.y)), Math.max(...data.map((d) => d.y)), { count: 3, zero, minSpan, integer }) : niceTicks(0, 1, { zero: true });
    const yLabels = tickInfo.ticks.map((v) => yFormat(v));
    const axisW = Math.ceil(Math.max(...yLabels.map((l) => textW(l)))) + 8;
    const padL = 6, padT = 10, padB = 24;
    const plotR = W - axisW - 6;
    const plotB = H - padB;
    let minX, maxX;
    if (xDomain) [minX, maxX] = xDomain;
    else if (data.length) { minX = data[0].x; maxX = data[data.length - 1].x; }
    else { maxX = Date.now(); minX = maxX - 28 * DAY; }
    if (maxX - minX < DAY) { minX -= 3 * DAY; maxX += 3 * DAY; }
    const sx = (x) => padL + ((x - minX) / (maxX - minX)) * (plotR - padL);
    const sy = (y) => padT + (1 - (y - tickInfo.min) / ((tickInfo.max - tickInfo.min) || 1)) * (plotB - padT);
    const pts = data.map((d) => [sx(d.x), sy(d.y)]);
    geo = { pts, sx, sy, plotB, padT, plotR };

    const anim = opts.animate !== false && performance.now() - born < 400;
    svg = s('svg', { class: 'st-svg' + (anim ? ' st-anim' : ''), width: '100%', height: H, viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true' });
    const defs = s('defs', {},
      s('linearGradient', { id: gid, x1: 0, y1: 0, x2: 0, y2: 1 },
        s('stop', { offset: '0%', class: 'st-grad-top' }),
        s('stop', { offset: '100%', class: 'st-grad-bottom' })));
    svg.appendChild(defs);

    // Gitter + y-Beschriftung (rechts, wie in Apple Health)
    const grid = s('g', { class: 'st-grid' });
    tickInfo.ticks.forEach((v, i) => {
      const y = r1(sy(v));
      grid.appendChild(s('line', { x1: 0, x2: plotR + 4, y1: y, y2: y, class: i === 0 ? 'st-gridline st-base' : 'st-gridline' }));
      grid.appendChild(s('text', { x: W, y: y + 3.5, 'text-anchor': 'end', class: 'st-ylabel', text: yLabels[i] }));
    });
    svg.appendChild(grid);

    // x-Beschriftung
    const ticks = timeTicks(minX, maxX, Math.max(2, Math.floor((plotR - padL) / 56)))
      .map((t) => ({ x: sx(t.x), label: t.label }))
      .filter((t) => t.x >= -1 && t.x <= plotR + 1);
    const xg = s('g', { class: 'st-xaxis' });
    for (const t of placeLabels(ticks, 0, plotR + 4)) {
      xg.appendChild(s('line', { x1: r1(t.x), x2: r1(t.x), y1: plotB, y2: plotB + 4, class: 'st-xtick' }));
      xg.appendChild(s('text', { x: r1(t.tx), y: H - 6, 'text-anchor': t.anchor, class: 'st-xlabel', text: t.label }));
    }
    svg.appendChild(xg);

    if (pts.length) {
      const line = smoothPath(pts);
      if (area && pts.length > 1) {
        svg.appendChild(s('path', { d: `${line}L${r1(pts[pts.length - 1][0])},${plotB}L${r1(pts[0][0])},${plotB}Z`, class: 'st-area', fill: `url(#${gid})` }));
      }
      if (pts.length > 1) svg.appendChild(s('path', { d: line, class: 'st-line', pathLength: 1 }));
      const showDots = dots === true || (dots === 'auto' && pts.length <= 14);
      if (showDots) {
        const g = s('g', { class: 'st-dots' });
        pts.slice(0, -1).forEach(([x, y]) => g.appendChild(s('circle', { cx: r1(x), cy: r1(y), r: 3, class: 'st-dot' })));
        svg.appendChild(g);
      }
      const [lx, ly] = pts[pts.length - 1];
      svg.appendChild(s('circle', { cx: r1(lx), cy: r1(ly), r: 9, class: 'st-last-halo' }));
      svg.appendChild(s('circle', { cx: r1(lx), cy: r1(ly), r: 4.5, class: 'st-last' }));
    }

    crossEl = s('line', { x1: 0, x2: 0, y1: padT - 6, y2: plotB, class: 'st-cross', visibility: 'hidden' });
    selDot = s('circle', { cx: 0, cy: 0, r: 5.5, class: 'st-sel', visibility: 'hidden' });
    svg.appendChild(crossEl);
    svg.appendChild(selDot);

    const old = wrap.querySelector('svg');
    if (old) old.replaceWith(svg); else wrap.prepend(svg);
    if (inter) inter.reapply();
  }

  function apply(i) {
    if (!crossEl) return;
    if (i < 0 || !geo || !geo.pts[i]) {
      crossEl.setAttribute('visibility', 'hidden'); selDot.setAttribute('visibility', 'hidden');
      wrap.classList.remove('st-selecting');
      return;
    }
    const [x, y] = geo.pts[i];
    crossEl.setAttribute('x1', r1(x)); crossEl.setAttribute('x2', r1(x)); crossEl.setAttribute('visibility', 'visible');
    selDot.setAttribute('cx', r1(x)); selDot.setAttribute('cy', r1(y)); selDot.setAttribute('visibility', 'visible');
    wrap.classList.add('st-selecting');
  }

  const inter = data.length ? setupInteraction(wrap, {
    count: () => data.length,
    indexAt: (e) => {
      if (!geo || !geo.pts.length) return -1;
      const rect = wrap.getBoundingClientRect();
      const x = (e.clientX - rect.left) * ((wrap._stW || rect.width) / (rect.width || 1));
      let best = 0, bd = Infinity;
      geo.pts.forEach(([px], i) => { const d = Math.abs(px - x); if (d < bd) { bd = d; best = i; } });
      return best;
    },
    apply,
    onSelect,
    describe: (i) => {
      const d = data[i];
      return {
        datum: d, x: geo.pts[i][0],
        value: d.valueText ?? (valueFormat ? valueFormat(d.y) : fmtNum(d.y, 1)),
        unit: d.unit ?? unit,
        title: d.title ?? fmtDayMonth.format(new Date(d.x)),
      };
    },
  }) : null;

  draw(guessWidth(opts.inset));
  if (!data.length) wrap.appendChild(emptyOverlay(empty));
  wrap._stRedraw = draw;
  observe(wrap);
  wrap.clearSelection = () => inter && inter.select(-1);
  return wrap;
}

// ---------------------------------------------------------------------------
// Balkendiagramm
// ---------------------------------------------------------------------------

/**
 * Säulendiagramm.
 * data: [{ label (x-Achse), value, title?, valueText?, unit?, muted? }]
 * Optionen: color, height, yFormat(v), valueFormat(v), unit, onSelect, empty, label, avg (Referenzlinie), animate
 */
export function barChart(target, maybeOpts) {
  if (target instanceof Element) return intoElement(target, barChart(maybeOpts || {}));
  const opts = target || {};
  const {
    color = 'var(--accent)', height = 180, yFormat = (v) => fmtNum(v, 0), valueFormat, unit = '',
    onSelect, empty = 'Noch keine Daten', label = 'Balkendiagramm', avg = null,
  } = opts;
  const data = (opts.data || []).map((d) => ({ ...d, value: Number(d.value) || 0 }));
  const hasValues = data.some((d) => d.value > 0);
  const wrap = h('div.st-chart.st-bar-chart', {
    style: `--st-c:${color}`, tabindex: hasValues ? '0' : null, role: 'img', 'aria-label': label,
  });
  let geo = null;
  let bars = [];
  const born = performance.now();

  function draw(width) {
    wrap._stW = width;
    const W = width, H = height;
    const max = Math.max(0, ...data.map((d) => d.value), avg || 0);
    const tickInfo = niceTicks(0, max || 1, { count: 3, zero: true });
    const yLabels = tickInfo.ticks.map((v) => yFormat(v));
    const axisW = Math.ceil(Math.max(...yLabels.map((l) => textW(l)))) + 8;
    const padT = 8, padB = 24;
    const plotR = W - axisW - 6;
    const plotB = H - padB;
    const n = Math.max(1, data.length);
    const slot = plotR / n;
    const barW = Math.max(2, Math.min(26, slot - Math.max(2, slot * 0.3)));
    const sy = (v) => padT + (1 - v / (tickInfo.max || 1)) * (plotB - padT);
    geo = { slot, plotR, n };

    const anim = opts.animate !== false && performance.now() - born < 400;
    const svg = s('svg', { class: 'st-svg' + (anim ? ' st-anim' : ''), width: '100%', height: H, viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true' });
    const grid = s('g', { class: 'st-grid' });
    tickInfo.ticks.forEach((v, i) => {
      const y = r1(sy(v));
      grid.appendChild(s('line', { x1: 0, x2: plotR + 4, y1: y, y2: y, class: i === 0 ? 'st-gridline st-base' : 'st-gridline' }));
      grid.appendChild(s('text', { x: W, y: y + 3.5, 'text-anchor': 'end', class: 'st-ylabel', text: yLabels[i] }));
    });
    svg.appendChild(grid);

    // x-Beschriftung: von rechts, gleichmäßig ausgedünnt, damit nichts überlappt
    const items = data.map((d, i) => {
      const cx = slot * i + slot / 2;
      return { x: cx, x0: cx - barW / 2, x1: cx + barW / 2, label: d.label || '' };
    }).filter((it) => it.label);
    const xg = s('g', { class: 'st-xaxis' });
    for (const t of placeLabels(items, 0, plotR + 6)) {
      if (!t.label) continue;
      xg.appendChild(s('text', { x: r1(t.tx), y: H - 6, 'text-anchor': t.anchor, class: 'st-xlabel', text: t.label }));
    }
    svg.appendChild(xg);

    const g = s('g', { class: 'st-bars' });
    bars = data.map((d, i) => {
      const cx = slot * i + slot / 2;
      const x = cx - barW / 2;
      if (d.value <= 0) return null;
      const y = sy(d.value);
      const hgt = Math.max(2, plotB - y);
      const rr = Math.min(4, barW / 2, hgt);
      const top = plotB - hgt;
      const p = `M${r1(x)},${plotB}V${r1(top + rr)}Q${r1(x)},${r1(top)} ${r1(x + rr)},${r1(top)}H${r1(x + barW - rr)}Q${r1(x + barW)},${r1(top)} ${r1(x + barW)},${r1(top + rr)}V${plotB}Z`;
      const el = s('path', { d: p, class: 'st-bar' + (d.muted ? ' st-bar-muted' : ''), style: anim ? `animation-delay:${Math.min(i * 18, 300)}ms` : null });
      g.appendChild(el);
      return el;
    });
    svg.appendChild(g);

    if (avg != null && avg > 0) {
      const y = r1(sy(avg));
      svg.appendChild(s('line', { x1: 0, x2: plotR + 4, y1: y, y2: y, class: 'st-avg' }));
    }

    const old = wrap.querySelector('svg');
    if (old) old.replaceWith(svg); else wrap.prepend(svg);
    if (inter) inter.reapply();
  }

  function apply(i) {
    wrap.classList.toggle('st-selecting', i >= 0);
    bars.forEach((b, j) => b && b.classList.toggle('st-active', j === i));
  }

  const inter = hasValues ? setupInteraction(wrap, {
    count: () => data.length,
    indexAt: (e) => {
      if (!geo) return -1;
      const rect = wrap.getBoundingClientRect();
      const x = (e.clientX - rect.left) * ((wrap._stW || rect.width) / (rect.width || 1));
      if (x > geo.plotR + 8) return -1;
      return Math.max(0, Math.min(data.length - 1, Math.floor(x / geo.slot)));
    },
    apply,
    onSelect,
    describe: (i) => {
      const d = data[i];
      return {
        datum: d, x: geo.slot * i + geo.slot / 2,
        value: d.valueText ?? (valueFormat ? valueFormat(d.value) : fmtNum(d.value, 0)),
        unit: d.unit ?? unit,
        title: d.title ?? d.label,
      };
    },
  }) : null;

  draw(guessWidth(opts.inset));
  if (!hasValues) wrap.appendChild(emptyOverlay(empty));
  wrap._stRedraw = draw;
  observe(wrap);
  wrap.clearSelection = () => inter && inter.select(-1);
  return wrap;
}

// ---------------------------------------------------------------------------
// Kalender-Heatmap (GitHub-artig, Montag zuerst)
// ---------------------------------------------------------------------------

/**
 * heatmap({ weeks: 16, end: 'YYYY-MM-DD', days: Map(dateKey → { level: 1..4, label }), onSelect(dateKey|null) })
 * Spalten = Wochen (Mo–So), neueste rechts. Tage nach `end` bleiben leer.
 */
export function heatmap({ weeks = 16, end = todayKey(), days = new Map(), onSelect, label = 'Trainingskalender' } = {}) {
  const lastMonday = weekStartKey(end);
  const firstMonday = addDays(lastMonday, -7 * (weeks - 1));
  const grid = h('div.st-heat-grid', { style: `--st-weeks:${weeks}`, role: 'grid', 'aria-label': label });
  let selected = null;
  const cells = new Map();

  // Monatszeile: Beschriftung in der Woche, in der der 1. des Monats liegt
  grid.appendChild(h('span.st-heat-corner'));
  const monthCells = [];
  for (let w = 0; w < weeks; w++) {
    const mondayKey = addDays(firstMonday, w * 7);
    let text = '';
    for (let d = 0; d < 7; d++) {
      const dt = parseDateKey(addDays(mondayKey, d));
      if (dt.getDate() === 1) { text = fmtMonth.format(dt); break; }
    }
    if (w === 0 && !text) text = fmtMonth.format(parseDateKey(mondayKey));
    monthCells.push(text);
  }
  // Ganz links nur beschriften, wenn der nächste Monat nicht direkt folgt
  if (monthCells[0] && monthCells.slice(1, 3).some(Boolean)) monthCells[0] = '';
  monthCells.forEach((t) => grid.appendChild(h('span.st-heat-month', t)));

  const dayNames = ['Mo', '', 'Mi', '', 'Fr', '', 'So'];
  for (let d = 0; d < 7; d++) {
    grid.appendChild(h('span.st-heat-dayname', dayNames[d]));
    for (let w = 0; w < weeks; w++) {
      const k = addDays(firstMonday, w * 7 + d);
      if (k > end) { grid.appendChild(h('span.st-heat-cell.st-future', { 'aria-hidden': 'true' })); continue; }
      const info = days.get(k);
      const lvl = info ? Math.max(1, Math.min(4, info.level || 1)) : 0;
      const cls = `.st-heat-cell.st-l${lvl}` + (k === end ? '.st-today' : '');
      const cell = h('button' + cls, {
        type: 'button', role: 'gridcell',
        'aria-label': info ? `${info.label || k}` : `${fmtDayMonth.format(parseDateKey(k))}: kein Training`,
        onclick: () => {
          if (selected === k) { setSel(null); return; }
          setSel(k);
        },
      });
      cells.set(k, cell);
      grid.appendChild(cell);
    }
  }

  function setSel(k) {
    if (selected && cells.get(selected)) cells.get(selected).classList.remove('st-sel');
    selected = k;
    if (k && cells.get(k)) cells.get(k).classList.add('st-sel');
    onSelect && onSelect(k);
  }

  const legend = h('div.st-heat-legend',
    h('span', 'Weniger'),
    [0, 1, 2, 3, 4].map((l) => h(`span.st-heat-cell.st-l${l}.st-heat-key`)),
    h('span', 'Mehr'));
  const wrap = h('div.st-heat', grid, legend);
  wrap.select = setSel;
  return wrap;
}

// ---------------------------------------------------------------------------
// Horizontale Balken (z. B. Sätze pro Muskelgruppe)
// ---------------------------------------------------------------------------

/** hBars({ rows: [{ label, sub, value, valueLabel, color, onclick }] }) */
export function hBars({ rows = [], max } = {}) {
  const top = max || Math.max(1, ...rows.map((r) => r.value || 0));
  return h('div.st-hbars', rows.map((r, i) =>
    h('div.st-hbar', { style: `--st-c:${r.color || 'var(--accent)'};--st-i:${i}` },
      h('div.st-hbar-head',
        h('span.st-hbar-swatch'),
        h('span.st-hbar-label', r.label),
        r.sub ? h('span.st-hbar-sub', r.sub) : null,
        h('span.st-hbar-value', r.valueLabel ?? fmtNum(r.value, 0))),
      h('div.st-hbar-track',
        h('span.st-hbar-fill', { style: `width:${Math.max(2, Math.min(100, ((r.value || 0) / top) * 100))}%` })))));
}

// ---------------------------------------------------------------------------
// Mini-Sparkline (ohne Achsen, z. B. für Listen)
// ---------------------------------------------------------------------------

export function sparkline(values, { width = 64, height = 24, color = 'var(--accent)' } = {}) {
  const v = values.filter((x) => Number.isFinite(x));
  const svg = s('svg', { class: 'st-spark', width, height, viewBox: `0 0 ${width} ${height}`, style: `--st-c:${color}`, 'aria-hidden': 'true' });
  if (v.length < 2) return svg;
  const min = Math.min(...v), max = Math.max(...v);
  const pts = v.map((y, i) => [2 + (i / (v.length - 1)) * (width - 4), 3 + (1 - (y - min) / ((max - min) || 1)) * (height - 6)]);
  svg.appendChild(s('path', { d: smoothPath(pts), class: 'st-spark-line' }));
  const [lx, ly] = pts[pts.length - 1];
  svg.appendChild(s('circle', { cx: r1(lx), cy: r1(ly), r: 2.5, class: 'st-spark-dot' }));
  return svg;
}
