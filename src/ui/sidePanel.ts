import { clear, h } from './dom';
import { specView } from './elementBar';
import { groupByScreen, snagCard } from './snags';
import { changed, state } from './state';

const root = h('div', { class: 'panel side' });

/** Wide Compare: the element's spec and the snags already logged on this screen. */
export function renderSidePanel(): HTMLElement {
  const e = state.element, f = state.frame;
  const onScreen = f ? state.snags.filter((s) => s.screen.nodeId === f.id) : [];
  const groups = groupByScreen(onScreen);
  clear(root,
    e ? h('section', { class: 'section' }, h('h4', {}, 'Spec'), specView(e)) : h('div', { class: 'muted' }, 'Select a layer to see its spec.'),
    f ? h('section', { class: 'section' },
      h('div', { class: 'row between' }, h('h4', {}, `Snags on ${f.name}`), h('span', { class: 'muted' }, String(onScreen.length))),
      onScreen.length ? groups.flatMap((g) => g.snags.map(snagCard)) : h('div', { class: 'muted small' }, 'None yet.'),
      onScreen.length ? h('button', { class: 'link', onclick: () => { state.tab = 'snags'; changed(); } }, 'All snags →') : null) : null);
  return root;
}
