// STUB – wird vom zuständigen Agenten ersetzt.
import { h, header, navigate } from '../ui.js';
import { store } from '../store.js';
export function render(root, ctx) {
  if (ctx.parts[0] === 'welcome') {
    root.append(header({ title: 'Willkommen' }), h('button.btn.btn-primary', { onclick: () => { store.setMeta('onboarded', true); navigate('#/training'); } }, 'Los'));
    return;
  }
  root.append(header({ title: 'Profil' }));
}
