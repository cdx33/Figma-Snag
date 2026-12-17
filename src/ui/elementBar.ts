import { elementName, shortPath } from '../shared/layout';
import type { ElementInfo } from '../shared/messages';
import { colorText, primaryColor, specLine, specRows } from '../shared/spec';
import { num } from '../shared/format';
import { clear, copyButton, copyText, h, toast } from './dom';
import { changed, state } from './state';

/** Spec rows with copy buttons; used in the expanded bar and the wide side column. */
export function specView(e: ElementInfo): HTMLElement {
  const color = primaryColor(e.spec);
  return h('div', { class: 'field' },
    h('div', { class: 'kv' }, specRows(e.spec).flatMap(([k, v]) => {
      const isColor = /^#[0-9A-F]{6}/.test(v);
      return [
        h('div', { class: 'k' }, k),
        h('div', { class: 'v' }, isColor ? h('span', { class: 'swatch', style: `background:${v.slice(0, 7)}` }) : null, v),
        copyButton(() => v, `Copy ${k.toLowerCase()}`),
      ];
    })),
    h('div', { class: 'row' },
      h('button', { title: 'Copy all values as one line', onclick: () => toast(copyText(specLine(e.spec)) ? 'Spec copied' : 'Copy failed') }, 'Copy spec'),
      color ? h('span', { class: 'muted small' }, `Colour for ΔE: ${colorText(color)}`) : null));
}

const root = h('div', { class: 'elbar' });

export function renderElementBar(): HTMLElement {
  const e = state.element, f = state.frame;
  if (!e || !f) {
    root.classList.remove('open');
    clear(root, h('div', { class: 'elbar-row empty-sel' },
      h('span', { class: 'dot' }),
      h('span', { class: 'grow' }, state.hint ?? 'Nothing selected — click a layer in Figma')));
    return root;
  }
  const open = state.elementOpen;
  root.classList.toggle('open', open);
  const s = e.spec;
  const head = h('button', {
    class: 'elbar-row', 'aria-expanded': String(open), title: open ? 'Hide details' : `${e.path}\nClick for the full path and spec`,
    onclick: () => { state.elementOpen = !state.elementOpen; changed(); },
  },
  h('span', { class: 'elbar-name' },
    h('span', { class: 'muted' }, shortPath(e.path.slice(0, Math.max(0, e.path.length - elementName(e.path).length)).replace(/ › $/, ''), 28)),
    e.path.includes(' › ') ? h('span', { class: 'muted' }, ' › ') : null,
    h('b', {}, elementName(e.path))),
  h('span', { class: 'chip static' }, e.type),
  h('span', { class: 'muted nowrap' }, `${num(s.width)}×${num(s.height)}`),
  h('span', { class: 'chev', 'aria-hidden': 'true' }, open ? '▴' : '▾'));
  clear(root, head,
    state.hint ? h('div', { class: 'small muted elbar-hint' }, state.hint) : null,
    open ? h('div', { class: 'elbar-detail' },
      h('div', { class: 'row nowrap' }, h('div', { class: 'path grow' }, e.path), copyButton(() => e.path, 'Copy path')),
      h('div', { class: 'row' },
        h('span', { class: 'chip static', title: 'Node id' }, e.nodeId, copyButton(() => e.nodeId, 'Copy node id')),
        h('span', { class: 'chip static', title: 'Spec category' }, s.kind)),
      specView(e)) : null);
  return root;
}
