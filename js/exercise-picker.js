// Gemeinsamer Übungs-Auswahldialog (Bottom-Sheet mit Suche, Muskelfilter, zuletzt genutzt,
// Mehrfachauswahl und "Eigene Übung anlegen"). Genutzt von Training und Plan-Editor.

import { h, icon, mount, sheet, toast, segmented, field, select } from './ui.js';
import { MUSCLES, MUSCLE_COLORS, EQUIPMENT, searchExercises, getExercise, createCustomExercise } from './data/exercises.js';
import { recentExerciseIds } from './history.js';

/**
 * Öffnet die Übungsauswahl.
 * @param {object} o
 * @param {boolean} [o.multiple=true]  Mehrfachauswahl
 * @param {string}  [o.title]
 * @param {string}  [o.confirmLabel]
 * @returns {Promise<string[]>} gewählte Übungs-IDs (leer bei Abbruch)
 */
export function pickExercises({ multiple = true, title = 'Übung hinzufügen', confirmLabel } = {}) {
  return new Promise((resolve) => {
    const selected = [];
    let query = '';
    let muscle = null;
    let result = [];

    const searchInput = h('input.input', { type: 'search', placeholder: 'Übung suchen', autocomplete: 'off', enterkeyhint: 'search' });
    const listEl = h('div.picker-list');
    const confirmBtn = h('button.btn.btn-primary.btn-block', { type: 'button', disabled: true, onclick: () => { result = [...selected]; s.close(); } });

    const chips = h('div.chips.scroll.picker-chips');
    const renderChips = () => mount(chips,
      h('button.chip' + (!muscle ? '.active' : ''), { type: 'button', onclick: () => { muscle = null; renderChips(); renderList(); } }, 'Alle'),
      Object.entries(MUSCLES).map(([k, label]) =>
        h('button.chip' + (muscle === k ? '.active' : ''), { type: 'button', onclick: () => { muscle = muscle === k ? null : k; renderChips(); renderList(); } }, label)));

    function updateConfirm() {
      confirmBtn.disabled = !selected.length;
      mount(confirmBtn, confirmLabel || (selected.length > 1 ? `${selected.length} Übungen hinzufügen` : selected.length ? '1 Übung hinzufügen' : 'Übung wählen'));
    }

    function row(ex) {
      const isSel = selected.includes(ex.id);
      return h('button.picker-row' + (isSel ? '.selected' : ''), {
        type: 'button',
        onclick: () => {
          if (!multiple) { result = [ex.id]; s.close(); return; }
          const i = selected.indexOf(ex.id);
          if (i >= 0) selected.splice(i, 1); else selected.push(ex.id);
          renderList(); updateConfirm();
        },
      },
        h('span.picker-dot', { style: `--dot:${MUSCLE_COLORS[ex.muscle] || 'var(--accent)'}` }, ex.name.slice(0, 1)),
        h('span.picker-main',
          h('span.picker-name', ex.name),
          h('span.picker-meta', `${MUSCLES[ex.muscle] || ''} · ${EQUIPMENT[ex.equipment] || ''}${ex.custom ? ' · Eigene' : ''}`)),
        multiple ? h('span.picker-check', isSel ? icon('check', { size: 16, stroke: 3 }) : null) : null,
      );
    }

    function renderList() {
      const results = searchExercises(query, { muscle });
      const parts = [];
      if (!query && !muscle) {
        const recent = recentExerciseIds(8).map(getExercise).filter((e) => !e.missing);
        if (recent.length) {
          parts.push(h('div.picker-heading', 'Zuletzt genutzt'), ...recent.map(row), h('div.picker-heading', 'Alle Übungen'));
        }
      }
      if (!results.length) {
        parts.push(h('div.picker-empty', h('p', `Keine Übung zu „${query}“ gefunden.`)));
      } else {
        parts.push(...results.map(row));
      }
      parts.push(h('button.picker-create', { type: 'button', onclick: createCustom }, icon('plus', { size: 18 }), h('span', query ? `„${query}“ als eigene Übung anlegen` : 'Eigene Übung anlegen')));
      mount(listEl, parts);
    }

    function createCustom() {
      let name = query;
      let m = muscle || 'brust';
      let eq = 'langhantel';
      const nameInput = h('input.input', { type: 'text', value: name, placeholder: 'z. B. Landmine Press', oninput: (e) => { name = e.target.value; } });
      const c = sheet({
        title: 'Eigene Übung',
        content: h('div',
          field('Name', nameInput),
          field('Muskelgruppe', select({ options: Object.entries(MUSCLES).map(([value, label]) => ({ value, label })), value: m, onchange: (v) => { m = v; } })),
          field('Gerät', select({ options: Object.entries(EQUIPMENT).map(([value, label]) => ({ value, label })), value: eq, onchange: (v) => { eq = v; } })),
        ),
        actions: [
          h('button.btn.btn-secondary', { type: 'button', onclick: () => c.close() }, 'Abbrechen'),
          h('button.btn.btn-primary', {
            type: 'button',
            onclick: () => {
              if (!name.trim()) { toast('Bitte einen Namen eingeben', { type: 'error' }); return; }
              const id = createCustomExercise({ name, muscle: m, equipment: eq, bw: eq === 'koerpergewicht' });
              c.close();
              toast('Übung angelegt', { type: 'success' });
              if (!multiple) { result = [id]; s.close(); return; }
              selected.push(id); query = ''; searchInput.value = ''; renderList(); updateConfirm();
            },
          }, 'Anlegen'),
        ],
      });
      setTimeout(() => nameInput.focus(), 300);
    }

    searchInput.addEventListener('input', () => { query = searchInput.value; renderList(); });

    const s = sheet({
      title,
      full: true,
      content: h('div.picker',
        h('div.search-field', icon('search', { size: 18 }), searchInput),
        chips,
        listEl),
      actions: multiple ? [confirmBtn] : null,
      onClose: () => resolve(result),
    });
    renderChips(); renderList(); updateConfirm();
  });
}

