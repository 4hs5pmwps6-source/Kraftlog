// iPhone-Screenshots + Konsolenfehler.
// Nutzung:
//   node /home/user/kraftlog-dev/shot.mjs --out /pfad/ordner [--dark] [--seed] [--fresh] [--steps steps.mjs] route1 route2 ...
//   Routen z. B. '#/training' '#/plans/coach'
//   --seed  : lädt Demo-Daten (seed.mjs) vor den Screenshots (setzt onboarded)
//   --fresh : leere Datenbank (Onboarding sichtbar)
//   --steps : JS-Modul mit `export default async (page, shot) => {...}` für Klick-Abläufe; shot(name) macht Screenshot
// Ausgabe: PNGs (390x844 @1x) + Liste aller console.error / pageerror. Exit-Code 1 bei Fehlern.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import fs from 'node:fs';
import path from 'node:path';
import { seed } from './seed.mjs';

const args = process.argv.slice(2);
const opt = { out: '/tmp/claude-0/s/388964420771/scratchpad/shots', dark: false, seed: false, fresh: false, steps: null, port: 8765, scale: 1 };
const routes = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--out') opt.out = args[++i];
  else if (a === '--dark') opt.dark = true;
  else if (a === '--seed') opt.seed = true;
  else if (a === '--fresh') opt.fresh = true;
  else if (a === '--steps') opt.steps = args[++i];
  else if (a === '--port') opt.port = Number(args[++i]);
  else if (a === '--scale') opt.scale = Number(args[++i]);
  else routes.push(a);
}
fs.mkdirSync(opt.out, { recursive: true });
const base = `http://127.0.0.1:${opt.port}/index.html`;
const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 }, deviceScaleFactor: opt.scale, isMobile: true, hasTouch: true,
  colorScheme: opt.dark ? 'dark' : 'light', locale: 'de-DE', timezoneId: 'Europe/Berlin',
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  serviceWorkers: 'block',
});
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push('console.error: ' + m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + (e.stack || e.message)));

await page.goto(base + '#/training');
await page.waitForTimeout(400);
if (opt.fresh || opt.seed) {
  await page.evaluate(async () => { const { store } = await import('./js/store.js'); await store.clearAll(); });
}
if (opt.seed) {
  await page.evaluate(seed);
}
let n = 0;
const shot = async (name) => {
  const file = path.join(opt.out, `${String(++n).padStart(2, '0')}-${name.replace(/[^a-z0-9-]+/gi, '_')}.png`);
  await page.waitForTimeout(450);
  await page.screenshot({ path: file, fullPage: false });
  console.log('screenshot', file);
  return file;
};
for (const r of routes) {
  await page.goto(base + r);
  await page.reload();
  await page.waitForTimeout(700);
  await shot(r.replace(/^#\//, ''));
  // ganze Seite zusätzlich (lange Seiten)
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  if (h > 900) {
    const file = path.join(opt.out, `${String(n).padStart(2, '0')}-${r.replace(/^#\//, '').replace(/[^a-z0-9-]+/gi, '_')}-full.png`);
    await page.screenshot({ path: file, fullPage: true });
    console.log('screenshot', file);
  }
}
if (opt.steps) {
  const mod = await import(path.resolve(opt.steps));
  await mod.default(page, shot, { base });
}
await browser.close();
if (errors.length) { console.log('\nFEHLER:\n' + errors.join('\n')); process.exit(1); }
console.log('\nKeine Konsolenfehler.');
