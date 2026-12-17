import { clear, h } from './dom';
import { placementControl } from './placementUi';
import { refreshSettings } from './settings';
import { changed, state, type Tab } from './state';

const root = h('header', { class: 'hdr' });

export function openSettings(open = state.view !== 'settings') {
  state.view = open ? 'settings' : 'main';
  if (open) refreshSettings();
  changed();
}

export function renderHeader(): HTMLElement {
  const open = state.snags.filter((s) => s.status === 'open').length;
  const tabs: [Tab, string, number | null][] = [['compare', 'Compare', null], ['snags', 'Snags', open || null]];
  const settings = state.view === 'settings';
  clear(root,
    settings
      ? h('button', { class: 'ghost back', onclick: () => openSettings(false), title: 'Back (Esc)' }, '← ', h('b', {}, 'Settings'))
      : [h('span', { class: 'brand' }, 'Figma Snag'),
        h('nav', { class: 'tabs', role: 'tablist' }, tabs.map(([t, label, count]) => h('button', {
          class: state.tab === t ? 'tab on' : 'tab', role: 'tab', 'aria-selected': String(state.tab === t),
          onclick: () => { state.tab = t; changed(); },
        }, label, count ? h('span', { class: 'count', title: 'Open snags' }, String(count)) : null))),
        state.init ? placementControl(window.innerWidth < 400) : null],
    h('span', { class: 'grow' }),
    h('button', {
      class: settings ? 'ghost icon on' : 'ghost icon', title: 'Settings & defaults', 'aria-label': 'Settings', 'aria-pressed': String(settings),
      onclick: () => openSettings(),
    }, '⚙'));
  return root;
}
