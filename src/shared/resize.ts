import { MIN_SIZE } from './layout';
import { HEADER_H, MIN_PANE_H, type Placement, type Size } from './placement';

/** Which edge or corner is dragged: compass directions (n = top, w = left). */
export type Dir = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
export const DIRS: Dir[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

export interface DragResult extends Size {
  /** How far the left / top edge moved (px, right/down positive). The opposite edge stays put. */
  shiftX: number;
  shiftY: number;
}

/**
 * New window size (and left/top shift) for dragging `dir` by `delta` px from `start`.
 * The shift is derived from the clamped size, so at the minimum the window doesn't walk.
 */
export function dragResize(start: Size, delta: { dx: number; dy: number }, dir: Dir, min: Size = MIN_SIZE, max: Size = { width: 4000, height: 4000 }): DragResult {
  const c = (v: number, lo: number, hi: number) => Math.round(Math.min(hi, Math.max(lo, v)));
  const dx = Number.isFinite(delta.dx) ? delta.dx : 0, dy = Number.isFinite(delta.dy) ? delta.dy : 0;
  let width = start.width, height = start.height, shiftX = 0, shiftY = 0;
  if (dir.includes('e')) width = c(start.width + dx, min.width, max.width);
  if (dir.includes('w')) {
    width = c(start.width - dx, min.width, max.width);
    shiftX = start.width - width;
  }
  if (dir.includes('s')) height = c(start.height + dy, min.height, max.height);
  if (dir.includes('n')) {
    height = c(start.height - dy, min.height, max.height);
    shiftY = start.height - height;
  }
  return { width, height, shiftX, shiftY };
}

export const CURSOR: Record<Dir, string> = { n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', ne: 'nesw-resize', sw: 'nesw-resize', nw: 'nwse-resize', se: 'nwse-resize' };

/**
 * Figma keeps plugin windows inside the canvas: a window touching the right/bottom edge
 * can't grow that way (its growth is capped or hidden under the side panel). Shift the
 * window left/up so the whole window — size plus chrome — stays inside `viewport`.
 * Positions are canvas units; sizes and chrome are screen px.
 */
export function keepInside(pos: { x: number; y: number }, size: Size, viewport: { x: number; y: number; width: number; height: number }, zoom: number, chrome = { titleBar: 40, border: 1 }): { x: number; y: number } {
  const z = zoom > 0 ? zoom : 1;
  const w = (size.width + 2 * chrome.border) / z, hgt = (size.height + chrome.titleBar + chrome.border) / z;
  const r = viewport.x + viewport.width, b = viewport.y + viewport.height;
  const x = pos.x + w > r ? r - w : pos.x;
  const y = pos.y + hgt > b ? b - hgt : pos.y;
  return { x: Math.max(viewport.x, x), y: Math.max(viewport.y, y) };
}

/**
 * 320×480 everywhere, except Snap: its height follows the frame, so it may be as short as
 * the header plus a 120 px pane (a sideways drag mustn't make a short snapped window taller).
 */
export function minSizeFor(placement: Placement): Size {
  return placement === 'snap' ? { width: MIN_SIZE.width, height: HEADER_H + MIN_PANE_H } : { ...MIN_SIZE };
}

/**
 * Float and Dock remember the size the user dragged them to. Snap doesn't: it always
 * sizes itself to the frame on the canvas.
 */
export type Remembered = Exclude<Placement, 'snap'>;
export type SizeMemory = Partial<Record<Remembered, Size>>;
const REMEMBERED: Remembered[] = ['float', 'dock'];
const remembers = (p: Placement): p is Remembered => p !== 'snap';

const valid = (s: unknown): s is Size =>
  !!s && typeof s === 'object' && Number.isFinite((s as Size).width) && Number.isFinite((s as Size).height);

export function remember(mem: SizeMemory, placement: Placement, size: Size): SizeMemory {
  if (!remembers(placement)) return mem;
  return { ...mem, [placement]: { width: Math.round(size.width), height: Math.round(size.height) } };
}

export function forget(mem: SizeMemory, placement: Placement): SizeMemory {
  if (!remembers(placement)) return mem;
  const next = { ...mem };
  delete next[placement];
  return next;
}

export function sizeFor(mem: SizeMemory, placement: Placement, fallback: Size): Size {
  return (remembers(placement) && mem[placement]) || fallback;
}

/** Reads `ui-sizes`; v2 kept only the Float size under `ui-size`. A v2.2/2.3 `snap` entry is dropped. */
export function loadSizes(raw: unknown, legacyFloat?: unknown): SizeMemory {
  const out: SizeMemory = {};
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  for (const p of REMEMBERED) {
    const v = r[p];
    if (valid(v)) out[p] = { width: v.width, height: v.height };
  }
  if (!out.float && valid(legacyFloat)) out.float = { width: legacyFloat.width, height: legacyFloat.height };
  return out;
}
