import type { WindowState } from '../shared/messages';
import { PLACEMENT_LABEL, type Placement } from '../shared/placement';
import { h, toast } from './dom';
import { closePopover, openPopover } from './layer';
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
  // Each placement remembers its compare view.
  if (w.mode !== was.mode) state.mode = state.defaults.compareModes[w.mode];
  if (w.message) toast(w.message, { error: w.mode !== was.mode || w.mode === 'float' });
  changed();
}

let busy = false;
export async function choosePlacement(mode: Placement) {
  if (!state.init || busy) return;
  busy = true;
  closePopover();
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

function openPlacementMenu() {
  const cur = currentPlacement();
  const modes: Placement[] = ['float', 'dock', 'snap'];
  openPopover({
    anchor: () => document.querySelector<HTMLElement>('.placement-btn'),
    label: 'Window placement', role: 'menu', className: 'menu', align: 'end', focusFirst: true,
    content: modes.map((m) =>
      h('button', { class: m === cur ? 'menu-item on' : 'menu-item', role: 'menuitemradio', 'aria-checked': String(m === cur), title: HINT[m], onclick: () => choosePlacement(m) },
        h('span', { class: 'menu-icon' }, ICON[m]), h('span', { class: 'grow' }, PLACEMENT_LABEL[m]), KEY[m] ? h('kbd', {}, KEY[m]) : null)),
  });
}

/**
 * Float · Dock right · Snap to screen. Three icon buttons when they fit; otherwise one
 * button that opens a menu in the popover layer (`compact`).
 */
export function placementControl(compact: boolean): HTMLElement {
  const cur = currentPlacement();
  const modes: Placement[] = ['float', 'dock', 'snap'];
  if (!compact) {
    return h('div', { class: 'seg icons placement', role: 'group', 'aria-label': 'Window placement' }, modes.map((m) =>
      h('button', { class: m === cur ? 'on' : '', 'data-mode': m, title: tip(m), 'aria-label': PLACEMENT_LABEL[m], 'aria-pressed': String(m === cur), onclick: () => choosePlacement(m) }, ICON[m])));
  }
  return h('div', { class: 'placement' },
    h('button', {
      class: 'ghost icon placement-btn', title: `Window: ${PLACEMENT_LABEL[cur]}`, 'aria-label': `Window placement: ${PLACEMENT_LABEL[cur]}`, 'aria-haspopup': 'menu',
      onclick: () => (closePopover() ? undefined : openPlacementMenu()),
    }, ICON[cur], h('span', { class: 'caret' }, '▾')));
}
