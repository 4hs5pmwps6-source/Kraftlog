export const meta = {
  name: 'kraftlog-finish',
  description: 'KraftLog: integrate + E2E, correctness review, security audit (find/verify/fix), design polish, final verify',
  phases: [
    { title: 'Integrate', detail: 'wire areas, end-to-end test on emulated iPhone' },
    { title: 'Correctness', detail: 'bugs, data safety, iOS behaviour' },
    { title: 'Security', detail: 'independent finders, adversarial verification, fixes + CSP' },
    { title: 'Design', detail: 'visual polish, light/dark, small screens' },
    { title: 'Verify', detail: 'final checks incl. offline and CSP' },
  ],
}

const SCRATCH = '/tmp/claude-0/s/388964420771/scratchpad'
const E2E = 'node /home/user/kraftlog-dev/e2e.mjs'

phase('Integrate')
const integ = await agent(`You are the integration lead for "KraftLog", an iPhone PWA (German UI) in /home/user/kraftlog
(dev server running at http://127.0.0.1:8765/index.html — do not start another). Read /home/user/kraftlog-dev/SPEC.md,
then the whole codebase. Six agents built the areas in parallel. Their full reports (summary, foundation_requests, known_issues,
flows_tested) are in /home/user/kraftlog-dev/reports.json — read that file completely.

Your job (you may edit ANY file, foundation included):
1. Apply sensible foundation requests; resolve known issues; make sure cross-module contracts match (startWorkout,
   restTimer, coach/generator delegation, links between areas). Make sure sw.js ASSETS lists exactly the files that exist
   and are needed (every JS/CSS module incl. css/coach.css, icons, vendor) — a missing entry breaks offline use.
2. Write a full end-to-end test /home/user/kraftlog-dev/e2e.mjs (Playwright via createRequire like shot.mjs; viewport
   390x844, isMobile, hasTouch, locale de-DE, serviceWorkers:'block'; flag --dark for dark mode). Start from an EMPTY
   database and walk the real user journey with assertions: onboarding all steps → Claude trainer Mode A (stub
   window.open + clipboard; paste a realistic simulated Claude answer with a json block) → plan saved & active → start the
   next workout from Training home → log sets (edit kg/reps, tick ✓, rest timer appears, skip it) → reload mid-workout,
   nothing lost → add an exercise via picker → finish → summary → history detail → stats page and exercise detail show
   the data → add body weight → nutrition: add a food via search with a portion, quick add, delete one → profile: change a
   setting, export backup (stub navigator.share), clear all data, import the backup, data is back → Mode B with mocked
   https://api.anthropic.com (fake key; text reply, then tool_use propose_plan; plan card → übernehmen; follow-up request
   body starts with tool_result) → offline plan generator creates a plan. Fail on any console error / pageerror.
   Screenshots of key steps to ${SCRATCH}/e2e/. Deterministic: wait for selectors, no long fixed sleeps.
3. Run it until it passes reliably (2 green runs in a row) and once with --dark. Fix the app (not the test) when the app
   is wrong.
Return what you fixed, test status, remaining concerns.`, { label: 'integrate+e2e', phase: 'Integrate', schema: {
  type: 'object',
  properties: { fixed: { type: 'array', items: { type: 'string' } }, e2e_passes: { type: 'boolean' }, remaining_concerns: { type: 'array', items: { type: 'string' } } },
  required: ['fixed', 'e2e_passes', 'remaining_concerns'] } })
log(`Integration: e2e_passes=${integ && integ.e2e_passes}`)

