import { AlignHistory, type AlignChange, clampScale, resetAlign as fitted, sameAlign } from '../shared/alignDrag';
import type { Align } from '../shared/types';
import { saveAlignSoon } from './screenshots';
import { changed, state } from './state';

/**
 * The build screenshot's alignment for the current screen + platform: every change goes
 * through here, so it's saved (per screen + platform) and can be undone with ⌘Z / Ctrl+Z.
 */
const history = new AlignHistory();

const historyKey = () => (state.frame && state.init ? `${state.init.storageKey}|${state.frame.id}|${state.platform}` : '');

/** Remember the alignment as it is now, before a change of `kind`. */
export function recordAlign(kind: AlignChange) {
  const key = historyKey();
  if (key) history.record(key, state.align, kind);
}

/** Save and re-render after state.align changed. */
export function commitAlign() {
  const f = state.frame, init = state.init;
  if (f && init) saveAlignSoon(init.storageKey, f.id, state.platform, state.align);
  changed();
}

/** Replace the alignment (recorded for undo unless it didn't change). */
export function applyAlign(next: Align, kind: AlignChange) {
  if (sameAlign(next, state.align)) return;
  recordAlign(kind);
  state.align = { ...next };
  commitAlign();
}

export function nudge(dx: number, dy: number) {
  const a = state.align;
  applyAlign({ ...a, dx: a.dx + dx, dy: a.dy + dy }, 'nudge');
}
export function zoomShot(delta: number) {
  const a = state.align;
  applyAlign({ ...a, scale: clampScale(Math.round((a.scale + delta) * 1000) / 1000) }, 'zoom');
}
export function fitWidth() {
  applyAlign({ ...state.align, scale: 1, dx: 0 }, 'fit');
}
export function toggleStatusBar() {
  applyAlign({ ...state.align, skipStatusBar: !state.align.skipStatusBar }, 'statusbar');
}
/** No offset, frame width (double-click the image, or Reset in Adjust alignment). */
export function resetAlign() {
  applyAlign(fitted(state.align), 'reset');
}

/** Undo the last alignment change for this screen + platform. Returns false when there's none. */
export function undoAlign(): boolean {
  const key = historyKey();
  const prev = key ? history.undo(key) : undefined;
  if (!prev) return false;
  state.align = prev;
  commitAlign();
  return true;
}
