import type { WindowState } from '../shared/messages';
import { PLACEMENT_LABEL, type Placement } from '../shared/placement';
import { h, toast } from './dom';
import { saveDefaults } from './prefs';
import { call } from './rpc';
import { changed, state } from './state';

const ICON: Record<Placement, string> = { float: '▭', dock: '⇥', snap: '⧉' };
const KEY: Record<Placement, string> = { float: '', dock: 'Shift+D', snap: 'S' };
const HINT: Record<Placement, string> = {
  float: 'Normal window you can move and resize',
  dock: 'Full height at the right edge of the canvas',
  snap: 'Lay the design over the selected screen at canvas scale, build to its right',
};
const tip = (p: Placement) => `${PLACEMENT_LABEL[p]}${KEY[p] ? ` (${KEY[p]})` : ''} — ${HINT[p]}`;

export function applyWindowState(w: WindowState) {
  if (!state.init) return;
  const was = state.init.window;
  state.init.window = { ...w, message: undefined };
  if (w.message) toast(w.message, { error: w.mode !== was.mode || w.mode === 'float' });
  changed();
}

let busy = false;
export async function choosePlacement(mode: Placement) {
  if (!state.init || busy) return;
  busy = true;
  menuOpen = false;
  try {
    const w = await call('setPlacement', mode);
    applyWindowState(w);
    // Remember the last placement that actually applied.
    if (state.defaults.lastPlacement !== w.mode) saveDefaults({ lastPlacement: w.mode });
  } catch (e) {
    toast(`Couldn’t change the window: ${e instanceof Error ? e.message : e}`, true);
  } finally {
    busy = false;
  }
}

export const currentPlacement = (): Placement => state.init?.window.mode ?? 'float';
/** S: Snap ↔ Float. */
export const toggleSnap = () => choosePlacement(currentPlacement() === 'snap' ? 'float' : 'snap');
/** Shift+D: Dock ↔ Float. */
export const toggleDock = () => choosePlacement(currentPlacement() === 'dock' ? 'float' : 'dock');

let menuOpen = false;
document.addEventListener('mousedown', (e) => {
  if (menuOpen && !(e.target as HTMLElement).closest?.('.placement')) {
    menuOpen = false;
    changed();
  }
});

/**
 * Float · Dock right · Snap to screen. An icon segmented control, or one button with a
 * small menu when space is tight (`compact`).
 */
export function placementControl(compact: boolean): HTMLElement {
  const cur = currentPlacement();
  const modes: Placement[] = ['float', 'dock', 'snap'];
  if (!compact) {
    return h('div', { class: 'seg icons placement', role: 'group', 'aria-label': 'Window placement' }, modes.map((m) =>
      h('button', { class: m === cur ? 'on' : '', title: tip(m), 'aria-label': PLACEMENT_LABEL[m], 'aria-pressed': String(m === cur), onclick: () => choosePlacement(m) }, ICON[m])));
  }
  return h('div', { class: 'placement more-wrap' },
    h('button', {
      class: 'ghost icon', title: `Window: ${PLACEMENT_LABEL[cur]}`, 'aria-label': `Window placement: ${PLACEMENT_LABEL[cur]}`, 'aria-haspopup': 'menu', 'aria-expanded': String(menuOpen),
      onclick: () => { menuOpen = !menuOpen; changed(); },
    }, ICON[cur], h('span', { class: 'caret' }, '▾')),
    menuOpen ? h('div', { class: 'menu', role: 'menu' }, modes.map((m) =>
      h('button', { class: m === cur ? 'menu-item on' : 'menu-item', role: 'menuitemradio', 'aria-checked': String(m === cur), title: HINT[m], onclick: () => choosePlacement(m) },
        h('span', { class: 'menu-icon' }, ICON[m]), h('span', { class: 'grow' }, PLACEMENT_LABEL[m]), KEY[m] ? h('kbd', {}, KEY[m]) : null))) : null);
}