phase('Correctness')
const correctness = await agent(`You are a meticulous reviewer of "KraftLog", an iPhone PWA (vanilla JS, German UI) in
/home/user/kraftlog. Read /home/user/kraftlog-dev/SPEC.md and then EVERY JS file in the app carefully. Lens: correctness,
reliability and iPhone Safari behaviour — the user said it must "einfach mal gut funktionieren".
Integration notes: ${JSON.stringify(integ)}

Hunt for and FIX real defects (edit any file), e.g.:
- data loss: active workout not persisted, store objects mutated in place, races on rapid taps, import/export roundtrip,
  clear-all; listeners/intervals not cleaned up on route change (leaks, double renders, timers running twice);
  re-render while typing kills focus/keyboard on iOS.
- timer correctness when the app is backgrounded/locked on iOS (endAt-based), beep unlock, banner updates.
- numbers: German decimal comma parsing everywhere, NaN/empty inputs, bodyweight exercises with weight 0/null, e1RM.
- dates: local vs UTC day keys, week starts Monday, month grouping, DST.
- iOS Safari / standalone PWA (iOS 16–18): unsupported APIs, clipboard permission behaviour, window.open from standalone,
  100vh vs dvh, input zoom (<16px), position:fixed with keyboard, safe areas, navigator.share with files.
- Claude integration (js/ai.js, coach.js, nutrition estimate): Messages API request shape (beta endpoint, betas
  ['server-side-fallback-2026-07-01'], fallbacks:'default', output_config.effort, output_config.format json_schema, strict tool
  schema validity: additionalProperties:false + all properties required), append-only chat history (assistant content stored
  unchanged incl. thinking blocks; tool_result blocks first in the next user message for every tool_use id), stop_reason
  handling, German errors, parser robustness for pasted answers.
- service worker: ASSETS complete, update flow, never caches api.anthropic.com.
Then rerun ${E2E} (must stay green; extend it for bugs you fixed). Return defects fixed and anything left.`, { label: 'review:correctness', phase: 'Correctness', schema: {
  type: 'object',
  properties: { defects_fixed: { type: 'array', items: { type: 'string' } }, left_open: { type: 'array', items: { type: 'string' } }, e2e_passes: { type: 'boolean' } },
  required: ['defects_fixed', 'left_open', 'e2e_passes'] } })

