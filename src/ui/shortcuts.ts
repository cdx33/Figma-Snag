import { h, MOD } from './dom';
import { openPopover, type Popover } from './layer';

/** One table for the ? popover and the README. Handlers live in ui.ts / snagForm.ts. */
export const SHORTCUTS: [string, string][] = [
  ['N', 'Add snag'],
  [`${MOD}↵`, 'Save snag'],
  ['Esc', 'Close / cancel'],
  ['1 2 3', 'Broken / Off-design / Polish (in Add snag)'],
  ['P', 'Cycle platform (in Add snag)'],
  ['D', 'Difference (again: side by side)'],
  ['O', 'Overlay (again: side by side)'],
  ['← ↑ → ↓', 'Move screenshot (Shift: 10 px)'],
  ['+ −', 'Scale screenshot'],
  ['F', 'Fit screenshot width'],
  ['B', 'Skip status bar'],
  ['Drag', 'Move screenshot (Overlay / Difference; Shift: straight; ' + MOD + ': no snapping)'],
  ['Corners', 'Scale screenshot (Alt: from the centre)'],
  [`${MOD}+scroll`, 'Scale screenshot at the pointer'],
  ['Double-click', 'Reset alignment'],
  [`${MOD}Z`, 'Undo alignment change'],
  ['S', 'Snap to screen (again: Float; after a resize: re-snap)'],
  ['Shift+D', 'Dock right (again: float)'],
  ['?', 'Show this list'],
];

export function shortcutList(): HTMLElement {
  return h('div', { class: 'kv shortcuts' }, SHORTCUTS.flatMap(([k, v]) => [h('div', {}, h('kbd', {}, k)), h('div', { class: 'muted' }, v)]));
}

let pop: Popover | null = null;
/** "?" popover, in the top-level layer under the header's ? button. */
export function toggleShortcuts(_anchor?: HTMLElement) {
  if (pop) {
    closeShortcuts();
    return;
  }
  pop = openPopover({
    anchor: () => document.querySelector<HTMLElement>('.help-btn'),
    label: 'Keyboard shortcuts',
    className: 'shortcuts-pop',
    content: [
      h('div', { class: 'row between' }, h('b', {}, 'Keyboard shortcuts'), h('button', { class: 'ghost icon', 'aria-label': 'Close', onclick: () => closeShortcuts() }, '✕')),
      shortcutList(),
    ],
    onClose: () => { pop = null; },
  });
}
export function closeShortcuts(): boolean {
  if (!pop) return false;
  pop.close();
  return true;
}
