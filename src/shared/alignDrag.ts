import type { Align, Box } from './types';

/**
 * Drag-to-align maths for the build screenshot over the design (Overlay / Difference).
 * Everything is in design px; `z` converts screen px (CSS px in the plugin) to design px.
 */

/** Pointer travel (screen px) before a press becomes a drag; below it, a click stays a click. */
export const DRAG_THRESHOLD = 4;
/** Edges within this many screen px of the design's left/right/top edge snap to it. */
export const SNAP_PX = 4;
/** Corner handle hit size (screen px, half-width around the corner). */
export const HANDLE_PX = 8;
/** At least this much of the screenshot (design px) stays over the frame. */
export const MIN_VISIBLE = 24;
export const MIN_SCALE = 0.2;
export const MAX_SCALE = 5;

export interface Size {
  width: number;
  height: number;
}
export interface Point {
  x: number;
  y: number;
}
export type Corner = 'nw' | 'ne' | 'sw' | 'se';
export type Hit = Corner | 'body' | null;
/** Snapped edges to draw as guides: x = vertical lines, y = horizontal lines (design px). */
export interface Guides {
  x: number[];
  y: number[];
}
export const NO_GUIDES: Guides = { x: [], y: [] };

/** Where the screenshot is drawn: its width is the frame width × scale, aspect ratio kept. */
export function buildRect(a: Align, frameW: number, shot: Size): Box {
  const width = frameW * a.scale;
  return { x: a.dx, y: a.dy, width, height: (shot.height * width) / shot.width };
}

/** Corner handles first (they reach a little outside the image), then the image itself. */
export function hitTest(p: Point, r: Box, z: number, handlePx = HANDLE_PX): Hit {
  const t = handlePx / z;
  const corners: [Corner, number, number][] = [
    ['nw', r.x, r.y], ['ne', r.x + r.width, r.y], ['sw', r.x, r.y + r.height], ['se', r.x + r.width, r.y + r.height],
  ];
  for (const [c, x, y] of corners) if (Math.abs(p.x - x) <= t && Math.abs(p.y - y) <= t) return c;
  if (p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height) return 'body';
  return null;
}

export const CORNER_CURSOR: Record<Corner, string> = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize' };

export function pastThreshold(dx: number, dy: number, threshold = DRAG_THRESHOLD): boolean {
  return Math.hypot(dx, dy) >= threshold;
}

/** Shift: keep only the larger axis of the movement. */
export function lockAxis(d: Point): Point {
  return Math.abs(d.x) >= Math.abs(d.y) ? { x: d.x, y: 0 } : { x: 0, y: d.y };
}

export const clampScale = (s: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));
const half = (v: number) => Math.round(v * 2) / 2;
const hundredth = (v: number) => Math.round(v * 100) / 100;
const thousandth = (v: number) => Math.round(v * 1000) / 1000;

/** Keeps at least MIN_VISIBLE design px of the screenshot over the frame. */
export function clampAlign(a: Align, frame: Size, shot: Size): Align {
  const scale = clampScale(a.scale);
  const r = buildRect({ ...a, scale }, frame.width, shot);
  const m = Math.min(MIN_VISIBLE, r.width, r.height);
  const c = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  return { ...a, scale, dx: c(a.dx, m - r.width, frame.width - m), dy: c(a.dy, m - r.height, frame.height - m) };
}

/**
 * Snaps the screenshot's left edge to 0, its right edge to the frame's right edge, and its
 * top edge to 0 when within `snapPx` screen px. `axes` limits snapping (Shift-locked drags).
 */
export function snapEdges(a: Align, frame: Size, shot: Size, z: number, axes = { x: true, y: true }, snapPx = SNAP_PX): { align: Align; guides: Guides; snapped: { x: boolean; y: boolean } } {
  const r = buildRect(a, frame.width, shot);
  const t = snapPx / z;
  const out = { ...a };
  const guides: Guides = { x: [], y: [] };
  let sx = false, sy = false;
  if (axes.x) {
    const left = -r.x, right = frame.width - (r.x + r.width);
    const best = Math.abs(left) <= Math.abs(right) ? left : right;
    if (Math.abs(best) <= t) {
      out.dx = a.dx + best;
      sx = true;
      if (Math.abs(left - best) < 1e-6) guides.x.push(0);
      if (Math.abs(right - best) < 1e-6) guides.x.push(frame.width);
    }
  }
  if (axes.y && Math.abs(r.y) <= t) {
    out.dy = 0;
    sy = true;
    guides.y.push(0);
  }
  return { align: out, guides, snapped: { x: sx, y: sy } };
}

export interface MoveOptions {
  /** Shift: horizontal or vertical only. */
  lock?: boolean;
  /** Cmd/Ctrl held: no snapping. */
  noSnap?: boolean;
}

