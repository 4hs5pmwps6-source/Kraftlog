// UI-Bausteine: DOM-Helfer, Icons, Kopfzeile, Bottom-Sheets, Dialoge, Toasts, Eingaben.
// Alle Views bauen ihre Oberfläche mit diesen Bausteinen, damit die App einheitlich aussieht.

import { fmtNum, parseNum } from './util.js';

// ---------------------------------------------------------------------------
// DOM-Helfer
// ---------------------------------------------------------------------------

/**
 * Element erzeugen.
 *   h('button.btn.btn-primary', { onclick: fn, disabled: true }, 'Text', childEl)
 * Selektor: 'tag#id.klasse1.klasse2'. Attribute: on<event> → Listener (nur Funktionen!), class/className,
 * style (String oder Objekt), dataset (Objekt), alle anderen → setAttribute bzw. Property (value, checked, disabled ...).
 * Kinder: Strings, Zahlen, Elemente, Arrays, null/false (ignoriert). Texte landen immer als Textknoten im DOM.
 *
 * Sicherheit: Ein einfaches Objekt an 2. Stelle gilt als Attribut-Objekt. Gelangt dort versehentlich ein
 * gespeicherter Wert hin, der kein String ist (z. B. aus einer manipulierten Sicherung), darf daraus nie Code werden:
 * Es gibt KEIN innerHTML-Attribut, on*-Werte werden nur als Funktion akzeptiert (nie als Inline-Handler-String),
 * ungültige Attributnamen werden übersprungen und URLs mit javascript:/data:/vbscript: verworfen.
 */
const SVG_TAGS = new Set(['svg', 'path', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'rect', 'g', 'text', 'tspan',
  'defs', 'linearGradient', 'radialGradient', 'stop', 'clipPath', 'mask', 'use', 'pattern']);

