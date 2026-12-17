import { clear, h } from './dom';
import { toggleShortcuts } from './shortcuts';
import { state } from './state';

const root = h('footer', { class: 'actionbar' });

export function renderActionBar(onAdd: () => void): HTMLElement {
  const can = !!state.element;
  const help = h('button', { class: 'ghost icon help-btn', title: 'Keyboard shortcuts (?)', 'aria-label': 'Keyboard shortcuts', onclick: () => toggleShortcuts(help) }, '?');
  clear(root,
    h('button', { class: 'primary add', disabled: !can, onclick: onAdd, title: can ? 'Add a snag for the selected element (N)' : 'Select a layer in Figma first' },
      'Add snag', h('kbd', { class: 'on-primary' }, 'N')),
    can ? h('span', { class: 'grow' }) : h('span', { class: 'muted small grow' }, 'Select a layer to add a snag'),
    help);
  return root;
}