/** Drag the screenshot by `delta` screen px from where the drag started. */
export function moveAlign(start: Align, delta: Point, z: number, frame: Size, shot: Size, opts: MoveOptions = {}): { align: Align; guides: Guides } {
  const d = opts.lock ? lockAxis(delta) : delta;
  let a: Align = { ...start, dx: start.dx + d.x / z, dy: start.dy + d.y / z };
  let guides = NO_GUIDES;
  let snapped = { x: false, y: false };
  if (!opts.noSnap) {
    const axes = opts.lock ? { x: d.x !== 0, y: d.y !== 0 } : { x: true, y: true };
    const s = snapEdges(a, frame, shot, z, axes);
    ({ align: a, guides, snapped } = s);
  }
  // Snapped edges stay exact; free movement rounds to ½ design px.
  if (!snapped.x) a.dx = d.x === 0 ? start.dx : half(a.dx);
  if (!snapped.y) a.dy = d.y === 0 ? start.dy : half(a.dy);
  return { align: clampAlign(a, frame, shot), guides };
}

/**
 * Drag a corner handle by `delta` screen px: keeps the aspect ratio (the axis that moved
 * more decides), anchors the opposite corner, or the centre with Alt/Option.
 */
export function scaleFromHandle(start: Align, corner: Corner, delta: Point, z: number, frame: Size, shot: Size, opts: { fromCentre?: boolean } = {}): Align {
  const r0 = buildRect(start, frame.width, shot);
  const sx = corner.includes('e') ? 1 : -1, sy = corner.includes('s') ? 1 : -1;
  const k = opts.fromCentre ? 2 : 1;
  const fx = (r0.width + (sx * delta.x * k) / z) / r0.width;
  const fy = (r0.height + (sy * delta.y * k) / z) / r0.height;
  const want = Math.abs(fx - 1) >= Math.abs(fy - 1) ? fx : fy;
  const scale = thousandth(clampScale(start.scale * Math.max(0.01, want)));
  const f = scale / start.scale;
  const w = r0.width * f, h = r0.height * f;
  let dx: number, dy: number;
  if (opts.fromCentre) {
    dx = r0.x + r0.width / 2 - w / 2;
    dy = r0.y + r0.height / 2 - h / 2;
  } else {
    dx = sx > 0 ? r0.x : r0.x + r0.width - w;
    dy = sy > 0 ? r0.y : r0.y + r0.height - h;
  }
  return clampAlign({ ...start, scale, dx: hundredth(dx), dy: hundredth(dy) }, frame, shot);
}

/** Scale by `factor` keeping the design point `p` where it is (wheel: the pointer; Alt-drag: the centre). */
export function scaleAbout(start: Align, factor: number, p: Point, frame: Size, shot: Size): Align {
  const scale = thousandth(clampScale(start.scale * factor));
  const f = scale / start.scale;
  return clampAlign({ ...start, scale, dx: hundredth(p.x - (p.x - start.dx) * f), dy: hundredth(p.y - (p.y - start.dy) * f) }, frame, shot);
}

/** Cmd/Ctrl + wheel (and trackpad pinch): ~10% per notch, scroll up = larger. */
export function wheelFactor(deltaY: number, deltaMode = 0): number {
  const px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  return Math.exp(-Math.max(-200, Math.min(200, px)) * 0.001);
}

export function centreOf(a: Align, frameW: number, shot: Size): Point {
  const r = buildRect(a, frameW, shot);
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}

/** Back to fitted: no offset, frame width; "Skip status bar" stays as it is. */
export function resetAlign(a: Align): Align {
  return { ...a, dx: 0, dy: 0, scale: 1 };
}

export const sameAlign = (a: Align, b: Align) => a.dx === b.dx && a.dy === b.dy && a.scale === b.scale && a.skipStatusBar === b.skipStatusBar;

/** Kinds of change; bursts of the same mergeable kind become one undo step. */
export type AlignChange = 'drag' | 'scale' | 'nudge' | 'zoom' | 'wheel' | 'fit' | 'reset' | 'statusbar';
const MERGEABLE = new Set<AlignChange>(['nudge', 'zoom', 'wheel']);

/** Undo for alignment changes, one stack per screen + platform. */
export class AlignHistory {
  private stacks = new Map<string, { align: Align; kind: AlignChange; at: number }[]>();
  constructor(private limit = 50, private mergeMs = 700) {}

  /** Call before applying a change, with the alignment as it was. */
  record(key: string, before: Align, kind: AlignChange, now = Date.now()) {
    const st = this.stacks.get(key) ?? [];
    const last = st[st.length - 1];
    if (last && MERGEABLE.has(kind) && last.kind === kind && now - last.at <= this.mergeMs) {
      last.at = now;
      return;
    }
    st.push({ align: { ...before }, kind, at: now });
    if (st.length > this.limit) st.shift();
    this.stacks.set(key, st);
  }

  /** The alignment before the last change, or undefined when there's nothing to undo. */
  undo(key: string): Align | undefined {
    const st = this.stacks.get(key);
    const e = st?.pop();
    return e ? { ...e.align } : undefined;
  }

  size(key: string): number {
    return this.stacks.get(key)?.length ?? 0;
  }
}
