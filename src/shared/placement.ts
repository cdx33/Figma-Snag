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
/** Height of the slim toolbar above the panes in Snap mode (px). */
export const SNAP_TOOLBAR = 32;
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
  toolbar: number;
}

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
}): SnapResult {
  const { frame, viewport: vp } = input;
  const z = input.zoom > 0 ? input.zoom : 1;
  const chrome = input.chrome ?? CHROME_DEFAULT;
  const off = input.offset ?? { dx: 0, dy: 0 };
  // Distance from the window's outer top-left to the panes' top-left, in px.
  const left = chrome.border - off.dx;
  const titleH = chrome.titleBar - off.dy;
  const top = titleH + SNAP_TOOLBAR;

  const fw = frame.width * z, fh = frame.height * z;
  if (fw < MIN_PANE) return { ok: false, reason: 'too-small' };
  const vr = vp.x + vp.width, vb = vp.y + vp.height;
  if (frame.x >= vr || frame.x + frame.width <= vp.x || frame.y >= vb || frame.y + frame.height <= vp.y) {
    return { ok: false, reason: 'offscreen' };
  }

  const idealX = frame.x - left / z, idealY = frame.y - top / z;
  const x = Math.max(idealX, vp.x), y = Math.max(idealY, vp.y);
  const scrollX = (x - idealX) * z, scrollY = (y - idealY) * z;

  const availW = (vr - x) * z - 2 * chrome.border;
  const availH = (vb - y) * z - titleH - chrome.border;
  const designFull = fw - scrollX;
  const paneHFull = fh - scrollY;
  if (designFull <= 0 || paneHFull <= 0 || availW < MIN_PANE + MIN_BUILD || availH < SNAP_TOOLBAR + 80) {
    return { ok: false, reason: 'offscreen' };
  }

  let designW = designFull, buildW = designFull;
  if (designW + buildW > availW) {
    buildW = Math.max(MIN_BUILD, availW - designW);
    designW = availW - buildW;
  }
  const paneH = Math.min(paneHFull, availH - SNAP_TOOLBAR);
  const r = (n: number) => Math.round(n);
  const view: SnapView = {
    frameId: frame.id ?? '',
    scale: z,
    designW: r(designW),
    buildW: r(buildW),
    paneH: r(paneH),
    scrollX: r(scrollX),
    scrollY: r(scrollY),
    toolbar: SNAP_TOOLBAR,
  };
  const clamped = x !== idealX || y !== idealY || paneH < paneHFull || designW < designFull || buildW < designFull;
  return { ok: true, window: { x, y, width: view.designW + view.buildW, height: view.paneH + SNAP_TOOLBAR }, view, clamped };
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