phase('Security')
const FINDINGS = {
  type: 'object',
  properties: { findings: { type: 'array', items: { type: 'object', properties: {
    id: { type: 'string' }, title: { type: 'string' }, file: { type: 'string' }, line: { type: 'integer' },
    severity: { type: 'string', enum: ['high', 'medium', 'low'] }, scenario: { type: 'string' }, fix: { type: 'string' } },
    required: ['id', 'title', 'file', 'line', 'severity', 'scenario', 'fix'] } } },
  required: ['findings'],
}
const SEC_COMMON = `Security audit of "KraftLog", an installable iPhone PWA (vanilla JS, no backend) in /home/user/kraftlog.
It will be served from a public GitHub Pages site (https). Data (workouts, plans, food log, profile, optional Anthropic API
key) lives in IndexedDB on the device. Claude is used (a) by copy/paste via the Claude app (prompt built by the app, answer
pasted back and parsed) and (b) optionally via direct browser calls to api.anthropic.com with the user's own key
(js/ai.js, vendored official SDK in vendor/). Backups are exported/imported as JSON files. READ-ONLY: do not edit files.
Report only concrete, exploitable or clearly risky issues with a realistic scenario — no generic advice, no style nits.
If nothing real is found in your lens, return an empty list.`
const LENSES = [
  { key: 'xss', prompt: `Lens: injection & DOM sinks. Trace every place untrusted text reaches the DOM: pasted Claude
answers, Claude API responses (text and tool inputs), imported backup JSON (names, notes, plan/exercise/food names), custom
exercise/food names, URL hash/query params. Look for innerHTML/insertAdjacentHTML/outerHTML/'html' attr of h(), template
strings into SVG/innerHTML (charts!), href/src built from data (javascript: URLs), CSS injection via style strings, eval/
Function/setTimeout(string). Also check whether a Content-Security-Policy can be added without breaking the app and list
exactly what it must allow.` },
  { key: 'data', prompt: `Lens: data handling & privacy. Import validation (malformed/hostile backup: wrong types, huge
arrays, __proto__/constructor keys, missing ids, non-numeric weights → crashes or corrupted state), API key handling
(stored only locally, never exported, never logged, never put into URLs/prompts/error messages, only sent to
api.anthropic.com), what personal data is put into the Claude prompt / claude.ai URL (?q=) and whether the user is told,
clipboard reads only on user gesture, export file contents, console logging of sensitive data.` },
  { key: 'platform', prompt: `Lens: platform & supply chain. Service worker scope/caching (could it cache or serve
cross-origin or API responses? cache poisoning, update/stale-code risks), external links and window.open (noopener/
noreferrer, target), any third-party network requests or remote resources (fonts, CDNs, images) — there must be none
except api.anthropic.com and links to claude.ai/console.anthropic.com/github; manifest scope/start_url; files in the app
folder that must not be published (dev files, .git, secrets, personal data); vendored SDK origin/version; permissions
requested; clickjacking (frame-ancestors can't be set via meta — note GitHub Pages limits); referrer policy.` },
]
const confirmed = (await pipeline(
  LENSES,
  (l) => agent(`${SEC_COMMON}\n\n${l.prompt}`, { label: `sec-find:${l.key}`, phase: 'Security', schema: FINDINGS }),
  (r, l) => parallel(((r && r.findings) || []).map((f) => () =>
    agent(`${SEC_COMMON}\n\nAdversarially verify this reported issue. Read the cited code and surrounding flow. Try to REFUTE
it: is the input actually attacker/untrusted-controlled, does an existing escape/validation already prevent it, is the
scenario realistic for a single-user local PWA? Default to real=false if uncertain.\n\nIssue: ${JSON.stringify(f)}`,
      { label: `sec-verify:${l.key}:${f.id}`, phase: 'Security', schema: {
        type: 'object', properties: { real: { type: 'boolean' }, reason: { type: 'string' } }, required: ['real', 'reason'] } })
      .then((v) => ({ ...f, lens: l.key, verdict: v }))))
)).flat().filter(Boolean)
const real = confirmed.filter((f) => f.verdict && f.verdict.real)
log(`Security: ${confirmed.length} reported, ${real.length} confirmed`)

const secfix = await agent(`You are hardening "KraftLog" (iPhone PWA, vanilla JS) in /home/user/kraftlog. Read
/home/user/kraftlog-dev/SPEC.md first. Fix every confirmed security issue below, then apply this baseline hardening:
1. Add a strict Content-Security-Policy <meta http-equiv> to index.html: default-src 'self'; script-src 'self';
   connect-src 'self' https://api.anthropic.com; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline';
   font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; manifest-src 'self'; worker-src 'self'.
   Adjust ONLY if something legitimate breaks (verify with the e2e test — CSP violations appear as console errors).
   Also add <meta name="referrer" content="no-referrer">.
2. All external links/window.open use rel/feature "noopener,noreferrer".
3. Backup import: strict schema validation & sanitizing (types, lengths, numeric ranges, ids as strings, drop unknown
   collections, ignore __proto__/constructor/prototype keys, cap sizes), clear German error on invalid file, never
   partially import (validate fully first).
4. Untrusted text never reaches innerHTML/SVG strings unescaped (use textContent or escapeHtml).
5. API key: never exported, never logged, only sent to api.anthropic.com.
6. Make sure nothing that must not be public is in /home/user/kraftlog (no dev files, no personal data). Keep ANLEITUNG.md.
Confirmed issues:\n${JSON.stringify(real, null, 2)}\n
Rejected (for context, do not fix unless you disagree with good reason):\n${JSON.stringify(confirmed.filter((f) => !(f.verdict && f.verdict.real)).map((f) => ({ title: f.title, why: f.verdict && f.verdict.reason })), null, 2)}
Run ${E2E} (light and --dark) — must be green with the CSP active and zero console errors. Add a test that imports a
hostile backup (script tags in names, __proto__ keys, wrong types) and asserts the app rejects or neutralises it safely.
Return what you changed.`, { label: 'sec-fix', phase: 'Security', schema: {
  type: 'object',
  properties: { changes: { type: 'array', items: { type: 'string' } }, csp: { type: 'string' }, e2e_passes: { type: 'boolean' } },
  required: ['changes', 'csp', 'e2e_passes'] } })

