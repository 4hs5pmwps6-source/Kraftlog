// Tab „Pläne“: Übersicht, Plan-Detail, Editor. Delegiert #/plans/coach → coach.js
// und #/plans/generator → plan-generator.js.
//
// Routen:
//   #/plans              Übersicht (Claude-Trainer, aktiver Plan, weitere Pläne, Plan erstellen)
//   #/plans/<id>         Detail mit Tagen, „Starten“ je Tag, Aktionen
//   #/plans/<id>/edit    Editor (bestehender Plan)
//   #/plans/new          Editor (neuer Plan)

import {
  h, icon, mount, header, iconButton, section, emptyState, navigate, sheet, confirmDialog,
  actionSheet, toast, stepper, toggle, unlockAudio,
} from '../ui.js';
import { store } from '../store.js';
import { getActivePlan, setActivePlan, plansSorted, nextPlanDay, savePlan } from '../plan-utils.js';
import { getExercise, MUSCLES, MUSCLE_COLORS, EQUIPMENT } from '../data/exercises.js';
import { pickExercises } from '../exercise-picker.js';
import { workoutsSorted } from '../history.js';
import { deepClone, uid, formatDuration, formatRelativeDay } from '../util.js';
import * as generator from './plan-generator.js';
import {
  xicon, exerciseMeta, planDuration, planCounts, plural,
  sourceInfo, volumeBars, dayCard, defaultExerciseParams,
} from './plan-generator.js';

export function render(root, ctx) {
  const [a, b] = ctx.parts;
  if (a === 'coach') return renderCoach(root, ctx);
  if (a === 'generator') return generator.render(root, ctx);
  if (a === 'new') return renderEditor(root, ctx, null);
  if (a && b === 'edit') return renderEditor(root, ctx, a);
  if (a) return renderDetail(root, ctx, a);
  return renderOverview(root, ctx);
}

// ---------------------------------------------------------------------------
// Claude-Trainer (coach.js) – dynamisch geladen, damit ein Fehler dort den Pläne-Tab nicht lahmlegt.
// ---------------------------------------------------------------------------

function renderCoach(root, ctx) {
  let cleanup = null;
  let disposed = false;
  import('./coach.js').then((mod) => {
    if (disposed) return;
    const result = mod.render(root, ctx);
    cleanup = typeof result === 'function' ? result : null;
  }).catch((err) => {
    console.error(err);
    if (disposed) return;
    mount(root,
      header({ title: 'Claude-Trainer', back: '#/plans', backLabel: 'Pläne' }),
      h('div.error-box', 'Der Claude-Trainer konnte nicht geladen werden. Bitte starte die App neu.'));
  });
  return () => {
    disposed = true;
    if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } }
  };
}

// ---------------------------------------------------------------------------
// Gemeinsame Aktionen
// ---------------------------------------------------------------------------

async function startDay(plan, day) {
  if (!day || !day.exercises || !day.exercises.length) {
    toast('Dieser Tag hat noch keine Übungen.', { type: 'error' });
    return;
  }
  unlockAudio(); // iOS: Ton für den Pausentimer freischalten (muss im Tap passieren)
  try {
    const { startWorkout } = await import('./training.js');
    await startWorkout({
      name: day.name,
      planId: plan.id,
      dayId: day.id,
      exercises: day.exercises.map(({ exerciseId, sets, repsMin, repsMax, restSec, note }) => ({ exerciseId, sets, repsMin, repsMax, restSec, note })),
    });
  } catch (err) {
    console.error(err);
    toast('Das Training konnte nicht gestartet werden.', { type: 'error' });
  }
}

function activatePlan(plan) {
  setActivePlan(plan.id);
  toast(`„${plan.name}“ ist jetzt dein aktiver Plan`, { type: 'success' });
}

function duplicatePlan(plan) {
  const copy = deepClone(plan);
  delete copy.id; delete copy.createdAt; delete copy.updatedAt;
  copy.name = `${plan.name} (Kopie)`.slice(0, 80);
  copy.days = (copy.days || []).map((d) => ({ ...d, id: null, exercises: (d.exercises || []).map((e) => ({ ...e, id: null })) }));
  const saved = savePlan(copy);
  toast('Plan dupliziert', { type: 'success' });
  return saved;
}

async function deletePlan(plan, { onDeleted } = {}) {
  const ok = await confirmDialog({
    title: 'Plan löschen?',
    text: `„${plan.name}“ wird gelöscht. Deine bisherigen Trainings bleiben erhalten.`,
    confirmLabel: 'Löschen',
    danger: true,
  });
  if (!ok) return false;
  const backup = deepClone(store.get('plans', plan.id) || plan);
  const wasActive = store.getMeta('activePlanId') === plan.id;
  onDeleted && onDeleted();
  store.remove('plans', plan.id);
  if (wasActive) setActivePlan(null);
  toast('Plan gelöscht', {
    action: {
      label: 'Rückgängig',
      onclick: () => {
        store.put('plans', backup);
        if (wasActive) setActivePlan(backup.id);
        toast('Plan wiederhergestellt', { type: 'success' });
      },
    },
  });
  return true;
}

