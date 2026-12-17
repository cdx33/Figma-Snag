import { HEADER_H } from '../shared/placement';
import { PLATFORM_LABEL, type Platform } from '../shared/types';
import { setPlatform } from './compare';
import { clear, h, segmented } from './dom';
import { applyWindowState, placementControl } from './placementUi';
import { call } from './rpc';
import { refreshSettings } from './settings';
import { toggleShortcuts } from './shortcuts';
import { isTuning, toggleTuning } from './snapView';
import { changed, state, type Tab } from './state';

/**
 * One header for Float, Dock and Snap, always HEADER_H tall: the Snap maths counts on it.
 *   Row 1: tabs · (Follow, in Snap) placement · ⚙
 *   Row 2: platform · (↻ ◎, in Snap) · ? · + Snag
 */
const root = h('header', { class: 'hdr', style: `height:${HEADER_H}px` });
const row1 = h('div', { class: 'hdr-row' });
const row2 = h('div', { class: 'hdr-row' });
root.append(row1, row2);

export function openSettings(open = state.view !== 'settings') {
  state.view = open ? 'settings' : 'main';
  if (open) refreshSettings();
  changed();
}

/** Snap only: Follow sits next to the placement switch. */
function followSwitch() {
  const w = state.init?.window;
  if (!w || w.mode !== 'snap') return null;
  return h('label', { class: 'snap-follow', title: 'Re-snap when you pan or zoom the canvas (stops if you move or resize the window)' },
    h('input', { type: 'checkbox', role: 'switch', class: 'switch', checked: w.follow, onchange: async (e: Event) => applyWindowState(await call('setFollow', (e.target as HTMLInputElement).checked)) }),
    h('span', { class: 'label' }, 'Follow'));
}

function snapTools() {
  const w = state.init?.window;
  if (!w || w.mode !== 'snap') return null;
  return h('div', { class: 'snap-tools' },
    h('button', { class: 'ghost icon', title: 'Re-snap to the selected screen', 'aria-label': 'Re-snap', onclick: async () => applyWindowState(await call('resnap')) }, '↻'),
    h('button', { class: isTuning() ? 'ghost icon on' : 'ghost icon', title: 'Fine-tune the alignment (one-time, per computer)', 'aria-label': 'Fine-tune', onclick: toggleTuning }, '◎'));
}

type TabDef = [Tab, string, number | null];

function renderRow1(tabs: TabDef[], settings: boolean, compact: boolean) {
  clear(row1,
    h('nav', { class: 'tabs', role: 'tablist' }, tabs.map(([t, label, count]) => h('button', {
      class: state.tab === t && !settings ? 'tab on' : 'tab', role: 'tab', 'aria-selected': String(state.tab === t && !settings),
      onclick: () => { state.tab = t; state.view = 'main'; changed(); },
    }, label, count ? h('span', { class: 'count', title: 'Open snags' }, String(count)) : null))),
    h('span', { class: 'grow' }),
    followSwitch(),
    state.init ? placementControl(compact) : null,
    h('button', {
      class: settings ? 'ghost icon on' : 'ghost icon', title: settings ? 'Close settings (Esc)' : 'Settings & defaults', 'aria-label': 'Settings', 'aria-pressed': String(settings),
      onclick: () => openSettings(),
    }, '⚙'));
}

export function renderHeader(onAdd: () => void): HTMLElement {
  const open = state.snags.filter((s) => s.status === 'open').length;
  const tabs: TabDef[] = [['compare', 'Compare', null], ['snags', 'Snags', open || null]];
  const settings = state.view === 'settings';
  const can = !!state.element;
  // The full three-button placement control whenever it fits; otherwise the compact menu.
  renderRow1(tabs, settings, false);
  if (root.isConnected && row1.scrollWidth > row1.clientWidth + 1) renderRow1(tabs, settings, true);
  const help = h('button', { class: 'ghost icon help-btn', title: 'Keyboard shortcuts (?)', 'aria-label': 'Keyboard shortcuts', onclick: () => toggleShortcuts(help) }, '?');
  const renderRow2 = (short: boolean) => clear(row2,
    segmented<Platform>([
      { value: 'ios', label: 'iOS', title: `Build screenshot for ${PLATFORM_LABEL.ios}` },
      { value: 'android', label: short ? 'And.' : 'Android', title: `Build screenshot for ${PLATFORM_LABEL.android}` },
    ], state.platform, setPlatform, 'Screenshot platform'),
    snapTools(),
    h('span', { class: 'grow' }),
    help,
    h('button', {
      class: 'primary add', disabled: !can, onclick: onAdd,
      title: can ? 'Add a snag for the selected element (N)' : 'Select a layer in Figma first',
    }, '+ Snag'));
  renderRow2(false);
  if (root.isConnected && row2.scrollWidth > row2.clientWidth + 1) renderRow2(true);
  return root;
}
