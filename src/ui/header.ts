import { clear, h, toast } from './dom';
import { call } from './rpc';
import { refreshSettings } from './settings';
import { changed, state, type Tab } from './state';

const root = h('header', { class: 'hdr' });

async function toggleDock() {
  const w = state.init!.window;
  try {
    if (w.docked) {
      await call('float');
      w.docked = false;
    } else {
      const { repositioned } = await call('dock');
      w.docked = true;
      if (!repositioned) toast('Resized to full height. This Figma version can’t move plugin windows — drag it to the right edge.');
    }
  } catch (e) {
    toast(`Couldn’t ${w.docked ? 'float' : 'dock'} the window: ${e instanceof Error ? e.message : e}`, true);
  }
  changed();
}

export function openSettings(open = state.view !== 'settings') {
  state.view = open ? 'settings' : 'main';
  if (open) refreshSettings();
  changed();
}

export function renderHeader(): HTMLElement {
  const open = state.snags.filter((s) => s.status === 'open').length;
  const docked = !!state.init?.window.docked;
  const tabs: [Tab, string, number | null][] = [['compare', 'Compare', null], ['snags', 'Snags', open || null]];
  const settings = state.view === 'settings';
  clear(root,
    settings
      ? h('button', { class: 'ghost back', onclick: () => openSettings(false), title: 'Back (Esc)' }, '← ', h('b', {}, 'Settings'))
      : [h('span', { class: 'brand' }, 'Figma Snag'),
        h('nav', { class: 'tabs', role: 'tablist' }, tabs.map(([t, label, count]) => h('button', {
          class: state.tab === t ? 'tab on' : 'tab', role: 'tab', 'aria-selected': String(state.tab === t),
          onclick: () => { state.tab = t; changed(); },
        }, label, count ? h('span', { class: 'count', title: 'Open snags' }, String(count)) : null)))],
    h('span', { class: 'grow' }),
    h('button', {
      class: settings ? 'ghost icon on' : 'ghost icon', title: 'Settings & defaults', 'aria-label': 'Settings', 'aria-pressed': String(settings),
      onclick: () => openSettings(),
    }, '⚙'),
    state.init ? h('button', {
      class: 'ghost icon', onclick: toggleDock,
      title: docked ? 'Float: restore the previous size and position' : 'Dock right: full height at the right edge',
      'aria-label': docked ? 'Float window' : 'Dock window right',
    }, docked ? '⇤' : '⇥') : null);
  return root;
}
