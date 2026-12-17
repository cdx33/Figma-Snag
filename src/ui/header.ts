import { HEADER_H } from '../shared/placement';
import { PLATFORM_LABEL, type Platform } from '../shared/types';
import { effectiveMode, modeControl, NEED_SHOT, opacityControl, setPlatform } from './compare';
import { clear, h, segmented } from './dom';
import { openPopover, closePopover } from './layer';
import { applyWindowState, placementControl } from './placementUi';
import { call } from './rpc';
import { refreshSettings } from './settings';
import { toggleShortcuts } from './shortcuts';
import { isAligning, isTuning, toggleAligning, toggleTuning } from './snapView';
import { changed, state, type Tab } from './state';

/**
 * One header for Float, Dock and Snap, always HEADER_H tall: the Snap maths counts on it.
 *   Row 1: tabs · (Follow, in Snap) placement · ⚙
 *   Row 2: platform · (in Snap: view modes · opacity · ↻ ◎ ⇆) · ? · + Snag
 * Row 2 in Snap gets tighter step by step when it doesn't fit (see renderHeader).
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

const resnap = async () => applyWindowState(await call('resnap'));

/** Snap: ↻ Re-snap, ◎ Fine-tune, ⇆ Align (the build screenshot). */
function snapTools() {
  const hasShot = !!state.shot;
  return h('div', { class: 'snap-tools' },
    h('button', { class: 'ghost icon', title: 'Re-snap to the selected screen', 'aria-label': 'Re-snap', onclick: resnap }, '↻'),
    h('button', { class: isTuning() ? 'ghost icon on' : 'ghost icon', title: 'Fine-tune the alignment (one-time, per computer)', 'aria-label': 'Fine-tune', onclick: toggleTuning }, '◎'),
    h('button', {
      class: isAligning() ? 'ghost icon on' : 'ghost icon', 'aria-label': 'Align', disabled: !hasShot, onclick: toggleAligning,
      title: hasShot ? 'Adjust the build screenshot’s alignment (arrow keys, + / −)' : NEED_SHOT,
    }, '⇆'));
}

/** The same Snap tools in a menu, when row 2 is too narrow for them. */
function snapMore() {
  const hasShot = !!state.shot;
  const item = (icon: string, label: string, run: () => void, disabled = false, title?: string) =>
    h('button', { class: 'menu-item', role: 'menuitem', disabled, title, onclick: () => { closePopover(); run(); } },
      h('span', { class: 'menu-icon' }, icon), h('span', { class: 'grow' }, label));
  return h('button', {
    class: 'ghost icon snap-more', title: 'Snap tools', 'aria-label': 'Snap tools', 'aria-haspopup': 'menu',
    onclick: () => (closePopover() ? undefined : openPopover({
      anchor: () => document.querySelector<HTMLElement>('.hdr .snap-more'),
      label: 'Snap tools', role: 'menu', className: 'menu', align: 'start', focusFirst: true,
      content: [
        item('↻', 'Re-snap', resnap),
        item('◎', 'Fine-tune snap', toggleTuning),
        item('⇆', 'Adjust alignment', toggleAligning, !hasShot, hasShot ? undefined : NEED_SHOT),
      ],
    })),
  }, '⋯');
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
  const snap = state.init?.window.mode === 'snap';
  /**
   * Fit ladder for row 2 (Snap has the most in it):
   *   0 full labels · 1 short platform, icon view modes, narrower opacity
   *   2 Snap tools in a ⋯ menu, "+" for Add snag · 3 platform as one toggle button.
   */
  const renderRow2 = (level: number) => clear(row2,
    level >= 3
      ? h('button', {
        class: 'platform-toggle', title: `Build screenshot platform: ${PLATFORM_LABEL[state.platform]} (click to switch)`, 'aria-label': `Screenshot platform: ${PLATFORM_LABEL[state.platform]}`,
        onclick: () => setPlatform(state.platform === 'ios' ? 'android' : 'ios'),
      }, state.platform === 'ios' ? 'iOS' : 'And.')
      : segmented<Platform>([
        { value: 'ios', label: 'iOS', title: `Build screenshot for ${PLATFORM_LABEL.ios}` },
        { value: 'android', label: level >= 1 ? 'And.' : 'Android', title: `Build screenshot for ${PLATFORM_LABEL.android}` },
      ], state.platform, setPlatform, 'Screenshot platform'),
    snap ? modeControl(level >= 1) : null,
    snap && effectiveMode() === 'overlay' && state.shot ? opacityControl(changed, level >= 3 ? 48 : level >= 1 ? 64 : 96, level < 2) : null,
    snap ? (level >= 2 ? snapMore() : snapTools()) : null,
    h('span', { class: 'grow' }),
    help,
    h('button', {
      class: 'primary add', disabled: !can, onclick: onAdd, 'aria-label': 'Add snag',
      title: can ? 'Add a snag for the selected element (N)' : 'Select a layer in Figma first',
    }, level >= 2 ? '+' : '+ Snag'));
  const levels = snap ? 4 : 2;
  for (let level = 0; level < levels; level++) {
    renderRow2(level);
    if (!root.isConnected || row2.scrollWidth <= row2.clientWidth + 1) break;
  }
  return root;
}