phase('Design')
const design = await agent(`You are a top-tier iOS product designer + front-end engineer doing the final visual polish of
"KraftLog", an iPhone PWA (German UI) in /home/user/kraftlog (dev server at http://127.0.0.1:8765/index.html). The user's
words: "es muss bitte auch schön aussehen" and "intuitiv bedienerfreundlich". Read /home/user/kraftlog-dev/SPEC.md (design
rules) and css/base.css first. A strict CSP is active (no inline scripts, no external resources) — keep it that way.

1. Capture EVERY screen and important sheet with /home/user/kraftlog-dev/shot.mjs (and steps files) in light AND dark mode,
   seeded (--seed) AND empty states, into ${SCRATCH}/design/: welcome steps, training home (with/without plan, with active
   workout), live workout (with rest timer panel), finish summary, history list/detail, timer page, plans overview/detail/
   editor/generator steps, Claude trainer (questionnaire, handoff steps, paste preview, chat with mocked API), nutrition
   day/add-food sheet/amount step/targets, stats overview/exercise detail/body weight sheet, profile and its sections.
   Also check a 375px-wide viewport for overflow.
2. Review like an Apple Design Award juror: hierarchy, spacing rhythm, alignment, consistent cards/lists across areas,
   typography scale, color use (one orange accent, purple only for Claude, green for done), empty states, tap targets,
   truncation, dark-mode contrast, visual noise, wording (clear friendly German "du", consistent terms). FIX directly in
   CSS/markup (any file). Make the Claude trainer and the live workout especially delightful. Keep behaviour intact.
3. Re-shoot and iterate until every screen looks premium and consistent. Then run ${E2E} — must stay green (adjust
   selectors only if you intentionally changed markup).
Return what you changed and the paths of the best final screenshots (light + dark) for the main screens.`, { label: 'design', phase: 'Design', schema: {
  type: 'object',
  properties: { changes: { type: 'array', items: { type: 'string' } }, showcase_screenshots: { type: 'array', items: { type: 'string' } }, e2e_passes: { type: 'boolean' } },
  required: ['changes', 'showcase_screenshots', 'e2e_passes'] } })

phase('Verify')
const verify = await agent(`Final verification of "KraftLog" in /home/user/kraftlog (iPhone PWA, dev server at
http://127.0.0.1:8765/index.html). Do NOT add features. Steps:
1. node --check every JS file under js/ and sw.js.
2. Every path in sw.js ASSETS exists; every JS/CSS file the app imports/links is in ASSETS; bump the cache VERSION in sw.js
   to 'kraftlog-v1.0.0'. manifest.webmanifest valid JSON, icons exist, index.html references resolve.
3. Run ${E2E} twice (light) and once with --dark. All must pass.
4. Offline: Playwright with serviceWorkers:'allow' → load, wait until the SW controls the page (reload once), then
   context.setOffline(true), reload and navigate all five tabs and open a workout — everything except Claude calls must
   work, zero console errors (CSP violations included).
5. Grep for leftover "STUB", "TODO", "In Arbeit", debugging console.log, English UI strings, and personal data.
6. List every file in /home/user/kraftlog that would be published and flag anything that should not be.
Fix only small definite defects (re-run tests after). Return the results.`, { label: 'verify', phase: 'Verify', schema: {
  type: 'object',
  properties: { all_checks_pass: { type: 'boolean' }, results: { type: 'array', items: { type: 'string' } }, fixes: { type: 'array', items: { type: 'string' } } },
  required: ['all_checks_pass', 'results', 'fixes'] } })

return { integ, correctness, security: { reported: confirmed.length, confirmed: real, fix: secfix }, design, verify }
