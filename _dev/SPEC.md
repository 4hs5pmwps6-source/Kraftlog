# KraftLog – build spec

KraftLog is an **installable PWA for iPhone** (Safari → "Zum Home-Bildschirm"). It is a strength-training
app: workout log, training plans, a **Claude trainer** that tailors plans, rest timer, statistics, nutrition/calorie
tracking. No ads, no accounts, all data local (IndexedDB). Vanilla JS ES modules, **no build step, no frameworks,
no CDNs** (everything must work offline except the Claude trainer).

The user's words: *"Es muss intuitiv und bedienerfreundlich sein"* and *"es muss bitte auch schön aussehen und echt
einfach mal gut funktionieren"*. Their complaints about existing apps: ads and poor usability. So:
**polish, clarity and reliability beat feature count.** Every screen must look like a well-made native iOS app.

App folder: `/home/user/kraftlog` (served at http://127.0.0.1:8765/index.html by a running dev server).
Dev tools (not shipped): `/home/user/kraftlog-dev` (this spec, `shot.mjs`, `seed.mjs`, `server.py`).

## Language & tone
- All UI text **German**, informal **"du"**, short and friendly. Use proper typography: „Anführungszeichen“, –, ×, …
- Numbers German format via `fmtNum` (`62,5 kg`). Inputs accept both `62,5` and `62.5` (`parseNum`).
- Dates via util formatters (`formatRelativeDay` → "Heute", "Gestern", "Mo., 3. Nov.").

## File ownership (IMPORTANT)
Each feature agent owns ONLY its files. Do **not** edit foundation files (listed below) or other agents' files.
If you need a foundation change, implement a local workaround in your own file and report the needed change.

| Owner | Files |
|---|---|
| Training | `js/views/training.js`, `js/views/timer.js`, `css/training.css` |
| Plans | `js/views/plans.js`, `js/views/plan-generator.js`, `css/plans.css` |
| Coach | `js/views/coach.js`, `css/coach.css` |
| Nutrition | `js/views/nutrition.js`, `js/data/foods.js`, `css/nutrition.css` |
| Stats | `js/views/stats.js`, `js/charts.js`, `css/stats.css` |
| Profile | `js/views/profile.js`, `css/profile.css` |
| Foundation (read-only for feature agents) | `index.html`, `manifest.webmanifest`, `sw.js`, `css/base.css`, `js/app.js`, `js/store.js`, `js/backup.js`, `js/ui.js`, `js/util.js`, `js/ai.js`, `js/history.js`, `js/plan-utils.js`, `js/exercise-picker.js`, `js/data/exercises.js`, `vendor/*` |

Read the foundation files before you start — they are short and define the whole API. Key points:

### Routing (`js/app.js`)
Hash routes `#/<tab>/<parts...>?query`. Tabs: `training`, `plans`, `nutrition`, `stats`, `profile`, plus
`welcome` (rendered by profile.js with `ctx.parts[0] === 'welcome'`, tab bar hidden).
Each view module exports:
- `render(root, ctx)` → may return a cleanup function (unsubscribe store listeners, clear intervals!).
  `ctx = { parts, query, route, setTabbarHidden(bool), refresh() }`. `root` is an empty `div.page`.
- optional `init(app)` → called once at boot (`app = { banner, store, navigate }`).
Navigate with `navigate('#/plans/abc')` from ui.js. Sub-pages use `header({ title, back: '#/plans', backLabel: 'Pläne' })`.
A view re-renders itself (e.g. on `store.on('workouts', ...)`) — keep it simple: re-run your own render function
into `root` (`mount(root, ...)`), but preserve scroll position and focused inputs where it matters (don't re-render
while the user types in an input; update the specific DOM nodes instead).

### Store (`js/store.js`)
Synchronous reads from cache, async persistence. `store.all(col)`, `get`, `put` (returns saved obj with id),
`putMany`, `remove`, `getMeta/setMeta`, `settings()/updateSettings()`, `profile()/updateProfile()`,
`on(key, fn)` → unsubscribe, `flush()` → Promise (all pending IndexedDB writes done; await before `location.reload()`),
`exportAll()`, `importAll(data)`, `clearAll()` (both emit to every collection, `meta` and every `meta:<key>`).
**Never mutate objects returned by the store; clone (`deepClone`) then `put`.**
Collections: `workouts, plans, foodLog, foods, bodyweight, exercises`. Meta keys in use:
`onboarded`, `profile`, `settings`, `activeWorkout`, `activePlanId`, `restTimer`, `nutritionTargets`, `coachChat`, `coachDraft`,
`lastBackupAt`, `trStopwatch`.

### UI kit (`js/ui.js` + `css/base.css`)
`h()` element builder, `icon(name)`, `header()`, `iconButton()`, `section()`, `emptyState()`, `sheet()` (bottom sheet),
`confirmDialog()`, `actionSheet()` (option `selected: true` → check mark), `promptDialog()`,
`toast(msg, { type, duration, action, global })` (max. 2 visible; taps pass through except on the action button; on route change, toasts with an action and toasts older than 1 s close unless `global: true`),
`stepper()`, `segmented()`, `field()`, `select()`,
`toggle()`, `listRow()`, `listGroup()`, `ring()`, `spinner()`, `beep()`, `unlockAudio()`.
CSS classes: `.card`, `.hero-card(.ai)`, `.stat-tile`, `.btn(.btn-primary|.btn-secondary|.btn-tinted|.btn-ai|.btn-danger|...)`,
`.btn-block`, `.btn-small`, `.btn-large`, `.chip(.active)`, `.badge(.accent|.success|.ai)`, `.list-group/.list-row`,
`.input`, `.field`, `.segmented`, `.info-box`, `.error-box`, `.grid-2/3`, `.row`, `.stack`, `.caption`, `.muted`, `.fab`.
Use CSS variables only (`--accent`, `--card`, `--text-2`, `--fill`, `--success`, `--ai`, `--protein`, ...) so light and
dark mode both work. Prefix your own classes with your area (`tr-`, `pl-`, `co-`, `nu-`, `st-`, `pr-`).

### Shared domain modules
- `js/data/exercises.js`: catalogue (100 German exercises, incl. bodyweight variants for shoulders, hamstrings and calves), `MUSCLES`, `MUSCLE_COLORS`, `EQUIPMENT`, `allExercises()`,
  `getExercise(id)` (never throws), `searchExercises()`, `matchExerciseByName(name)`, `createCustomExercise()`.
- `js/exercise-picker.js`: `pickExercises({ multiple, title })` → Promise<ids[]>. Use it; don't build another picker.
- `js/history.js`: `workoutsSorted()`, `exerciseHistory(id)`, `lastPerformance(id)`, `exerciseRecords(id)`,
  `detectRecords(workout, { onlyEarlier })` (onlyEarlier: compare only with workouts started before it), `recentExerciseIds()`.
- `js/plan-utils.js`: `getActivePlan()`, `setActivePlan(id)`, `plansSorted()`, `nextPlanDay(plan)`, `sanitizePlan()`,
  `savePlan(plan, {activate})`, `formatSetsReps(pe)`.
- `js/util.js`: dates, number formatting, `e1rm`, `setVolume`, `workoutVolume`, `workoutSetCount`, `nutritionTargets(profile)`,
  `ACTIVITY_LEVELS`, `GOALS`, `normalize`, `deepClone`, `uid`, ...
- `js/ai.js`: `hasApiKey()`, `callClaude({system, messages, tools, schema, effort, maxTokens, signal})`, `responseText`,
  `responseJson`, `AiError` (German `message`, `kind`). Model/fallback config is already handled there.

## Data models
```
Workout { id, name, startedAt(ms), endedAt(ms), planId?, planDayId?, notes,
  exercises: [{ id, exerciseId, note, restSec, sets: [{ id, weight(kg|null), reps(int|null), done(bool), type:'normal'|'warmup'|'drop'|'failure' }] }] }
  activeWorkout (meta) = same shape without endedAt.
Plan    see js/plan-utils.js header comment. days[].exercises[] = { id, exerciseId, sets, repsMin, repsMax, restSec, note }
Profile { name, sex:'m'|'w', birthYear, heightCm, weightKg, activity(ACTIVITY_LEVELS key), goal(GOALS key),
          experience:'anfaenger'|'fortgeschritten'|'profi', trainingDays(2-6), sessionMinutes(30|45|60|75|90),
          equipment:'studio'|'zuhause'|'koerpergewicht', limitations(string) }
Food    { id, name, kcal, protein, carbs, fat  (per 100 g/ml),  unit:'g'|'ml', portions:[{label, amount}], category, custom? }
FoodLog { id, date:'YYYY-MM-DD', meal:'fruehstueck'|'mittag'|'abend'|'snack', foodId?, name, amount, unit:'g'|'ml'|'portion', kcal, protein, carbs, fat }
          (kcal/macros are the computed totals for this entry, snapshot at logging time)
Bodyweight { id, date:'YYYY-MM-DD', kg }
nutritionTargets (meta) { auto:boolean, kcal, protein, carbs, fat } — if missing or auto → nutritionTargets(profile)
```

## Cross-module contracts (implement EXACTLY)
- **training.js** must export
  `startWorkout({ name, planId = null, dayId = null, exercises = [] }) → Promise<boolean>`
  where `exercises = [{ exerciseId, sets, repsMin, repsMax, restSec, note }]` (plan-day format; may be empty for a free
  workout). If a workout is already active it asks via `confirmDialog` whether to discard it (returns false if user
  cancels). Creates `activeWorkout` (pre-filling each set's weight/reps from `lastPerformance`, or target reps),
  then navigates to `#/training/workout`. Also export `isWorkoutActive()`.
- **timer.js** must export a rest-timer controller: `restTimer.start(seconds, { label })`, `restTimer.add(sec)`,
  `restTimer.stop()`, `restTimer.state()` → `{ running, endAt, total, remaining, label }`, `restTimer.on(fn)` → unsubscribe.
  Persist `{endAt,total,label}` in meta `restTimer` so it survives reloads/backgrounding (iOS suspends JS — always compute
  remaining from `endAt`, never count ticks). Beep (`beep()`) when it reaches 0 if `settings.sound`.
- **plans.js** uses `startWorkout` from training.js for "Training starten".
- **coach.js** must export `render(root, ctx)` for route `#/plans/coach` (plans.js delegates: if `ctx.parts[0] === 'coach'`
  call coach's render and return its cleanup). Likewise `#/plans/generator` → plan-generator.js `render`.
- **Other agents link to**: `#/plans/coach` (Claude trainer), `#/training/workout`, `#/training/history/<id>`,
  `#/stats/exercise/<exerciseId>`, `#/profile` (settings & API key), `#/nutrition`.

## Feature specs

### Training (tab 1) — the heart of the app; must be fast and fool-proof in the gym
- `#/training` home: large title "Training" + subtitle with today's date; header actions: timer icon → `#/training/timer`.
  - If a workout is active: prominent hero card "Training läuft · 23:14" + "Fortsetzen".
  - Else, if an active plan exists: hero card "Nächstes Training: Oberkörper A" with the exercise list preview
    (name + "4 × 6–8") and a big "Training starten" button; chips to pick a different day of the plan.
  - Always a secondary "Freies Training starten" button.
  - No plan: friendly card pointing to the Claude trainer (`#/plans/coach`) and the offline plan assistant.
  - "Diese Woche": tiles (Trainings x/target from profile.trainingDays, Volumen, Zeit).
  - "Verlauf": last 5 workouts (name, relative date, duration, volume, sets) → `#/training/history/<id>`; "Alle" → `#/training/history`.
- `#/training/workout` (tab bar hidden; screen stays focused):
  - Sticky top bar: workout name (tap to rename), live elapsed time, "Beenden" button (accent).
  - Per exercise a card: name (tap → action sheet: Notiz, Pausenzeit ändern, Übung ersetzen, Nach oben/unten,
    Verlauf ansehen → `#/stats/exercise/<id>`, Entfernen). Below the name: "Letztes Mal: 4 × 8 · 72,5 kg" and a
    progression tip when last time all working sets hit the top of the rep range ("Tipp: +2,5 kg").
  - Set rows: [Satz-Nr / "A" for warm-up] [Vorher (e.g. "70 × 8")] [kg] [Wdh.] [✓]. Big touch targets (≥44px).
    kg/reps inputs: tap → numeric keyboard (`inputmode="decimal"`), value preselected. Tapping ✓ marks the set done
    (row turns green, subtle animation), copies weight/reps into the next empty set, and starts the rest timer
    (exercise `restSec` or settings.defaultRest) if `settings.autoRest`. Tap a set number → action sheet (Aufwärmsatz/
    Normal/Dropsatz/Bis Versagen, Satz löschen). "+ Satz" button per exercise.
  - "+ Übung hinzufügen" (uses `pickExercises`). Empty free workout → nice empty state.
  - Rest timer: when running, a sticky bottom panel shows a large countdown + progress bar, "−15 s", "+15 s", "Überspringen".
    At 0: beep + short visual flash; panel disappears.
  - Every change persists immediately to meta `activeWorkout` (a crash/reload must never lose a set).
  - "Beenden": if sets are not ticked → confirm ("3 Sätze sind nicht abgehakt und werden verworfen"); save only done
    sets (drop exercises without done sets); if nothing done → offer to discard. Then show a celebratory summary sheet:
    duration, volume, sets, new records (`detectRecords`) with trophy icons. "Training verwerfen" available in the
    "…" menu with confirm.
- `init(app)`: global banner (`app.banner`, a fixed pill above the tab bar) whenever a workout is active and the current
  route is not `#/training/workout`: "● Training läuft · 12:34" (+ rest countdown if running); tap → workout. Toggle
  `document.body.classList` `has-banner`. Update every second; listen to `hashchange`.
- `#/training/history`: all workouts grouped by month; `#/training/history/<id>`: detail with all sets, stats, actions
  "Wiederholen" (startWorkout with same exercises), "Bearbeiten" (edit weights/reps/done; add/remove sets), "Löschen".
- `#/training/timer`: standalone timer page: big circular countdown, presets (0:30, 1:00, 1:30, 2:00, 3:00, 5:00),
  ±15 s, start/stop; plus a stopwatch segment. Uses the same `restTimer`.
- iOS audio: call `unlockAudio()` on the first tap of "Training starten"/✓ so beeps work later.

### Plans (tab 2)
- `#/plans`: title "Pläne". Top: `.hero-card.ai` "Claude-Trainer" ("Lass dir einen Plan individuell zuschneiden")
  → `#/plans/coach`. Then "Aktiver Plan" card (badge "Aktiv", days count, short description) → detail.
  Then "Weitere Pläne". Buttons: "Plan-Assistent" (offline generator, `#/plans/generator`) and "Eigenen Plan erstellen" (editor).
- `#/plans/<id>`: detail. Days as cards with exercises ("4 × 6–8 · 2:30 Pause"), notes/progression text if present,
  per-day "Starten" button (→ `startWorkout`), actions: "Als aktiven Plan setzen", "Bearbeiten", "Duplizieren", "Löschen".
- `#/plans/<id>/edit` and `#/plans/new`: editor. Name, description; days (add, rename, delete, reorder up/down);
  exercises per day (add via `pickExercises`, edit sets/reps range/rest via steppers in a sheet, reorder, delete).
  Save button; leaving with unsaved changes asks for confirmation.
- `js/views/plan-generator.js` (`#/plans/generator`): offline wizard (no internet needed), one question per step with
  big tappable option cards: Ziel, Trainingstage/Woche (2–6), Erfahrung, Ausstattung (Studio / Zuhause mit Kurzhanteln /
  nur Körpergewicht), Zeit pro Training. Prefill from profile. Rule-based templates: 2–3 days Ganzkörper; 4 days
  Ober/Unterkörper; 5 days OK/UK + Push/Pull/Legs mix or PPL+OK/UK; 6 days PPL×2. Pick exercises that match the
  equipment; reps/rest by goal (Kraft 3–6 / 3 min; Aufbau 6–12 / 1:30–2:30; Definition 8–15 / 1–1:30; Fitness 10–15).
  Fewer exercises for shorter sessions. Preview → "Plan speichern" (activate). Mention the Claude-Trainer for more
  individual plans.

### Claude trainer (`js/views/coach.js`, route `#/plans/coach`) — the user specifically asked for this
The user has **no API key**, so the **default mode works without one** via the Claude app; the API mode is optional.
- Screen 1 – "Dein Claude-Trainer": short explanation + questionnaire (prefilled from profile, saved as draft in meta
  `coachDraft`): Ziel, Tage/Woche, Zeit pro Training, Erfahrung, Ausstattung, Beschwerden/Verletzungen (Freitext),
  Wünsche/Schwerpunkte (Freitext, e.g. "mehr Schultern, kein Kreuzheben"). Also checkbox "Meine Trainingsdaten
  mitschicken" (default on).
- Context builder: German text with the profile, answers, a compact training summary of the last 8 weeks
  (sessions/week, current plan name+days, best e1RM / recent working weights for the main lifts, stagnating lifts),
  and the list of available exercise names (catalogue + custom, grouped by muscle) so Claude uses matching names.
- **Mode A (default, no key) "Mit Claude planen"**: builds a prompt that asks Claude to act as an experienced strength
  coach, ask up to 2–3 clarifying questions if really needed, then present the plan readably and **end with the plan as a
  JSON code block** in exactly the PLAN JSON format below. Actions: copies the prompt to the clipboard
  (`navigator.clipboard.writeText`, with fallback: show the prompt in a read-only textarea + "Kopieren") and opens
  `https://claude.ai/new?q=<encodeURIComponent(prompt)>` in a new tab/window (if the URL would exceed ~7000 chars, open
  `https://claude.ai/new` and rely on the clipboard). Show a clear 4-step guide: ① Prompt kopiert ✓ ② In Claude
  einfügen & besprechen ③ Claudes letzte Antwort kopieren (Kopier-Symbol unter der Antwort) ④ Hier einfügen.
  Then a paste area: big "Aus Zwischenablage einfügen" button (`navigator.clipboard.readText`, may be denied → fall back
  to the textarea) + textarea. Parse → preview (days/exercises, unknown exercises highlighted as "wird als eigene Übung
  angelegt") → "Plan speichern & aktivieren" → navigate to the plan detail.
- **Mode B (only if `hasApiKey()`)**: in-app chat "Direkt mit Claude chatten". Messages UI (bubbles, Claude avatar with
  sparkles icon, typing indicator, input bar with send button pinned above keyboard area). Uses `callClaude` with:
  system prompt (coach persona + context), `tools: [PROPOSE_PLAN_TOOL]` where the tool is `{ name: 'propose_plan',
  description, strict: true, input_schema: PLAN_SCHEMA }`. Claude replies in text; when it calls `propose_plan`, render a
  plan preview card in the chat with "Plan übernehmen". The conversation is append-only: store the full API message
  history in meta `coachChat` exactly as returned (assistant `content` arrays unchanged, including thinking blocks —
  never edit or drop earlier turns). When the user replies after a tool_use, the next user message must contain the
  `tool_result` blocks for every tool_use id first (content e.g. "Plan wurde angezeigt. Nutzer hat ihn übernommen." /
  "...noch nicht übernommen."), followed by the user's text. "Neues Gespräch" clears it. Errors (`AiError.message`)
  shown inline with "Erneut versuchen". Without key, show a small hint card "Optional: API-Schlüssel in Profil hinterlegen".
- PLAN JSON (both modes; for the tool use a strict JSON schema: every object `additionalProperties:false`, all properties
  `required`, no numeric min/max keywords):
  ```
  { "name": str, "description": str, "progression": str, "notes": str,
    "days": [ { "name": str, "focus": str,
      "exercises": [ { "name": str, "sets": int, "repsMin": int, "repsMax": int, "restSec": int, "note": str,
                       "muscle": one of MUSCLES keys, "equipment": one of EQUIPMENT keys } ] } ] }
  ```
- Parser for pasted text (robust!): take the LAST ```json fenced block (or ``` block, or the largest `{...}` span),
  tolerate trailing commas, smart quotes, comments; validate; map names with `matchExerciseByName`, else
  `createCustomExercise({name, muscle, equipment})` **only when saving** (not during preview). Clear German error if no
  plan is found ("In der eingefügten Antwort wurde kein Plan gefunden. Bitte die letzte Antwort von Claude komplett kopieren.").
- Save via `savePlan({ ...plan, source: 'claude' }, { activate: true })`, keep `progression`/`notes` on the plan.

### Nutrition (tab 3)
- `#/nutrition`: title "Ernährung"; date switcher (‹ Heute ›, tap title → today). Summary card: calorie ring
  (gegessen / Ziel, "noch 820 kcal" or "320 kcal drüber"), three macro progress bars (Eiweiß/Kohlenhydrate/Fett, g of target)
  in `--protein/--carbs/--fat` colors.
- Meals: Frühstück, Mittagessen, Abendessen, Snacks — each a card with entries (name, amount, kcal) and kcal sum,
  "+ Hinzufügen". Tap entry → edit amount / move meal / delete. "Gestern wiederholen" per meal when yesterday had entries.
- Add-food sheet (full height): search (built-in DB + custom foods), "Zuletzt gegessen" first, then results; select →
  amount step: stepper for g/ml plus portion chips (e.g. "1 Stück (60 g)", "1 Scheibe"), live kcal/macro preview →
  "Hinzufügen". Also "Schnell eintragen" (name + kcal + optional macros) and "Eigenes Lebensmittel" (per 100 g values,
  saved to `foods`).
- If `hasApiKey()`: "Mit Claude schätzen" — describe the meal in words ("Teller Spaghetti Bolognese, ca. 400 g") →
  `callClaude` with a JSON schema → list of items with estimated kcal/macros to confirm. Without key: don't show it.
- Targets: from `nutritionTargets(profile)` unless meta `nutritionTargets.auto === false`; sheet to edit targets manually
  or reset to automatic. If profile incomplete: card "Profil vervollständigen, um dein Kalorienziel zu berechnen".
- "Woche": 7 small CSS bars (kcal per day vs target line), avg kcal + avg protein. Do NOT depend on charts.js.
- `js/data/foods.js`: export `FOODS` (≥150 common German foods: Grundnahrungsmittel, Milchprodukte, Fleisch/Fisch, Obst,
  Gemüse, Brot/Backwaren, Getränke, Snacks, Fertiggerichte, Supplements like Whey) with realistic per-100 g values from
  German nutrition tables and sensible portions. Each `{ id:'f_...', name, kcal, protein, carbs, fat, unit, portions, category }`.

### Stats (tab 4)
- `js/charts.js`: dependency-free SVG charts that look like Apple Health: `lineChart(el|opts)`, `barChart`, plus helpers.
  Responsive (viewBox), smooth line, gradient area, highlighted last point, sparse axis labels, tap/drag to show value
  tooltip, empty-state handling, CSS variables for colors (works in dark mode).
- `#/stats`: title "Statistik"; segmented range (4 Wochen / 3 Monate / 1 Jahr / Alles). KPI tiles: Trainings, Volumen
  (t), Ø Dauer, Wochen-Serie. Weekly volume bar chart. Training calendar heatmap (GitHub-like, last ~16 weeks, Monday-first).
  Sets per muscle group (horizontal bars with `MUSCLE_COLORS`). Personal records (top lifts by e1RM) → exercise detail.
  Körpergewicht: line chart + "+ Gewicht eintragen" (sheet with stepper, date = today; saves to `bodyweight` and
  `store.updateProfile({ weightKg })` when it's the newest entry). Ernährung: Ø kcal/protein last 7 days vs target.
- `#/stats/exercise/<id>`: e1RM trend (line), max weight (line), volume per session (bars), records tiles
  (Bestes 1RM geschätzt, Schwerster Satz, Meiste Wdh.), history list of sessions with sets.
- Empty states for new users (no data yet) that explain what will appear.

### Profile (tab 5)
- `#/welcome` (tab bar hidden, first start): beautiful onboarding, 4 short steps with progress dots:
  ① Welcome (app icon, "KraftLog", 3 value props: Werbefrei · Deine Daten bleiben auf deinem iPhone · Claude-Trainer)
  ② Über dich (Name optional, Geschlecht, Geburtsjahr, Größe, Gewicht — steppers/pickers, not free text)
  ③ Dein Ziel (goal option cards, experience, activity level)
  ④ Training (Tage/Woche, Zeit pro Training, Ausstattung) → "Los geht's" sets meta `onboarded=true`, saves profile, adds
  first bodyweight entry, then offers "Plan mit Claude erstellen" (→ `#/plans/coach`) or "Erstmal umschauen" (→ `#/training`).
  "Überspringen" possible. If not running standalone (`!navigator.standalone && !matchMedia('(display-mode: standalone)').matches`)
  show a hint how to install: Teilen-Symbol → „Zum Home-Bildschirm“.
- `#/profile`: profile header card (initial avatar, name, goal). Groups (iOS inset lists):
  Körperdaten (Geschlecht, Geburtsjahr, Größe, Gewicht), Ziel & Aktivität (→ shows computed daily kcal),
  Training (Standard-Pause, Gewichtsschritt, Pausentimer automatisch, Ton), Darstellung (Automatisch/Hell/Dunkel),
  Claude-Trainer (explain the two modes; optional API key field (password type, show/hide, "Schlüssel testen" with a tiny
  `callClaude` low-effort request, "Entfernen"), model select from `AI_MODELS`, short guide where to get a key:
  console.anthropic.com → API Keys; note that it costs a few cents per plan and the key stays on the device),
  Daten (Sicherung exportieren as JSON file — use `navigator.share({ files })` when available (iOS share sheet → "In Dateien
  sichern"), else download link; Sicherung importieren (file input, confirm replace); Speicherstatus; "Alle Daten löschen"
  with strong confirm), Hilfe (installation guide, how data is stored, "Daten gehen verloren, wenn du die App vom
  Home-Bildschirm löschst — mach regelmäßig Sicherungen"), Version "KraftLog 1.0".

## Design rules (follow strictly)
- iOS look: large titles, inset grouped lists, rounded cards (radius 14–20), SF system font, generous spacing (16px page
  padding, 12–22px vertical rhythm), subtle shadows in light mode, true black in dark mode.
- One accent (`--accent` orange) for primary actions; `--ai` purple/gradient only for Claude features; green for done.
- Touch targets ≥ 44px. Inputs font-size ≥ 16px (no iOS zoom). Respect safe areas (already in `.view`, tab bar, sheets).
- Every list has a designed empty state. Every destructive action asks for confirmation. Every save gives feedback (toast).
- Numbers: `font-variant-numeric: tabular-nums`, rounded font for big numbers (`var(--font-rounded)`).
- No layout jumps; no horizontal page scroll at 375px width; long names truncate with ellipsis.
- Test in **both light and dark** mode.

## Security rules (do not weaken)
- **CSP** (meta tag in `index.html`, right after `<meta charset>`): `default-src 'self'; script-src 'self'; connect-src 'self'
  https://api.anthropic.com; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; object-src 'none';
  base-uri 'self'; form-action 'none'; manifest-src 'self'; worker-src 'self'` + `<meta name="referrer" content="no-referrer">`.
  So: no inline `<script>`, no inline event-handler attributes, no `eval`/`new Function`/`setTimeout(string)`, no external
  resources (fonts, CDNs, images). Inline `style` attributes/`<style>` are allowed. CSP violations show up as console errors.
- **DOM**: build UI with `h()`; data is always a child (text node). `h()` has no `html` attribute any more, accepts `on*`
  only as functions and drops `javascript:`/`data:` URLs. Never put stored or pasted text into `innerHTML`/SVG strings
  (only constant icon paths and numbers may go there).
- **Links**: external links/`window.open` always with `noopener,noreferrer` (`h('a', { target: '_blank' })` enforces rel).
- **Backups**: every import goes through `sanitizeBackup()` in `js/backup.js` (called by `store.importAll`): whitelist of
  collections, meta keys and fields, strict types, size caps; broken rows reject the whole file with a German message.
  **If you add a new stored field or meta key, add it to the schema in `js/backup.js`** – otherwise it is dropped on import
  (the e2e test checks that export → sanitize is lossless).
- **API key**: only in `settings.apiKey`; never exported (`exportAll`), never taken from a backup, never logged (use
  `logAiError`), only sent to `https://api.anthropic.com` (fixed `baseURL` in `js/ai.js`).
- **e2e helpers**: evaluate strings, not `new Function`, inside the page (CSP has no `'unsafe-eval'`).

## Testing (mandatory before you report)
- `node /home/user/kraftlog-dev/shot.mjs --out <dir> [--seed|--fresh] [--dark] [--steps your-steps.mjs] '#/route' ...`
  makes 390×844 screenshots and prints all console errors (exit 1 on errors). `--seed` loads realistic demo data
  (`seed.mjs`: profile, active 4-day plan, ~6 weeks of workouts, bodyweight, food log). Write your steps file in your own
  scratch folder `/tmp/claude-0/s/388964420771/scratchpad/<area>/` to click through flows (page is Playwright `Page`).
- Look at your screenshots with the Read tool and fix anything ugly, misaligned, clipped or unclear. Test light + dark,
  empty (`--fresh` then set `onboarded`) and seeded states.
- Zero console errors. `node --check` every JS file you wrote.
- Full end-to-end journey (empty DB → onboarding → Claude trainer A/B → workout → stats → nutrition → backup/clear/import →
  offline plan generator, plus a sw.js ASSETS check): `node /home/user/kraftlog-dev/e2e.mjs [--dark]`
  (exit 1 on any failed assertion, console error, failed request or missing ASSETS entry; screenshots in
  `/tmp/claude-0/s/388964420771/scratchpad/e2e/<light|dark>/`).
