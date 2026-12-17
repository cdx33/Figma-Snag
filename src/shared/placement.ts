import type { Rect } from './layout';

/**
 * Window placement maths. Every window position here is in CANVAS units: the space that
 * figma.ui.reposition, showUI({ position }) and figma.ui.getPosition().canvasSpace use.
 * Working in canvas space means Figma's side panels, toolbar and app chrome cancel out.
 * Only the plugin window's own chrome (title bar, border) is in screen px and has to be
 * converted: canvas = px / zoom.
 */

export type Placement = 'float' | 'dock' | 'snap';
export const PLACEMENTS: readonly Placement[] = ['float', 'dock', 'snap'];

/**
 * The plugin window's chrome in screen px. Figma's UI3 plugin window has a 40 px header
 * (title + close button) above the iframe and a 1 px border around it. These can't be
 * read from plugin code, so they are documented defaults; the user's one-time
 * "Fine-tune" nudge (`offset`) corrects them per machine.
 */
export const CHROME_DEFAULT = { titleBar: 40, border: 1 };
/**
 * Height of Figma Snag's own header (two rows), the same in Float, Dock and Snap (px).
 * In Snap it sits directly above the frame, so it is part of the offset.
 */
export const HEADER_H = 68;
/** Width of the Snags / Settings column in Snap (px). */
export const SIDE_W = 320;
/** Snap window never gets narrower than this; extra width goes to the build pane (px). */
export const SNAP_MIN_W = 320;
/** Smallest pane height worth showing (px). */
export const MIN_PANE_H = 120;
/** The design pane must be at least this wide on screen to snap (px). */
export const MIN_PANE = 120;
/** The build pane keeps at least this width, even if the design pane is clipped (px). */
export const MIN_BUILD = 160;

export interface Offset {
  dx: number;
  dy: number;
}
export interface Chrome {
  titleBar: number;
  border: number;
}

/** What the UI needs to draw the panes: sizes in px, scroll in px at `scale`. */
export interface SnapView {
  frameId: string;
  /** CSS px per design px (= canvas zoom). */
  scale: number;
  designW: number;
  buildW: number;
  paneH: number;
  /** How much of the frame is clipped at the left/top (px at `scale`). */
  scrollX: number;
  scrollY: number;
  /** The whole frame at `scale` (px), so a resize can grow the design pane back. */
  fullW: number;
  fullH: number;
  /** Snags / Settings column: added beside the build pane, drawn over it, or closed. */
  side: 'none' | 'beside' | 'overlay';
  sideW: number;
  header: number;
}

export type Size = { width: number; height: number };

export type SnapResult =
  | { ok: true; window: Rect; view: SnapView; clamped: boolean }
  | { ok: false; reason: 'too-small' | 'offscreen' };

export const SNAP_MESSAGES = {
  'no-selection': 'Select a screen first.',
  'no-reposition': 'This Figma version can’t move plugin windows, so Snap isn’t available.',
  'too-small': 'Zoom in to snap — the screen is too small on the canvas.',
  offscreen: 'Scroll the screen into view to snap.',
  imprecise: 'Couldn’t align exactly — opened beside the screen.',
} as const;

/**
 * Where the plugin window goes so its design pane sits exactly over `frame`
 * (same scale as the canvas), with the build pane directly to its right and the
 * toolbar above. Clamped to the visible viewport; clipped parts become scroll offsets.
 */