function newPlanMenu() {
  actionSheet({
    title: 'Neuer Plan',
    options: [
      { label: 'Mit dem Claude-Trainer', value: 'coach', icon: 'sparkles' },
      { label: 'Plan-Assistent (offline)', value: 'generator', icon: 'bolt' },
      { label: 'Eigenen Plan erstellen', value: 'new', icon: 'edit' },
    ],
  }).then((v) => { if (v) navigate('#/plans/' + v); });
}

function lastTrainedInfo(plan) {
  const w = workoutsSorted().find((x) => x.planId === plan.id);
  return w ? { when: formatRelativeDay(w.startedAt), name: w.name } : null;
}

// ---------------------------------------------------------------------------
// Übersicht
// ---------------------------------------------------------------------------

function renderOverview(root) {
  const draw = () => {
    const plans = plansSorted();
    const active = getActivePlan();
    const others = plans.filter((p) => !active || p.id !== active.id);
    mount(root,
      header({ title: 'Pläne', actions: [iconButton('plus', { label: 'Neuer Plan', onclick: newPlanMenu })] }),
      heroCard(),
      active ? section('Aktiver Plan', activeCard(active)) : null,
      !active && plans.length ? h('div.info-box.pl-noactive', icon('info', { size: 20 }),
        h('span', 'Du hast noch keinen aktiven Plan. Öffne einen Plan und tippe auf „Als aktiven Plan setzen“ – dann schlägt dir der Training-Tab immer das nächste Training vor.')) : null,
      others.length ? section(active ? 'Weitere Pläne' : 'Deine Pläne', h('div.list-group', others.map(planRow))) : null,
      !plans.length ? h('div.card.pl-empty', emptyState({
        icon: 'list',
        title: 'Noch kein Trainingsplan',
        text: 'Mit einem Plan weißt du im Studio immer, was als Nächstes dran ist. Lass dir einen erstellen oder stell ihn selbst zusammen.',
      })) : null,
      section(plans.length ? 'Neuen Plan erstellen' : 'So legst du los', createTiles()),
    );
  };
  draw();
  const offs = [store.on('plans', draw), store.on('meta:activePlanId', draw), store.on('workouts', draw), store.on('*', (d) => {
    if (d && (d.type === 'import' || d.type === 'clear')) draw();
  })];
  return () => offs.forEach((off) => off());
}

function heroCard() {
  const go = () => navigate('#/plans/coach');
  return h('div.hero-card.ai.pl-hero', { role: 'link', tabindex: '0', onclick: go, onkeydown: (e) => { if (e.key === 'Enter') go(); } },
    h('span.pl-hero-glow'),
    icon('sparkles', { size: 120, stroke: 1.2, cls: 'pl-hero-deco' }),
    h('div.pl-hero-top',
      h('span.pl-hero-icon', icon('sparkles', { size: 24, stroke: 2.1 })),
      h('span.pl-hero-kicker', 'Persönlich für dich')),
    h('h2.pl-hero-title', 'Claude-Trainer'),
    h('p.pl-hero-text', 'Lass dir einen Plan individuell zuschneiden – passend zu Ziel, Zeit, Beschwerden und deinen bisherigen Leistungen.'),
    h('div.pl-hero-pills',
      h('span.pl-hero-pill', icon('check', { size: 13, stroke: 3 }), 'Ohne API-Schlüssel'),
      h('span.pl-hero-pill', icon('check', { size: 13, stroke: 3 }), 'Nutzt deine Daten')),
    h('button.btn.btn-block.pl-hero-btn', { type: 'button', onclick: (e) => { e.stopPropagation(); go(); } },
      'Plan mit Claude erstellen', icon('chevronRight', { size: 18, stroke: 2.4 })),
  );
}

function activeCard(plan) {
  const counts = planCounts(plan);
  const src = sourceInfo(plan);
  const next = nextPlanDay(plan);
  const last = lastTrainedInfo(plan);
  const open = () => navigate('#/plans/' + encodeURIComponent(plan.id));
  return h('div.card.pl-active', { role: 'link', tabindex: '0', onclick: open, onkeydown: (e) => { if (e.key === 'Enter') open(); } },
    h('div.pl-active-top',
      h('span.badge.success.pl-badge-live', h('span.pl-live-dot'), 'Aktiv'),
      h('span.badge' + (src.badge ? '.' + src.badge : ''), src.label),
      h('span.spacer'),
      icon('chevronRight', { size: 18, cls: 'pl-active-chev' })),
    h('h3.pl-active-name', plan.name),
    plan.description ? h('p.pl-active-desc', plan.description) : null,
    h('div.pl-active-stats',
      miniStat(String(counts.days), counts.days === 1 ? 'Tag' : 'Tage'),
      miniStat(String(counts.exercises), counts.exercises === 1 ? 'Übung' : 'Übungen'),
      miniStat(counts.exercises ? `~${planDuration(plan)}` : '–', 'Min.')),
    plan.days.length ? h('div.pl-daystrip', plan.days.map((d, i) =>
      h('span.pl-daychip' + (next && next.index === i ? '.next' : ''), d.name || `Tag ${i + 1}`))) : null,
    next && next.day.exercises.length ? h('div.pl-active-next',
      h('div.pl-active-next-text',
        h('span.pl-next-label', 'Als Nächstes'),
        h('span.pl-next-name', next.day.name),
        last ? h('span.pl-next-last', `Zuletzt trainiert: ${last.when}`) : null),
      h('button.btn.btn-primary.btn-small.pl-next-btn', {
        type: 'button',
        onclick: (e) => { e.stopPropagation(); startDay(plan, next.day); },
      }, icon('play', { size: 13 }), 'Starten')) : null,
  );
}

