// STUB – wird vom Plans-Agenten ersetzt. Delegation an coach/generator muss erhalten bleiben.
import { h, header } from '../ui.js';
import * as coach from './coach.js';
import * as generator from './plan-generator.js';
export function render(root, ctx) {
  if (ctx.parts[0] === 'coach') return coach.render(root, ctx);
  if (ctx.parts[0] === 'generator') return generator.render(root, ctx);
  root.append(header({ title: 'Pläne' }), h('p.muted', 'In Arbeit'));
}