export function snapLayout(input: {
  frame: Rect & { id?: string };
  viewport: Rect;
  zoom: number;
  chrome?: Chrome;
  offset?: Offset;
  /** Open the Snags / Settings column. */
  side?: boolean;
  /** Remembered Snap size (panes only): the window is at most this big. */
  cap?: Size;
}): SnapResult {
  const { frame, viewport: vp } = input;
  const z = input.zoom > 0 ? input.zoom : 1;
  const chrome = input.chrome ?? CHROME_DEFAULT;
  const off = input.offset ?? { dx: 0, dy: 0 };
  // Distance from the window's outer top-left to the panes' top-left, in px:
  // border on the left; Figma's title bar + our header on top.
  const left = chrome.border - off.dx;
  const titleH = chrome.titleBar - off.dy;
  const top = titleH + HEADER_H;

  const fw = frame.width * z, fh = frame.height * z;
  if (fw < MIN_PANE) return { ok: false, reason: 'too-small' };
  const vr = vp.x + vp.width, vb = vp.y + vp.height;
  if (frame.x >= vr || frame.x + frame.width <= vp.x || frame.y >= vb || frame.y + frame.height <= vp.y) {
    return { ok: false, reason: 'offscreen' };
  }

  const idealX = frame.x - left / z, idealY = frame.y - top / z;
  const x = Math.max(idealX, vp.x), y = Math.max(idealY, vp.y);
  const scrollX = (x - idealX) * z, scrollY = (y - idealY) * z;

  const roomW = (vr - x) * z - 2 * chrome.border;
  const roomH = (vb - y) * z - titleH - chrome.border;
  const availW = input.cap ? Math.min(roomW, input.cap.width) : roomW;
  const availH = input.cap ? Math.min(roomH, input.cap.height) : roomH;
  const designFull = fw - scrollX;
  const paneHFull = fh - scrollY;
  if (designFull <= 0 || paneHFull <= 0 || availW < MIN_PANE + MIN_BUILD || availH < HEADER_H + 80) {
    return { ok: false, reason: 'offscreen' };
  }

  let designW = designFull, buildW = designFull;
  if (designW + buildW > availW) {
    buildW = Math.max(MIN_BUILD, availW - designW);
    designW = availW - buildW;
  }
  if (designW + buildW < SNAP_MIN_W) buildW = Math.min(SNAP_MIN_W, availW) - designW;
  const panesW = designW + buildW;
  const side: SnapView['side'] = !input.side ? 'none' : roomW - panesW >= SIDE_W ? 'beside' : 'overlay';
  const paneH = Math.max(Math.min(paneHFull, availH - HEADER_H), Math.min(MIN_PANE_H, availH - HEADER_H));
  const r = (n: number) => Math.round(n);
  const view: SnapView = {
    frameId: frame.id ?? '',
    scale: z,
    designW: r(designW),
    buildW: r(buildW),
    paneH: r(paneH),
    scrollX: r(scrollX),
    scrollY: r(scrollY),
    fullW: r(fw),
    fullH: r(fh),
    side,
    sideW: side === 'none' ? 0 : side === 'beside' ? SIDE_W : Math.min(SIDE_W, r(panesW)),
    header: HEADER_H,
  };
  const clamped = x !== idealX || y !== idealY || paneH < paneHFull || designW < designFull || buildW < designFull;
  const width = view.designW + view.buildW + (side === 'beside' ? SIDE_W : 0);
  return { ok: true, window: { x, y, width, height: view.paneH + HEADER_H }, view, clamped };
}

/**
 * The user resized the Snap window: keep the scale and the design pane pinned to the
 * frame (it clips and scrolls rather than shrinking). The build pane gives way first,
 * down to MIN_BUILD; the side column turns into an overlay when there's no room beside.
 */
export function resizeSnapView(view: SnapView, size: Size, shift: { x: number; y: number } = { x: 0, y: 0 }): SnapView {
  const W = Math.max(0, Math.round(size.width)), H = Math.max(0, Math.round(size.height));
  // A left/top drag moved the panes' corner by `shift` px: scroll by the same amount so the
  // design stays exactly over the frame (clampSnapShift keeps it within the frame).
  const scrollX = Math.max(0, Math.round(view.scrollX + shift.x)), scrollY = Math.max(0, Math.round(view.scrollY + shift.y));
  let side = view.side;
  const designMax = Math.max(0, view.fullW - scrollX);
  if (side === 'beside' && W - SIDE_W < Math.min(view.designW, designMax) + MIN_BUILD) side = 'overlay';
  const panesW = W - (side === 'beside' ? SIDE_W : 0);
  const buildW = Math.min(panesW, Math.max(MIN_BUILD, panesW - designMax));
  const designW = Math.max(0, panesW - buildW);
  return {
    ...view,
    scrollX,
    scrollY,
    designW,
    buildW: panesW - designW,
    paneH: Math.max(0, H - view.header),
    side,
    sideW: side === 'none' ? 0 : side === 'beside' ? SIDE_W : Math.min(SIDE_W, panesW),
  };
}