function miniStat(value, label) {
  return h('div.pl-ministat', h('strong', value), h('span', label));
}

function planRow(plan) {
  const src = sourceInfo(plan);
  const counts = planCounts(plan);
  const sub = [plural(counts.days, 'Tag', 'Tage'), plural(counts.exercises, 'Übung', 'Übungen'), src.label].join(' · ');
  return h('button.list-row.pl-planrow', { type: 'button', onclick: () => navigate('#/plans/' + encodeURIComponent(plan.id)) },
    h('span.list-row-icon.pl-planrow-icon', { style: `--icon-bg:${src.bg}` }, icon(src.icon, { size: 18, stroke: 2.2 })),
    h('span.list-row-main',
      h('span.list-row-title', plan.name),
      h('span.list-row-subtitle', sub)),
    icon('chevronRight', { size: 18, cls: 'list-row-chevron' }));
}

function createTiles() {
  return h('div.grid-2.pl-create',
    h('button.pl-create-tile', { type: 'button', onclick: () => navigate('#/plans/generator') },
      h('span.pl-create-icon', { style: '--tile:var(--accent-gradient)' }, icon('bolt', { size: 22, stroke: 2.2 })),
      h('strong', 'Plan-Assistent'),
      h('span', '5 Fragen, fertiger Plan – auch offline')),
    h('button.pl-create-tile', { type: 'button', onclick: () => navigate('#/plans/new') },
      h('span.pl-create-icon', { style: '--tile:linear-gradient(135deg, #4aa3ff 0%, #0a6cff 100%)' }, icon('edit', { size: 21, stroke: 2.2 })),
      h('strong', 'Eigener Plan'),
      h('span', 'Tage und Übungen selbst zusammenstellen')),
  );
}

// ---------------------------------------------------------------------------
// Detail
// ---------------------------------------------------------------------------

function renderDetail(root, ctx, id) {
  let leaving = false;
  const draw = () => {
    if (leaving) return;
    const plan = store.get('plans', id);
    if (!plan) {
      mount(root,
        header({ back: '#/plans', backLabel: 'Pläne' }),
        emptyState({
          icon: 'list', title: 'Plan nicht gefunden', text: 'Dieser Plan wurde gelöscht oder existiert nicht mehr.',
          action: h('button.btn.btn-primary', { type: 'button', onclick: () => navigate('#/plans') }, 'Zu den Plänen'),
        }));
      return;
    }
    const isActive = store.getMeta('activePlanId') === plan.id;
    const src = sourceInfo(plan);
    const counts = planCounts(plan);
    const next = isActive ? nextPlanDay(plan) : null;
    const edit = () => navigate(`#/plans/${encodeURIComponent(plan.id)}/edit`);

    const menu = async () => {
      const v = await actionSheet({
        title: plan.name,
        options: [
          { label: 'Bearbeiten', value: 'edit', icon: 'edit' },
          { label: 'Duplizieren', value: 'dup', icon: 'copy' },
          isActive ? { label: 'Nicht mehr aktiv', value: 'deactivate', icon: 'x' } : { label: 'Als aktiven Plan setzen', value: 'activate', icon: 'check' },
          { label: 'Plan löschen', value: 'delete', icon: 'trash', danger: true },
        ],
      });
      if (v === 'edit') edit();
      else if (v === 'dup') doDuplicate();
      else if (v === 'activate') activatePlan(plan);
      else if (v === 'deactivate') { setActivePlan(null); toast('Kein aktiver Plan mehr'); }
      else if (v === 'delete') doDelete();
    };
    const doDuplicate = () => { const copy = duplicatePlan(plan); navigate('#/plans/' + encodeURIComponent(copy.id)); };
    const doDelete = () => deletePlan(plan, { onDeleted: () => { leaving = true; navigate('#/plans', { replace: true }); } });

    mount(root,
      header({
        title: plan.name, back: '#/plans', backLabel: 'Pläne',
        actions: [iconButton('edit', { label: 'Bearbeiten', onclick: edit }), iconButton('more', { label: 'Weitere Aktionen', onclick: menu })],
      }),
      h('div.pl-detail-badges',
        isActive ? h('span.badge.success.pl-badge-live', h('span.pl-live-dot'), 'Aktiver Plan') : null,
        h('span.badge' + (src.badge ? '.' + src.badge : ''), src.label)),
      plan.description ? h('p.pl-detail-desc', plan.description) : null,
      h('div.grid-3.pl-detail-stats',
        statTile('calendar', 'Tage', String(counts.days)),
        statTile('dumbbell', 'Übungen', String(counts.exercises)),
        statTile('clock', 'Ø Dauer', counts.exercises ? `~${planDuration(plan)}` : '–', counts.exercises ? 'Min.' : '')),
      !isActive ? h('button.btn.btn-tinted.btn-block.pl-activate', { type: 'button', onclick: () => activatePlan(plan) },
        icon('check', { size: 20, stroke: 2.6 }), 'Als aktiven Plan setzen') : null,

      section('Trainingstage',
        plan.days.length
          ? h('div.stack.pl-days', plan.days.map((d, i) => dayCard(d, i, { onStart: (day) => startDay(plan, day), isNext: !!next && next.index === i })))
          : h('div.card', emptyState({
              icon: 'calendar', title: 'Noch keine Trainingstage', text: 'Füge im Editor Tage und Übungen hinzu.',
              action: h('button.btn.btn-primary', { type: 'button', onclick: edit }, 'Plan bearbeiten'),
            }))),

      plan.progression ? section('Progression', textCard('target', plan.progression)) : null,
      plan.notes ? section('Hinweise', textCard('info', plan.notes)) : null,
      counts.exercises ? section('Wochenvolumen', volumeBars(plan)) : null,

      h('div.list-group.pl-detail-actions',
        actionRow('edit', 'Plan bearbeiten', edit, '#0a84ff'),
        actionRow('copy', 'Duplizieren', doDuplicate, '#8e8e93'),
        actionRow('trash', 'Plan löschen', doDelete, 'var(--danger)', true)),
      plan.createdAt ? h('p.caption.center.pl-detail-foot', `Erstellt ${dayText(plan.createdAt)}${plan.updatedAt && plan.updatedAt - plan.createdAt > 60000 ? ` · zuletzt geändert ${dayText(plan.updatedAt)}` : ''}`) : null,
    );
  };
  draw();
  const offs = [store.on('plans', draw), store.on('meta:activePlanId', draw), store.on('workouts', draw)];
  return () => offs.forEach((off) => off());
}