export function h(sel, attrs, ...children) {
  if (attrs == null || typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs)) {
    if (attrs != null && attrs !== false) children.unshift(attrs);
    attrs = {};
  }
  // 'tag#id.klasse' – #id und .klassen in beliebiger Reihenfolge
  const m = sel.match(/^([a-z][a-z0-9-]*)?((?:[#.][\w-]+)*)$/i);
  if (!m) console.warn('[h] Ungültiger Selektor:', sel);
  const tag = (m && m[1]) || 'div';
  const isSvg = SVG_TAGS.has(tag);
  const el = isSvg ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  if (m && m[2]) {
    for (const [, kind, name] of m[2].matchAll(/([#.])([\w-]+)/g)) {
      if (kind === '#') el.id = name; else el.classList.add(name);
    }
  }

  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (/^on/i.test(k)) { if (typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v); continue; }
    if (k === 'class' || k === 'className') { for (const c of String(v).split(/\s+/).filter(Boolean)) el.classList.add(c); }
    else if (k === 'style') { if (typeof v === 'string') el.setAttribute('style', v); else if (typeof v === 'object') Object.assign(el.style, v); }
    else if (k === 'dataset') { if (typeof v === 'object') for (const [dk, dv] of Object.entries(v)) if (SAFE_DATA_KEY.test(dk)) el.dataset[dk] = String(dv); }
    else if (!isSvg && (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected' || k === 'readOnly' || k === 'hidden')) el[k] = v;
    else if (!SAFE_ATTR.test(k) || BLOCKED_ATTRS.has(k.toLowerCase())) continue;
    else if (URL_ATTRS.has(k.toLowerCase())) { const u = safeUrl(v, k); if (u != null) el.setAttribute(k, u); }
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  // Externe Links in neuem Fenster nie mit Zugriff auf window.opener und ohne Referrer öffnen.
  if (tag === 'a' && el.getAttribute('target') === '_blank') el.setAttribute('rel', 'noopener noreferrer');
  append(el, children);
  return el;
}

const SAFE_ATTR = /^[a-zA-Z_:][a-zA-Z0-9_:.-]*$/;
const SAFE_DATA_KEY = /^[a-zA-Z][a-zA-Z0-9]*$/;
// innerHTML/outerHTML/srcdoc nie als Attribut-Weg in den DOM; „html“ gibt es bewusst nicht mehr.
const BLOCKED_ATTRS = new Set(['html', 'innerhtml', 'outerhtml', 'srcdoc']);
const URL_ATTRS = new Set(['href', 'src', 'xlink:href', 'action', 'formaction', 'poster', 'srcset', 'data']);

/** Nur harmlose URL-Schemata (relativ, #, http(s), mailto, tel, blob; data: nur als Bild-src). */
export function safeUrl(v, attr = 'href') {
  const s = String(v).trim();
  const scheme = s.replace(/[\u0000-\u0020\u007f-\u009f]/g, '').match(/^([a-z][a-z0-9+.-]*):/i);
  if (!scheme) return s;
  const sc = scheme[1].toLowerCase();
  if (sc === 'http' || sc === 'https' || sc === 'mailto' || sc === 'tel' || sc === 'blob') return s;
  if (sc === 'data' && attr === 'src' && /^data:image\/(png|jpe?g|gif|webp);/i.test(s)) return s;
  return null;
}

function append(el, children) {
  for (const c of children) {
    if (c == null || c === false || c === true) continue;
    if (Array.isArray(c)) append(el, c);
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
}

/** Inhalt eines Elements ersetzen. */
export function mount(el, ...children) {
  el.replaceChildren();
  append(el, children);
  return el;
}

// ---------------------------------------------------------------------------
// Icons (inline SVG, 24×24, stroke = currentColor)
// ---------------------------------------------------------------------------

const ICONS = {
  dumbbell: '<path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
  apple: '<path d="M12 7c-1.5-1.6-5-1.8-6.6.6C3.6 10.2 4.6 15.4 7.2 18.6c1.2 1.5 2.4 2 3.4 1.6.9-.3 1.9-.3 2.8 0 1 .4 2.2-.1 3.4-1.6 2.6-3.2 3.6-8.4 1.8-11-1.6-2.4-5.1-2.2-6.6-.6Z"/><path d="M12 7c0-2 1-3.5 3-4"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  chevronLeft: '<path d="M15 5l-7 7 7 7"/>',
  chevronRight: '<path d="M9 5l7 7-7 7"/>',
  chevronDown: '<path d="M5 9l7 7 7-7"/>',
  chevronUp: '<path d="M5 15l7-7 7 7"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9.5 2h5M12 2v3"/>',
  play: '<path d="M7 4.5v15l12.5-7.5Z" fill="currentColor"/>',
  pause: '<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M5.5 7l1 12.5A2 2 0 0 0 8.5 21h7a2 2 0 0 0 2-1.5L18.5 7M9 7V4h6v3"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="M14 6l4 4"/>',
  more: '<circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  sparkles: '<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8Z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8Z"/>',
  trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4Z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
  flame: '<path d="M12 22c4 0 7-2.8 7-7 0-4.5-4-7-4.5-11-2.5 2-4 4.2-4.5 6.5C9 9 8.5 8 8.5 6.5 6.5 8.5 5 11.5 5 15c0 4.2 3 7 7 7Z"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  scale: '<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M8.5 9.5a5 5 0 0 1 7 0L12 13Z"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>',
  download: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
  upload: '<path d="M12 20V9M7 13.5l5-5 5 5M5 4h14"/>',
  copy: '<rect x="8.5" y="8.5" width="12" height="12" rx="2.5"/><path d="M15.5 8.5V6a2.5 2.5 0 0 0-2.5-2.5H6A2.5 2.5 0 0 0 3.5 6v7A2.5 2.5 0 0 0 6 15.5h2.5"/>',
  paste: '<rect x="5" y="4.5" width="14" height="17" rx="2.5"/><path d="M9 4.5V3h6v1.5M9 11h6M9 15h4"/>',
  chat: '<path d="M4 5.5h16v11H9l-5 4v-15Z"/>',
  send: '<path d="M4 12l16-8-6 16-2.5-6.5Z"/><path d="M11.5 13.5L20 4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.5h.01"/>',
  bolt: '<path d="M13 2.5L4.5 13.5H12l-1 8 8.5-11H12Z"/>',
  history: '<path d="M3.5 12a8.5 8.5 0 1 0 2.5-6L3.5 8.5"/><path d="M3.5 4v4.5H8M12 8v4.5l3 1.8"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  grip: '<circle cx="9" cy="6" r="1.4" fill="currentColor"/><circle cx="15" cy="6" r="1.4" fill="currentColor"/><circle cx="9" cy="12" r="1.4" fill="currentColor"/><circle cx="15" cy="12" r="1.4" fill="currentColor"/><circle cx="9" cy="18" r="1.4" fill="currentColor"/><circle cx="15" cy="18" r="1.4" fill="currentColor"/>',
  repeat: '<path d="M4 11V9a3 3 0 0 1 3-3h12M16 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H5M8 21l-3-3 3-3"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z"/>',
  key: '<circle cx="8" cy="15" r="4.5"/><path d="M11.5 12L20 3.5M16.5 7l3 3M14 9.5l2 2"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.4a4.3 4.3 0 0 1 7.5 2.4C19.5 15.4 12 20 12 20Z"/>',
  home: '<path d="M3.5 11.5L12 4.5l8.5 7"/><path d="M5.5 10v10h13V10"/><path d="M10 20v-5.5h4V20"/>',
  external: '<path d="M14 4h6v6M20 4l-8.5 8.5M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>',
  share: '<path d="M12 14.5V3.5M8 7.5l4-4 4 4"/><path d="M8.5 10.5H7a2 2 0 0 0-2 2V19a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6.5a2 2 0 0 0-2-2h-1.5"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
  shield: '<path d="M12 3l7.5 3v5.5c0 4.5-3.2 8.2-7.5 9.5-4.3-1.3-7.5-5-7.5-9.5V6Z"/><path d="M8.7 12.2l2.3 2.3 4.3-4.6"/>',
  star: '<path d="M12 4.5l2.2 4.6 5 .6-3.7 3.4 1 5-4.5-2.5-4.5 2.5 1-5L4.8 9.7l5-.6Z"/>',
  alert: '<path d="M10.3 4.4L2.9 17.5A2 2 0 0 0 4.6 20.5h14.8a2 2 0 0 0 1.7-3L13.7 4.4a2 2 0 0 0-3.4 0Z"/><path d="M12 9.5v4.5M12 17.2h.01"/>',
};

/** SVG-Icon als Element. */
export function icon(name, { size = 22, cls = '', stroke = 2 } = {}) {
  const span = document.createElement('span');
  span.className = 'icon' + (cls ? ' ' + cls : '');
  span.setAttribute('aria-hidden', 'true');
  // Nur feste Pfade aus ICONS (eigene Eigenschaft) und Zahlen gelangen in das SVG-Markup – nie Daten.
  const path = Object.prototype.hasOwnProperty.call(ICONS, name) ? ICONS[name] : '';
  span.innerHTML = `<svg width="${Number(size) || 22}" height="${Number(size) || 22}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${Number(stroke) || 2}" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
  return span;
}

// ---------------------------------------------------------------------------
// Seitengerüst
// ---------------------------------------------------------------------------

/**
 * Standard-Seitenkopf (iOS-Stil, großer Titel).
 *   header({ title: 'Training', subtitle, back: '#/training' | fn, actions: [el, ...], large: true })
 */
export function header({ title, subtitle, back, backLabel = 'Zurück', actions = [], large = true } = {}) {
  const left = back
    ? h('button.nav-back', {
        type: 'button',
        'aria-label': backLabel,
        onclick: () => (typeof back === 'function' ? back() : navigate(back)),
      }, icon('chevronLeft', { size: 24 }), h('span', backLabel))
    : h('span');
  return h('header.page-header' + (large ? '.large' : ''),
    h('div.page-header-bar', left, h('div.page-header-actions', actions)),
    title ? h('h1.page-title', title) : null,
    subtitle ? h('p.page-subtitle', subtitle) : null,
  );
}

/** Kleiner runder Icon-Button für Kopfzeilen. */
export function iconButton(name, { label, onclick, cls = '' } = {}) {
  return h('button.icon-btn' + (cls ? '.' + cls.split(' ').join('.') : ''), { type: 'button', 'aria-label': label, title: label, onclick }, icon(name));
}

/** Abschnitt mit Überschrift. */
export function section(title, ...children) {
  return h('section.section', title ? h('h2.section-title', title) : null, ...children);
}

/** Leerer Zustand mit Icon, Text und optionalem Button. */
export function emptyState({ icon: ic = 'info', title, text, action } = {}) {
  return h('div.empty-state',
    h('div.empty-icon', icon(ic, { size: 34, stroke: 1.8 })),
    title ? h('h3', title) : null,
    text ? h('p', text) : null,
    action || null,
  );
}

/** Navigation per Hash. */
export function navigate(hash, { replace = false } = {}) {
  if (!hash.startsWith('#')) hash = '#' + hash;
  if (replace) history.replaceState(null, '', hash), window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = hash;
}

// ---------------------------------------------------------------------------
// Bottom-Sheet & Dialoge
// ---------------------------------------------------------------------------

const overlayRoot = () => document.getElementById('overlay-root');
let openSheets = 0;

/**
 * Bottom-Sheet öffnen.
 *   const s = sheet({ title: 'Übung hinzufügen', content: el, actions: [btn], onClose, full: true });
 *   s.close(); s.body (Inhaltscontainer), s.setContent(el)
 * full: fast volle Höhe (für Listen/Suche).
 */
export function sheet({ title, content, actions, onClose, full = false, closeLabel = 'Schließen' } = {}) {
  const backdrop = h('div.sheet-backdrop');
  const body = h('div.sheet-body');
  const panel = h('div.sheet' + (full ? '.sheet-full' : ''), { role: 'dialog', 'aria-modal': 'true', 'aria-label': title || 'Dialog' },
    h('div.sheet-grabber'),
    h('div.sheet-header',
      h('h2.sheet-title', title || ''),
      h('button.sheet-close', { type: 'button', 'aria-label': closeLabel, onclick: () => close() }, icon('x', { size: 18, stroke: 2.4 })),
    ),
    body,
    actions && actions.length ? h('div.sheet-actions', actions) : null,
  );
  const wrap = h('div.sheet-wrap', backdrop, panel);
  if (content) append(body, [content]);

  let closed = false;
  function close(result) {
    if (closed) return;
    closed = true;
    wrap.classList.remove('open');
    openSheets = Math.max(0, openSheets - 1);
    if (!openSheets) document.body.classList.remove('sheet-open');
    setTimeout(() => wrap.remove(), 260);
    onClose && onClose(result);
  }
  backdrop.addEventListener('click', () => close());

  // Nach unten wischen zum Schließen (am Griff/Kopf).
  let startY = null, dy = 0;
  const head = panel.querySelector('.sheet-header');
  const grab = panel.querySelector('.sheet-grabber');
  for (const t of [head, grab]) {
    t.addEventListener('touchstart', (e) => { startY = e.touches[0].clientY; dy = 0; panel.style.transition = 'none'; }, { passive: true });
    t.addEventListener('touchmove', (e) => { if (startY == null) return; dy = Math.max(0, e.touches[0].clientY - startY); panel.style.transform = `translateY(${dy}px)`; }, { passive: true });
    t.addEventListener('touchend', () => { panel.style.transition = ''; panel.style.transform = ''; if (dy > 90) close(); startY = null; });
  }

  overlayRoot().appendChild(wrap);
  openSheets++;
  document.body.classList.add('sheet-open');
  requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.add('open')));
  return { close, body, panel, setContent: (el) => mount(body, el) };
}

/** Bestätigungsdialog. Liefert Promise<boolean>. */
export function confirmDialog({ title, text, confirmLabel = 'OK', cancelLabel = 'Abbrechen', danger = false } = {}) {
  return new Promise((resolve) => {
    let result = false;
    const s = sheet({
      title,
      content: text ? h('p.dialog-text', text) : null,
      actions: [
        h('button.btn.btn-secondary', { type: 'button', onclick: () => { result = false; s.close(); } }, cancelLabel),
        h('button.btn' + (danger ? '.btn-danger' : '.btn-primary'), { type: 'button', onclick: () => { result = true; s.close(); } }, confirmLabel),
      ],
      onClose: () => resolve(result),
    });
  });
}

/**
 * Auswahlmenü (Action-Sheet). options: [{ label, value, danger, icon, selected }]. Liefert Promise<value|null>.
 * selected: true → Option ist die aktuelle Auswahl (Häkchen rechts).
 */
export function actionSheet({ title, options }) {
  return new Promise((resolve) => {
    let result = null;
    const s = sheet({
      title,
      content: h('div.action-list', options.filter(Boolean).map((o) =>
        h('button.action-item' + (o.danger ? '.danger' : '') + (o.selected ? '.selected' : ''), {
          type: 'button', 'aria-current': o.selected ? 'true' : null, onclick: () => { result = o.value; s.close(); },
        },
          o.icon ? icon(o.icon) : null, h('span', o.label),
          o.selected ? h('span.action-check', icon('check', { size: 18, stroke: 2.8 })) : null))),
      onClose: () => resolve(result),
    });
  });
}

/** Einfache Texteingabe. Liefert Promise<string|null>. */
export function promptDialog({ title, label, value = '', placeholder = '', confirmLabel = 'Speichern', inputmode = 'text' } = {}) {
  return new Promise((resolve) => {
    let result = null;
    const input = h('input.input', { type: 'text', value, placeholder, inputmode, enterkeyhint: 'done' });
    const submit = () => { result = input.value.trim(); s.close(); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    const s = sheet({
      title,
      content: h('label.field', label ? h('span.field-label', label) : null, input),
      actions: [
        h('button.btn.btn-secondary', { type: 'button', onclick: () => s.close() }, 'Abbrechen'),
        h('button.btn.btn-primary', { type: 'button', onclick: submit }, confirmLabel),
      ],
      onClose: () => resolve(result),
    });
    setTimeout(() => input.focus(), 300);
  });
}

// ---------------------------------------------------------------------------
// Toast
// ---------------------------------------------------------------------------

/** Kurzmeldung. type: 'info' | 'success' | 'error'. action: { label, onclick }. global: bleibt bei Seitenwechsel stehen. */
export function toast(message, { type = 'info', duration = 2600, action, global = false } = {}) {
  const root = document.getElementById('toast-root');
  const el = h('div.toast.toast-' + type, { role: 'status' },
    h('span', message),
    action ? h('button.toast-action', { type: 'button', onclick: () => { action.onclick(); dismiss(); } }, action.label) : null,
  );
  // Höchstens zwei Hinweise gleichzeitig – sonst stapeln sie sich bei schnellen Aktionen über die ganze Kopfzeile.
  const live = [...root.children].filter((c) => c._dismiss && !c.classList.contains('leaving'));
  while (live.length >= TOAST_MAX) live.shift()._dismiss();
  root.appendChild(el);
  requestAnimationFrame(() => { if (!el.classList.contains('leaving')) el.classList.add('show'); });
  const t = setTimeout(dismiss, action ? Math.max(duration, 5000) : duration);
  function dismiss() {
    if (el.classList.contains('leaving')) return;
    clearTimeout(t);
    el.classList.add('leaving');
    el.classList.remove('show');
    setTimeout(() => el.remove(), 300);
  }
  el._dismiss = dismiss;
  el._born = Date.now();
  el._sticky = global;
  el._action = !!action;
  return dismiss;
}
const TOAST_MAX = 2;

// Seitenwechsel: Hinweise gehören zur vorherigen Seite – schließen, sonst liegen sie über der Kopfzeile der neuen
// Seite (ein Aktionsknopf wie „Rückgängig“/„Ansehen“ läge sogar tippbar über deren Knöpfen). Frische Hinweise ohne
// Aktion (toast() direkt vor navigate()) bleiben stehen, ebenso toast(…, { global: true }).
window.addEventListener('hashchange', () => {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const now = Date.now();
  for (const el of [...root.children]) {
    if (el._dismiss && !el._sticky && (el._action || now - el._born > 1000)) el._dismiss();
  }
});

// ---------------------------------------------------------------------------
// Eingabe-Bausteine
// ---------------------------------------------------------------------------

/**
 * Zahlenfeld mit −/+ Knöpfen.
 *   stepper({ value: 60, step: 2.5, min: 0, max: 999, digits: 2, unit: 'kg', onchange: (v) => ... , label })
 * Gibt das Element zurück; el.getValue() / el.setValue(v).
 */
export function stepper({ value, step = 1, min = 0, max = 9999, digits = 1, unit, onchange, label, compact = false } = {}) {
  const input = h('input.stepper-input', {
    type: 'text', inputmode: digits > 0 ? 'decimal' : 'numeric', enterkeyhint: 'done',
    value: value == null || Number.isNaN(value) ? '' : fmtNum(value, digits).replace(/\./g, ''),
    'aria-label': label || unit || 'Wert', autocomplete: 'off',
  });
  const current = () => { const v = parseNum(input.value); return Number.isNaN(v) ? null : v; };
  const set = (v, fire = true) => {
    if (v == null) { input.value = ''; if (fire && onchange) onchange(null); return; }
    const clamped = Math.min(max, Math.max(min, Math.round(v * 1000) / 1000));
    input.value = fmtNum(clamped, digits).replace(/\./g, '');
    if (fire && onchange) onchange(clamped);
  };
  input.addEventListener('focus', () => setTimeout(() => input.select(), 0));
  input.addEventListener('change', () => set(current()));
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
  const dec = h('button.stepper-btn', { type: 'button', 'aria-label': 'Weniger', onclick: () => set((current() ?? 0) - step) }, icon('minus', { size: 18, stroke: 2.4 }));
  const inc = h('button.stepper-btn', { type: 'button', 'aria-label': 'Mehr', onclick: () => set((current() ?? 0) + step) }, icon('plus', { size: 18, stroke: 2.4 }));
  const el = h('div.stepper' + (compact ? '.compact' : ''), dec, h('div.stepper-field', input, unit ? h('span.stepper-unit', unit) : null), inc);
  el.getValue = current;
  el.setValue = (v) => set(v, false);
  el.input = input;
  return el;
}

/**
 * Segment-Umschalter (iOS).
 *   segmented({ options: [{value, label}], value, onchange })
 */
export function segmented({ options, value, onchange, cls = '' } = {}) {
  const el = h('div.segmented' + (cls ? '.' + cls : ''), { role: 'tablist' });
  const render = () => mount(el, options.map((o) =>
    h('button.segment' + (o.value === value ? '.active' : ''), {
      type: 'button', role: 'tab', 'aria-selected': o.value === value ? 'true' : 'false',
      onclick: () => { if (o.value === value) return; value = o.value; render(); onchange && onchange(value); },
    }, o.label)));
  render();
  el.setValue = (v) => { value = v; render(); };
  return el;
}

/** Beschriftetes Feld. */
export function field(label, control, hint) {
  return h('label.field', h('span.field-label', label), control, hint ? h('span.field-hint', hint) : null);
}

/** Auswahlliste (natives select, iOS zeigt Picker). options: [{value,label}] */
export function select({ options, value, onchange, label } = {}) {
  const el = h('select.input', { 'aria-label': label || '' },
    options.map((o) => h('option', { value: o.value, selected: o.value === value }, o.label)));
  el.addEventListener('change', () => onchange && onchange(el.value));
  return el;
}

/** Schalter (iOS-Toggle). */
export function toggle({ checked, onchange, label } = {}) {
  const input = h('input', { type: 'checkbox', checked: !!checked, 'aria-label': label || '' });
  input.addEventListener('change', () => onchange && onchange(input.checked));
  return h('span.switch', input, h('span.switch-track', h('span.switch-thumb')));
}

/** Listenzeile (iOS-Zelle). */
export function listRow({ title, subtitle, value, iconName, iconColor, onclick, chevron = !!onclick, right, cls = '' } = {}) {
  const tag = onclick ? 'button' : 'div';
  return h(`${tag}.list-row${cls ? '.' + cls : ''}`, onclick ? { type: 'button', onclick } : {},
    iconName ? h('span.list-row-icon', { style: iconColor ? `--icon-bg:${iconColor}` : null }, icon(iconName, { size: 18, stroke: 2.2 })) : null,
    h('span.list-row-main',
      h('span.list-row-title', title),
      subtitle ? h('span.list-row-subtitle', subtitle) : null),
    value != null ? h('span.list-row-value', value) : null,
    right || null,
    chevron ? icon('chevronRight', { size: 18, cls: 'list-row-chevron' }) : null,
  );
}

/** Gruppierte Liste (iOS inset grouped). */
export function listGroup(...rows) { return h('div.list-group', ...rows); }

/** Fortschrittsring (SVG). value 0..1 (darf >1 sein). */
export function ring({ value = 0, size = 64, stroke = 7, color = 'var(--accent)', track = 'var(--fill)', label, sublabel } = {}) {
  size = Number(size) || 64;
  stroke = Number(stroke) || 7;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, Number(value) || 0));
  const half = size / 2;
  const wrap = h('div.ring', { style: { width: `${size}px`, height: `${size}px` } });
  // Ohne innerHTML: Farben/Werte landen nur als Attributwerte im DOM, nie als Markup.
  wrap.appendChild(h('svg', { width: size, height: size, viewBox: `0 0 ${size} ${size}` },
    h('circle', { cx: half, cy: half, r, fill: 'none', stroke: String(track), 'stroke-width': stroke }),
    h('circle', {
      cx: half, cy: half, r, fill: 'none', stroke: String(color), 'stroke-width': stroke, 'stroke-linecap': 'round',
      'stroke-dasharray': c, 'stroke-dashoffset': c * (1 - v), transform: `rotate(-90 ${half} ${half})`,
      style: 'transition:stroke-dashoffset .5s ease',
    })));
  if (label != null) wrap.appendChild(h('div.ring-label', h('strong', label), sublabel ? h('span', sublabel) : null));
  return wrap;
}

/** Ladeanzeige. */
export function spinner(text) {
  return h('div.spinner-wrap', h('div.spinner'), text ? h('span', text) : null);
}

// ---------------------------------------------------------------------------
// Ton (Timer-Ende). iOS erlaubt Audio erst nach einer Nutzer-Geste → unlockAudio() bei Tap aufrufen.
// ---------------------------------------------------------------------------

let audioCtx = null;
/** AudioContext holen und wecken. iOS meldet nach Hintergrund/Anruf 'interrupted' (nicht 'suspended'). */
function audioContext() {
  if (!audioCtx || audioCtx.state === 'closed') audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state !== 'running') {
    try { const p = audioCtx.resume(); if (p && p.catch) p.catch(() => {}); } catch { /* ohne Ton weiter */ }
  }
  return audioCtx;
}
export function unlockAudio() {
  try {
    const ctx = audioContext();
    // stiller Puffer, damit iOS den Kontext freischaltet
    const b = ctx.createBuffer(1, 1, 22050);
    const src = ctx.createBufferSource();
    src.buffer = b; src.connect(ctx.destination); src.start(0);
  } catch { /* ohne Ton weiter */ }
}

/** Kurzer Signalton. pattern: Anzahl Pieptöne. */
export function beep(pattern = 3) {
  try {
    audioContext();
    const t0 = audioCtx.currentTime;
    for (let i = 0; i < pattern; i++) {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = 'sine';
      o.frequency.value = i === pattern - 1 ? 1320 : 880;
      const t = t0 + i * 0.28;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.5, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      o.connect(g); g.connect(audioCtx.destination);
      o.start(t); o.stop(t + 0.25);
    }
  } catch { /* ohne Ton weiter */ }
  try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch { /* iOS: keine Vibration */ }
}