// Stile für den Picker (einmalig einfügen, damit kein Feature-CSS nötig ist)
const style = document.createElement('style');
style.textContent = `
.picker-chips { margin-top: 10px; margin-bottom: 6px; }
.picker-list { display: flex; flex-direction: column; margin-top: 6px; }
.picker-heading { font-size: 13px; font-weight: 600; color: var(--text-2); text-transform: uppercase; letter-spacing: .03em; padding: 14px 4px 6px; }
.picker-row { display: flex; align-items: center; gap: 12px; min-height: 58px; padding: 8px 4px; border: 0; background: none; text-align: left; color: var(--text); border-bottom: .5px solid var(--separator); }
.picker-row:active { background: var(--fill); }
.picker-row.selected .picker-name { color: var(--accent); font-weight: 600; }
.picker-dot { width: 36px; height: 36px; border-radius: 11px; background: var(--dot); color: #fff; font-weight: 700; display: flex; align-items: center; justify-content: center; flex: none; font-size: 16px; }
@supports (background: color-mix(in srgb, red 10%, transparent)) { .picker-dot { background: color-mix(in srgb, var(--dot) 17%, transparent); color: var(--dot); } }
.picker-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.picker-name { font-size: 16px; }
.picker-meta { font-size: 13px; color: var(--text-2); }
.picker-check { width: 26px; height: 26px; border-radius: 50%; border: 2px solid var(--fill-strong); display: flex; align-items: center; justify-content: center; flex: none; }
.picker-row.selected .picker-check { background: var(--accent); border-color: var(--accent); color: #fff; }
.picker-empty { color: var(--text-2); text-align: center; padding: 20px 0 6px; }
.picker-create { display: flex; align-items: center; gap: 10px; margin: 14px 0 8px; min-height: 50px; padding: 0 14px; border-radius: var(--radius); border: 1.5px dashed var(--fill-strong); background: none; color: var(--accent); font-weight: 600; font-size: 16px; }
`;
document.head.appendChild(style);