/** „heute“, „gestern“ bzw. „am Mo., 3. Nov.“ für Fließtext. */
function dayText(ts) {
  const t = formatRelativeDay(ts);
  return ['Heute', 'Gestern', 'Morgen'].includes(t) ? t.toLowerCase() : `am ${t}`;
}

function statTile(ic, label, value, unit) {
  return h('div.stat-tile',
    h('span.stat-label', icon(ic, { size: 14, stroke: 2.2 }), label),
    h('span.stat-value', value, unit ? h('span.stat-unit', unit) : null));
}

function textCard(ic, text) {
  return h('div.card.pl-textcard.pl-textcard-icon',
    h('span.pl-textcard-ic', icon(ic, { size: 18 })),
    h('div', String(text).split(/\n+/).filter(Boolean).map((line) => h('p', line))));
}

function actionRow(ic, label, onclick, color, danger = false) {
  return h('button.list-row' + (danger ? '.danger' : ''), { type: 'button', onclick },
    h('span.list-row-icon', { style: `--icon-bg:${color}` }, icon(ic, { size: 17, stroke: 2.2 })),
    h('span.list-row-main', h('span.list-row-title', label)),
    danger ? null : icon('chevronRight', { size: 18, cls: 'list-row-chevron' }));
}

// ---------------------------------------------------------------------------
// Editor
// ---------------------------------------------------------------------------

// Ungespeicherte Änderungen überleben einen unbeabsichtigten Routenwechsel (z. B. Tipp aufs Trainings-Banner).
let editorStash = null;

const REP_PRESETS = [[3, 5], [5, 8], [6, 8], [8, 10], [8, 12], [10, 15], [12, 20]];
const TIME_PRESETS = [[20, 30], [30, 45], [30, 60], [45, 60], [60, 90]]; // Halteübungen, Sekunden
const REST_PRESETS = [60, 90, 120, 150, 180];

function snapshot(state) {
  return JSON.stringify({ name: state.name || '', description: state.description || '', days: state.days });
}

