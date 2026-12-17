import { MIN_SIZE } from './layout';
import { HEADER_H, MIN_PANE_H, type Placement, type Size } from './placement';

export type Edge = 'right' | 'bottom' | 'corner';

/** New window size for a drag on `edge` by `delta` px, clamped to the minimum (320×480). */
export function resizeFrom(start: Size, delta: { dx: number; dy: number }, edge: Edge, min: Size = MIN_SIZE, max: Size = { width: 4000, height: 4000 }): Size {
  const c = (v: number, lo: number, hi: number) => Math.round(Math.min(hi, Math.max(lo, v)));
  return {
    width: edge === 'bottom' ? start.width : c(start.width + delta.dx, min.width, max.width),
    height: edge === 'right' ? start.height : c(start.height + delta.dy, min.height, max.height),
  };
}

/**
 * 320×480 everywhere, except Snap: its height follows the frame, so it may be as short as
 * the header plus a 120 px pane (a sideways drag mustn't make a short snapped window taller).
 */
export function minSizeFor(placement: Placement): Size {
  return placement === 'snap' ? { width: MIN_SIZE.width, height: HEADER_H + MIN_PANE_H } : { ...MIN_SIZE };
}

/** Each placement remembers the size the user dragged it to. */
export type SizeMemory = Partial<Record<Placement, Size>>;

const valid = (s: unknown): s is Size =>
  !!s && typeof s === 'object' && Number.isFinite((s as Size).width) && Number.isFinite((s as Size).height);

export function remember(mem: SizeMemory, placement: Placement, size: Size): SizeMemory {
  return { ...mem, [placement]: { width: Math.round(size.width), height: Math.round(size.height) } };
}

export function forget(mem: SizeMemory, placement: Placement): SizeMemory {
  const next = { ...mem };
  delete next[placement];
  return next;
}

export function sizeFor(mem: SizeMemory, placement: Placement, fallback: Size): Size {
  return mem[placement] ?? fallback;
}

/** Reads `ui-sizes`; v2 kept only the Float size under `ui-size`. */
export function loadSizes(raw: unknown, legacyFloat?: unknown): SizeMemory {
  const out: SizeMemory = {};
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  for (const p of ['float', 'dock', 'snap'] as Placement[]) if (valid(r[p])) out[p] = { width: r[p].width, height: r[p].height } as Size;
  if (!out.float && valid(legacyFloat)) out.float = { width: legacyFloat.width, height: legacyFloat.height };
  return out;
}
