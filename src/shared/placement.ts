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
  /** The whole frame at `scale` (px). */
  fullW: number;
  fullH: number;
  /** The frame in design px (so the panes can be re-fitted to any window size). */
  frameW: number;
  frameH: number;
  /**
   * The user resized the snapped window: the panes are zoomed to fit (`scale` is no longer
   * the canvas zoom) and no longer line up with the canvas until the next snap.
   */
  resized?: boolean;
  /**
   * 2: design pane + build pane (Side by side). 1: design pane only — Overlay / Difference
   * draw the build screenshot on top of it, so there's no build pane (buildW = 0).
   */
  panes: 1 | 2;
  /** Snags / Settings column: added beside the panes, drawn over them, or closed. */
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
 * toolbar above. The window is the frame's on-screen size (twice: design + build, plus the
 * side column) — only the visible viewport limits it; clipped parts become scroll offsets.
 */
export function snapLayout(input: {
  frame: Rect & { id?: string };
  viewport: Rect;
  zoom: number;
  chrome?: Chrome;
  offset?: Offset;
  /** Open the Snags / Settings column. */
  side?: boolean;
  /** 1 = design pane only (Overlay / Difference). Default 2 (Side by side). */
  panes?: 1 | 2;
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
  const availW = roomW, availH = roomH;
  const designFull = fw - scrollX;
  const paneHFull = fh - scrollY;
  if (designFull <= 0 || paneHFull <= 0 || availW < MIN_PANE + MIN_BUILD || availH < HEADER_H + 80) {
    return { ok: false, reason: 'offscreen' };
  }

  const panes = input.panes === 1 ? 1 : 2;
  let designW = designFull, buildW = designFull;
  if (panes === 1) {
    // One pane: the frame's on-screen width (past 320 px: background right of the frame).
    buildW = 0;
    designW = Math.min(availW, Math.max(designFull, SNAP_MIN_W));
  } else {
    if (designW + buildW > availW) {
      buildW = Math.max(MIN_BUILD, availW - designW);
      designW = availW - buildW;
    }
    if (designW + buildW < SNAP_MIN_W) buildW = Math.min(SNAP_MIN_W, availW) - designW;
  }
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
    frameW: frame.width,
    frameH: frame.height,
    panes,
    side,
    sideW: side === 'none' ? 0 : side === 'beside' ? SIDE_W : Math.min(SIDE_W, r(panesW)),
    header: HEADER_H,
  };
  const clamped = x !== idealX || y !== idealY || paneH < paneHFull || designW < designFull || (panes === 2 && buildW < designFull);
  const width = view.designW + view.buildW + (side === 'beside' ? SIDE_W : 0);
  return { ok: true, window: { x, y, width, height: view.paneH + HEADER_H }, view, clamped };
}

/**
 * The user resized the snapped window: zoom the panes to fit it (design and build the same
 * width — or the design pane alone in Overlay / Difference — frame aspect ratio kept, nothing scrolled). The side column stays beside the panes
 * while they keep SNAP_MIN_W, otherwise it's drawn over them.
 */
export function fitSnapView(view: SnapView, size: Size): SnapView {
  const W = Math.max(0, Math.round(size.width)), H = Math.max(0, Math.round(size.height));
  const side: SnapView['side'] = view.side === 'none' ? 'none' : W - SIDE_W >= SNAP_MIN_W ? 'beside' : 'overlay';
  const panesW = W - (side === 'beside' ? SIDE_W : 0);
  // Side by side: two equal panes. Overlay / Difference: one pane, the whole width.
  const designW = view.panes === 1 ? panesW : Math.floor(panesW / 2), buildW = panesW - designW;
  const paneH = Math.max(0, H - view.header);
  const fw = view.frameW > 0 ? view.frameW : 1, fh = view.frameH > 0 ? view.frameH : 1;
  const scale = Math.max(0.01, Math.min(designW / fw, paneH / fh));
  return {
    ...view,
    scale,
    designW,
    buildW,
    paneH,
    scrollX: 0,
    scrollY: 0,
    fullW: Math.round(fw * scale),
    fullH: Math.round(fh * scale),
    side,
    sideW: side === 'none' ? 0 : side === 'beside' ? SIDE_W : Math.min(SIDE_W, panesW),
    resized: true,
  };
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