function renderEditor(root, ctx, id) {
  ctx.setTabbarHidden(true);
  const existing = id ? store.get('plans', id) : null;
  if (id && !existing) {
    mount(root,
      header({ back: '#/plans', backLabel: 'Pläne' }),
      emptyState({ icon: 'list', title: 'Plan nicht gefunden', text: 'Dieser Plan wurde gelöscht oder existiert nicht mehr.',
        action: h('button.btn.btn-primary', { type: 'button', onclick: () => navigate('#/plans') }, 'Zu den Plänen') }));
    return null;
  }
  const key = id || 'new';
  let state, initial, restored = false;
  if (editorStash && editorStash.key === key) {
    ({ state, initial } = editorStash);
    restored = true;
  } else {
    state = existing
      ? deepClone(existing)
      : { name: '', description: '', source: 'manual', days: [{ id: uid('day_'), name: 'Tag 1', exercises: [] }] };
    state.days = (state.days || []).map((d) => ({ ...d, exercises: (d.exercises || []).map((e) => ({ ...e, id: e.id || uid('pe_') })) }));
    initial = snapshot(state);
  }
  editorStash = null;
  let activate = !getActivePlan();
  let reorderDay = null;
  let finished = false; // gespeichert oder bewusst verworfen
  const goal = store.profile().goal;
  const isDirty = () => !finished && snapshot(state) !== initial;
  // Rückgängig-Toasts des Editors beim Verlassen schließen (sie beziehen sich nur auf den Entwurf).
  const localToasts = [];
  const etoast = (msg, opts) => { const dismiss = toast(msg, opts); localToasts.push(dismiss); return dismiss; };

  const backTarget = id ? `#/plans/${encodeURIComponent(id)}` : '#/plans';
  async function leave() {
    if (isDirty()) {
      const ok = await confirmDialog({
        title: 'Änderungen verwerfen?',
        text: 'Du hast ungespeicherte Änderungen. Wenn du jetzt zurückgehst, gehen sie verloren.',
        confirmLabel: 'Verwerfen',
        cancelLabel: 'Abbrechen',
        danger: true,
      });
      if (!ok) return;
    }
    finished = true;
    navigate(backTarget, { replace: true });
  }

  async function save() {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    if (!state.days.length) { toast('Füge mindestens einen Trainingstag hinzu.', { type: 'error' }); return; }
    const total = state.days.reduce((a, d) => a + d.exercises.length, 0);
    if (!total) { toast('Füge mindestens eine Übung hinzu.', { type: 'error' }); return; }
    const empty = state.days.filter((d) => !d.exercises.length);
    if (empty.length) {
      const names = empty.map((d, i) => `„${(d.name || '').trim() || `Tag ${state.days.indexOf(d) + 1}`}“`).join(', ');
      const ok = await confirmDialog({
        title: empty.length === 1 ? 'Ein Tag ist noch leer' : 'Einige Tage sind noch leer',
        text: `${names} ${empty.length === 1 ? 'hat' : 'haben'} noch keine Übungen. Trotzdem speichern?`,
        confirmLabel: 'Speichern',
        cancelLabel: 'Zurück',
      });
      if (!ok) return;
    }
    let name = (state.name || '').trim();
    if (!name) {
      const names = new Set(store.all('plans').map((p) => p.name));
      name = 'Mein Plan';
      for (let n = 2; names.has(name); n++) name = `Mein Plan ${n}`;
    }
    const saved = savePlan({ ...state, name, description: (state.description || '').trim() }, { activate: !id && activate });
    finished = true;
    toast(id ? 'Änderungen gespeichert' : (!id && activate ? 'Plan erstellt und aktiviert' : 'Plan erstellt'), { type: 'success' });
    navigate(`#/plans/${encodeURIComponent(saved.id)}`, { replace: true });
  }

  // ----- Kopf & Stammdaten (werden nicht neu gezeichnet, damit Eingaben/Fokus erhalten bleiben)
  const nameInput = h('input.input', {
    type: 'text', value: state.name || '', placeholder: 'z. B. Ganzkörper 3×', maxlength: 80, enterkeyhint: 'done', autocomplete: 'off',
    oninput: (e) => { state.name = e.target.value; },
    onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); },
  });
  const descInput = h('textarea.input.pl-ed-desc', {
    rows: 2, placeholder: 'Optional: Ziel, Fokus, Hinweise …', maxlength: 400,
    oninput: (e) => { state.description = e.target.value; },
  });
  descInput.value = state.description || '';
  const autosize = () => { descInput.style.height = 'auto'; descInput.style.height = `${Math.min(220, descInput.scrollHeight + 2)}px`; };
  descInput.addEventListener('input', autosize);

  const daysWrap = h('div.pl-ed-days');

  function renderDays() {
    if (!state.days.length) {
      mount(daysWrap, h('div.card.pl-ed-nodays', emptyState({
        icon: 'calendar', title: 'Noch keine Trainingstage', text: 'Ein Plan besteht aus Trainingstagen, z. B. „Oberkörper“ und „Unterkörper“.',
      })));
      return;
    }
    mount(daysWrap, state.days.map((d, i) => editorDayCard(d, i)));
  }

  function editorDayCard(day, i) {
    const nameEl = h('input.pl-ed-dayname', {
      type: 'text', value: day.name || '', placeholder: `Tag ${i + 1}`, maxlength: 60, enterkeyhint: 'done', autocomplete: 'off',
      'aria-label': `Name von Tag ${i + 1}`,
      oninput: (e) => { day.name = e.target.value; },
      onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); },
    });
    const reordering = reorderDay === day.id;
    return h('section.card.pl-ed-day', { dataset: { dayId: day.id } },
      h('div.pl-ed-dayhead',
        h('span.pl-daynum', String(i + 1)),
        h('label.pl-ed-dayname-wrap', nameEl, icon('edit', { size: 15, cls: 'pl-ed-dayname-ic' })),
        iconButton('more', { label: `Aktionen für ${day.name || `Tag ${i + 1}`}`, onclick: () => dayMenu(day, i, nameEl) })),
      reordering ? h('div.pl-ed-reorder-bar',
        h('span', 'Reihenfolge ändern'),
        h('button.btn.btn-small.btn-primary', { type: 'button', onclick: () => { reorderDay = null; renderDays(); } }, 'Fertig')) : null,
      day.exercises.length
        ? h('div.pl-ed-exlist', day.exercises.map((pe, j) => editorExRow(day, pe, j, reordering)))
        : h('p.pl-ed-empty', 'Noch keine Übungen – füge die erste hinzu.'),
      !reordering ? h('button.pl-ed-addex', { type: 'button', onclick: () => addExercises(day) },
        icon('plus', { size: 18, stroke: 2.4 }), 'Übung hinzufügen') : null,
    );
  }

  function editorExRow(day, pe, j, reordering) {
    const ex = getExercise(pe.exerciseId);
    const dot = h('span.pl-ed-dot', { style: `background:${MUSCLE_COLORS[ex.muscle] || 'var(--accent)'}` }, ex.name.slice(0, 1));
    const main = h('span.pl-ed-exmain',
      h('span.pl-ed-exname', ex.name),
      h('span.pl-ed-exmeta', exerciseMeta(pe)),
      pe.note ? h('span.pl-ed-exnote', pe.note) : null);
    if (reordering) {
      return h('div.pl-ed-ex.reorder', dot, main,
        h('span.pl-ed-moves',
          h('button.pl-ed-move', { type: 'button', 'aria-label': 'Nach oben', disabled: j === 0, onclick: () => { moveItem(day.exercises, j, -1); renderDays(); } }, xicon('arrowUp', { size: 18, stroke: 2.4 })),
          h('button.pl-ed-move', { type: 'button', 'aria-label': 'Nach unten', disabled: j === day.exercises.length - 1, onclick: () => { moveItem(day.exercises, j, 1); renderDays(); } }, xicon('arrowDown', { size: 18, stroke: 2.4 }))));
    }
    return h('button.pl-ed-ex', { type: 'button', onclick: () => exerciseSheet(day, pe) },
      dot, main, icon('chevronRight', { size: 18, cls: 'pl-ed-chev' }));
  }

  function moveItem(arr, idx, dir) {
    const to = idx + dir;
    if (to < 0 || to >= arr.length) return false;
    const [x] = arr.splice(idx, 1);
    arr.splice(to, 0, x);
    return true;
  }

  async function addExercises(day) {
    const ids = await pickExercises({ multiple: true, title: `Übungen für „${(day.name || '').trim() || 'diesen Tag'}“` });
    if (!ids.length) return;
    for (const exId of ids) day.exercises.push({ id: uid('pe_'), exerciseId: exId, ...defaultExerciseParams(exId, goal) });
    renderDays();
    flashLast(day, ids.length);
  }

  function flashLast(day, n) {
    const card = daysWrap.querySelector(`[data-day-id="${CSS.escape(day.id)}"]`);
    if (!card) return;
    const rows = card.querySelectorAll('.pl-ed-ex');
    for (let k = Math.max(0, rows.length - n); k < rows.length; k++) rows[k].classList.add('pl-flash');
  }

  async function dayMenu(day, i, nameEl) {
    const opts = [{ label: 'Umbenennen', value: 'rename', icon: 'edit' }];
    if (day.exercises.length > 1) opts.push({ label: 'Übungen sortieren', value: 'reorder', icon: 'list' });
    if (i > 0) opts.push({ label: 'Tag nach oben', value: 'up', icon: 'chevronUp' });
    if (i < state.days.length - 1) opts.push({ label: 'Tag nach unten', value: 'down', icon: 'chevronDown' });
    opts.push({ label: 'Tag duplizieren', value: 'dup', icon: 'copy' });
    opts.push({ label: 'Tag löschen', value: 'delete', icon: 'trash', danger: true });
    const v = await actionSheet({ title: (day.name || '').trim() || `Tag ${i + 1}`, options: opts });
    if (v === 'rename') { setTimeout(() => { nameEl.focus(); nameEl.select(); }, 50); }
    else if (v === 'reorder') { reorderDay = day.id; renderDays(); }
    else if (v === 'up' || v === 'down') { moveItem(state.days, i, v === 'up' ? -1 : 1); renderDays(); }
    else if (v === 'dup') {
      const copy = deepClone(day);
      copy.id = uid('day_');
      copy.name = `${(day.name || '').trim() || `Tag ${i + 1}`} (Kopie)`.slice(0, 60);
      copy.exercises = copy.exercises.map((e) => ({ ...e, id: uid('pe_') }));
      state.days.splice(i + 1, 0, copy);
      renderDays();
      etoast('Tag dupliziert');
    } else if (v === 'delete') {
      if (day.exercises.length) {
        const ok = await confirmDialog({
          title: 'Tag löschen?',
          text: `„${(day.name || '').trim() || `Tag ${i + 1}`}“ mit ${plural(day.exercises.length, 'Übung', 'Übungen')} wird aus dem Plan entfernt.`,
          confirmLabel: 'Löschen', danger: true,
        });
        if (!ok) return;
      }
      const idx = state.days.indexOf(day);
      if (idx < 0) return;
      state.days.splice(idx, 1);
      if (reorderDay === day.id) reorderDay = null;
      renderDays();
      etoast('Tag gelöscht', { action: { label: 'Rückgängig', onclick: () => { state.days.splice(Math.min(idx, state.days.length), 0, day); renderDays(); } } });
    }
  }

  function addDay() {
    const n = state.days.length + 1;
    const day = { id: uid('day_'), name: `Tag ${n}`, exercises: [] };
    state.days.push(day);
    renderDays();
    const card = daysWrap.querySelector(`[data-day-id="${CSS.escape(day.id)}"]`);
    if (card) {
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      card.classList.add('pl-flash-card');
    }
  }

  // ----- Übungs-Sheet (Sätze, Wiederholungen, Pause, Notiz, Reihenfolge)
  function exerciseSheet(day, pe) {
    const ex = getExercise(pe.exerciseId);
    const before = JSON.stringify(pe);
    let action = null;

    // Halteübungen (Plank …): repsMin/repsMax sind Sekunden.
    const timed = !!ex.timed;
    const repWord = timed ? 'Sekunden' : 'Wiederholungen';
    const repMax = timed ? 600 : 100;
    const repStep = timed ? 5 : 1;
    const presets = timed ? TIME_PRESETS : REP_PRESETS;
    const setsSt = stepper({ value: pe.sets, step: 1, min: 1, max: 12, digits: 0, label: 'Sätze', onchange: (v) => { if (v != null) pe.sets = v; } });
    const minSt = stepper({ value: pe.repsMin, step: repStep, min: 1, max: repMax, digits: 0, compact: true, label: `${repWord} von`,
      onchange: (v) => { if (v == null) return; pe.repsMin = v; if (pe.repsMax < v) { pe.repsMax = v; maxSt.setValue(v); } syncRepChips(); } });
    const maxSt = stepper({ value: pe.repsMax, step: repStep, min: 1, max: repMax, digits: 0, compact: true, label: `${repWord} bis`,
      onchange: (v) => { if (v == null) return; pe.repsMax = v; if (pe.repsMin > v) { pe.repsMin = v; minSt.setValue(v); } syncRepChips(); } });
    const restHint = h('span.pl-sheet-hint');
    const restSt = stepper({ value: pe.restSec, step: 15, min: 15, max: 600, digits: 0, unit: 'Sek.', label: 'Pause in Sekunden',
      onchange: (v) => { if (v == null) return; pe.restSec = v; syncRest(); } });

    const repChips = h('div.chips.pl-sheet-chips');
    const syncRepChips = () => mount(repChips, presets.map(([a, b]) => h('button.chip' + (pe.repsMin === a && pe.repsMax === b ? '.active' : ''), {
      type: 'button', onclick: () => { pe.repsMin = a; pe.repsMax = b; minSt.setValue(a); maxSt.setValue(b); syncRepChips(); },
    }, timed ? `${a}–${b} s` : `${a}–${b}`)));
    const restChips = h('div.chips.pl-sheet-chips');
    const syncRest = () => {
      restHint.textContent = `= ${formatDuration(pe.restSec)} Min.`;
      mount(restChips, REST_PRESETS.map((sec) => h('button.chip' + (pe.restSec === sec ? '.active' : ''), {
        type: 'button', onclick: () => { pe.restSec = sec; restSt.setValue(sec); syncRest(); },
      }, formatDuration(sec))));
    };
    syncRepChips(); syncRest();

    const noteInput = h('input.input', {
      type: 'text', value: pe.note || '', placeholder: 'z. B. pro Seite, langsam ablassen', maxlength: 140, enterkeyhint: 'done',
      oninput: (e) => { pe.note = e.target.value; },
      onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); },
    });

    const idx = day.exercises.indexOf(pe);
    const tool = (ic, label, value, { danger = false, disabled = false } = {}) => h('button.pl-sheet-tool' + (danger ? '.danger' : ''), {
      type: 'button', disabled, onclick: () => { action = value; s.close(); },
    }, ic, h('span', label));

    const s = sheet({
      title: ex.name,
      content: h('div.pl-exsheet',
        h('p.pl-exsheet-meta',
          h('span.pl-exsheet-dot', { style: `background:${MUSCLE_COLORS[ex.muscle] || 'var(--accent)'}` }),
          `${MUSCLES[ex.muscle] || ''} · ${EQUIPMENT[ex.equipment] || ''}`),
        h('div.pl-sheet-field', h('span.field-label', 'Sätze'), setsSt),
        h('div.pl-sheet-field',
          h('span.field-label', repWord),
          h('div.pl-reps',
            h('div.pl-reps-col', h('span.pl-reps-lab', 'von'), minSt),
            h('span.pl-reps-dash', '–'),
            h('div.pl-reps-col', h('span.pl-reps-lab', 'bis'), maxSt)),
          repChips),
        h('div.pl-sheet-field',
          h('span.field-label.pl-label-row', 'Pause', restHint),
          restSt,
          restChips),
        h('label.pl-sheet-field', h('span.field-label', 'Notiz'), noteInput),
        h('div.pl-sheet-tools',
          tool(xicon('arrowUp', { size: 20, stroke: 2.2 }), 'Nach oben', 'up', { disabled: idx <= 0 }),
          tool(xicon('arrowDown', { size: 20, stroke: 2.2 }), 'Nach unten', 'down', { disabled: idx >= day.exercises.length - 1 }),
          tool(icon('repeat', { size: 20 }), 'Ersetzen', 'replace'),
          tool(icon('trash', { size: 20 }), 'Entfernen', 'remove', { danger: true })),
      ),
      actions: [h('button.btn.btn-primary', { type: 'button', onclick: () => s.close() }, 'Fertig')],
      onClose: () => onSheetClosed(),
    });

    async function onSheetClosed() {
      // Werte absichern (z. B. leeres Feld)
      pe.sets = Math.max(1, Math.round(Number(pe.sets) || 3));
      pe.repsMin = Math.max(1, Math.round(Number(pe.repsMin) || 8));
      pe.repsMax = Math.max(pe.repsMin, Math.round(Number(pe.repsMax) || pe.repsMin));
      pe.restSec = Math.max(15, Math.round(Number(pe.restSec) || 90));
      pe.note = (pe.note || '').trim();
      const i = day.exercises.indexOf(pe);
      if (action === 'up' || action === 'down') { moveItem(day.exercises, i, action === 'up' ? -1 : 1); }
      else if (action === 'remove') {
        day.exercises.splice(i, 1);
        etoast(`„${ex.name}“ entfernt`, { action: { label: 'Rückgängig', onclick: () => { day.exercises.splice(Math.min(i, day.exercises.length), 0, pe); renderDays(); } } });
      } else if (action === 'replace') {
        renderDays();
        const ids = await pickExercises({ multiple: false, title: 'Übung ersetzen' });
        if (ids && ids[0] && ids[0] !== pe.exerciseId) {
          pe.exerciseId = ids[0];
          etoast(`Ersetzt durch „${getExercise(ids[0]).name}“`);
        }
      }
      renderDays();
      if (!action && JSON.stringify(pe) !== before) {
        const card = daysWrap.querySelector(`[data-day-id="${CSS.escape(day.id)}"]`);
        const row = card && card.querySelectorAll('.pl-ed-ex')[day.exercises.indexOf(pe)];
        if (row) row.classList.add('pl-flash');
      }
    }
  }

  // ----- Grundgerüst
  const saveTop = h('button.btn.btn-primary.btn-small.pl-ed-savetop', { type: 'button', onclick: save }, 'Sichern');
  mount(root,
    header({ title: id ? 'Plan bearbeiten' : 'Neuer Plan', back: leave, backLabel: id ? 'Zurück' : 'Pläne', actions: [saveTop] }),
    restored ? h('div.info-box.pl-restored', icon('info', { size: 20 }),
      h('span.pl-restored-text', 'Deine ungespeicherten Änderungen sind noch da.'),
      h('button.btn.btn-plain.btn-small.pl-restored-btn', { type: 'button', onclick: () => { finished = true; ctx.refresh(); } }, 'Verwerfen')) : null,
    h('div.card.pl-ed-meta',
      h('label.field', h('span.field-label', 'Name'), nameInput),
      h('label.field', h('span.field-label', 'Beschreibung'), descInput)),
    !id ? h('div.list-group.mt-16',
      h('label.list-row.pl-toggle-row',
        h('span.list-row-icon', { style: '--icon-bg:var(--accent)' }, icon('dumbbell', { size: 18, stroke: 2.4 })),
        h('span.list-row-main',
          h('span.list-row-title', 'Als aktiven Plan setzen'),
          h('span.list-row-subtitle', 'Erscheint dann im Training-Tab')),
        toggle({ checked: activate, label: 'Als aktiven Plan setzen', onchange: (v) => { activate = v; } }))) : null,
    h('section.section',
      h('h2.section-title', 'Trainingstage'),
      daysWrap,
      h('button.pl-ed-addday', { type: 'button', onclick: addDay }, icon('plus', { size: 20, stroke: 2.4 }), 'Trainingstag hinzufügen')),
    h('p.caption.pl-ed-tip', 'Tipp: Tippe auf eine Übung, um Sätze, Wiederholungen und Pause anzupassen.'),
    h('button.btn.btn-primary.btn-large.btn-block.pl-ed-save', { type: 'button', onclick: save }, icon('check', { size: 20, stroke: 2.6 }), 'Plan speichern'),
  );
  renderDays();
  requestAnimationFrame(autosize);
  if (!id && !restored) setTimeout(() => { if (root.isConnected) nameInput.focus(); }, 350);

  const onBeforeUnload = (e) => { if (isDirty()) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', onBeforeUnload);
  return () => {
    window.removeEventListener('beforeunload', onBeforeUnload);
    localToasts.forEach((dismiss) => dismiss());
    if (isDirty()) editorStash = { key, state, initial };
  };
}