/**
 * Snap, left/top drag: the window may grow left/up only as far as the frame's clipped part
 * (scroll can't go below 0), and shrink only while some of the frame stays in view.
 * Returns the allowed shift and the size that goes with it.
 */
export function clampSnapShift(view: SnapView, size: Size, shift: { x: number; y: number }): { size: Size; shift: { x: number; y: number } } {
  const x = Math.min(Math.max(shift.x, -view.scrollX), Math.max(0, view.fullW - view.scrollX - 1));
  const y = Math.min(Math.max(shift.y, -view.scrollY), Math.max(0, view.fullH - view.scrollY - 1));
  return { size: { width: size.width - (x - shift.x), height: size.height - (y - shift.y) }, shift: { x, y } };
}

/** Did reposition land where asked? Compares in screen px. */
export function isPrecise(requested: { x: number; y: number }, actual: { x: number; y: number } | undefined, zoom: number, tolPx = 1.5): boolean {
  if (!actual) return false;
  const z = zoom > 0 ? zoom : 1;
  return Math.abs(requested.x - actual.x) * z <= tolPx && Math.abs(requested.y - actual.y) * z <= tolPx;
}

/** Fallback: a Float window just right of the frame, tops aligned, kept inside the viewport. */
export function besideRect(frame: Rect, viewport: Rect, zoom: number, size: { width: number; height: number }, gapPx = 16): { x: number; y: number } {
  const z = zoom > 0 ? zoom : 1;
  const w = (size.width + 2 * CHROME_DEFAULT.border) / z;
  const hgt = (size.height + CHROME_DEFAULT.titleBar + CHROME_DEFAULT.border) / z;
  let x = frame.x + frame.width + gapPx / z;
  if (x + w > viewport.x + viewport.width) x = viewport.x + viewport.width - w;
  let y = frame.y - CHROME_DEFAULT.titleBar / z;
  if (y + hgt > viewport.y + viewport.height) y = viewport.y + viewport.height - hgt;
  return { x: Math.max(viewport.x, x), y: Math.max(viewport.y, y) };
}

// ---------- mode switching ----------

export interface Geometry {
  width: number;
  height: number;
  pos?: { x: number; y: number };
}
export interface PlacementState {
  mode: Placement;
  /** The Float window's size/position, saved while in Dock or Snap. */
  float?: Geometry;
}

/**
 * Leaving Float remembers the Float geometry; Dock ↔ Snap keeps it; returning to Float
 * hands it back as `restore`.
 */
export function switchPlacement(state: PlacementState, to: Placement, current: Geometry): { state: PlacementState; restore?: Geometry } {
  if (to === 'float') {
    if (state.mode === 'float') return { state: { mode: 'float' } };
    return { state: { mode: 'float' }, restore: state.float };
  }
  const float = state.mode === 'float' ? { ...current } : state.float;
  return { state: { mode: to, float } };
}

/** Snap couldn't be applied: end up in Float (restoring its geometry if we had left it). */
export function afterSnapFailure(state: PlacementState, current: Geometry): { state: PlacementState; restore?: Geometry } {
  return switchPlacement(state, 'float', current);
}

export type PlacementOnOpen = Placement | 'last';

export function resolveOpenPlacement(onOpen: PlacementOnOpen, last: Placement | undefined): Placement {
  return onOpen === 'last' ? last ?? 'float' : onOpen;
}

export const PLACEMENT_LABEL: Record<Placement, string> = { float: 'Float', dock: 'Dock right', snap: 'Snap to screen' };
