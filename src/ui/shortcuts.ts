import { h, MOD } from './dom';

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
  ['S', 'Snap to screen (again: float)'],
  ['Shift+D', 'Dock right (again: float)'],
  ['?', 'Show this list'],
];

export function shortcutList(): HTMLElement {
  return h('div', { class: 'kv shortcuts' }, SHORTCUTS.flatMap(([k, v]) => [h('div', {}, h('kbd', {}, k)), h('div', { class: 'muted' }, v)]));
}

let pop: HTMLElement | null = null;
export function toggleShortcuts(anchor?: HTMLElement) {
  if (pop) {
    closeShortcuts();
    return;
  }
  pop = h('div', { class: 'popover shortcuts-pop', role: 'dialog', 'aria-label': 'Keyboard shortcuts' },
    h('div', { class: 'row between' }, h('b', {}, 'Keyboard shortcuts'), h('button', { class: 'ghost icon', 'aria-label': 'Close', onclick: closeShortcuts }, '✕')),
    shortcutList());
  document.body.append(pop);
  if (anchor) {
    const r = anchor.getBoundingClientRect();
    pop.style.right = `${Math.max(8, window.innerWidth - r.right)}px`;
    pop.style.bottom = `${window.innerHeight - r.top + 6}px`;
  }
  setTimeout(() => document.addEventListener('mousedown', outside, true), 0);
}
function outside(e: MouseEvent) {
  if (pop && !pop.contains(e.target as Node) && !(e.target as HTMLElement).closest?.('.help-btn')) closeShortcuts();
}
export function closeShortcuts(): boolean {
  if (!pop) return false;
  pop.remove();
  pop = null;
  document.removeEventListener('mousedown', outside, true);
  return true;
}
