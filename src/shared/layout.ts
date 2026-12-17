import { PATH_SEPARATOR } from './tree';

export const MIN_SIZE = { width: 320, height: 480 };
export const DEFAULT_SIZE = { width: 380, height: 640 };
export const SPLIT_AT = 640;
export const DOCK_WIDTH = 380;

export type LayoutMode = 'stacked' | 'split';

/** Narrow windows stack everything; from 640 px the preview sits left of details. */
export function layoutFor(width: number): LayoutMode {
  return width >= SPLIT_AT ? 'split' : 'stacked';
}

export function clampSize(width: number, height: number, max = { width: 4000, height: 4000 }): { width: number; height: number } {
  const c = (v: number, lo: number, hi: number) => Math.round(Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo)));
  return { width: c(width, MIN_SIZE.width, max.width), height: c(height, MIN_SIZE.height, max.height) };
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Where to put a window docked to the right edge of the visible canvas.
 * `viewport` is figma.viewport.bounds (canvas units); `zoom` converts to screen px.
 * Returns the position in canvas space (what figma.ui.reposition takes) and the size in px.
 */
export function dockRect(viewport: Rect, zoom: number, width = DOCK_WIDTH): { x: number; y: number; width: number; height: number } {
  const z = zoom > 0 ? zoom : 1;
  const screenW = viewport.width * z, screenH = viewport.height * z;
  const w = Math.round(Math.min(width, Math.max(MIN_SIZE.width, screenW)));
  const hgt = Math.round(Math.max(MIN_SIZE.height, screenH));
  return { x: viewport.x + viewport.width - w / z, y: viewport.y, width: w, height: hgt };
}

/** True when a saved canvas-space position is still on screen. */
export function isInside(p: { x: number; y: number }, viewport: Rect): boolean {
  return p.x >= viewport.x && p.y >= viewport.y && p.x < viewport.x + viewport.width && p.y < viewport.y + viewport.height;
}

/**
 * Shortens "Screen › A › B › C › Label" by dropping middle segments:
 * "Screen › … › Label". Keeps as many trailing segments as fit.
 */
export function shortPath(path: string, maxChars = 40): string {
  if (path.length <= maxChars) return path;
  const parts = path.split(PATH_SEPARATOR);
  if (parts.length <= 2) return middleEllipsis(path, maxChars);
  const first = parts[0], last = parts[parts.length - 1];
  let tail = [last];
  for (let i = parts.length - 2; i > 0; i--) {
    const next = [parts[i], ...tail];
    if ([first, '…', ...next].join(PATH_SEPARATOR).length > maxChars) break;
    tail = next;
  }
  const out = [first, '…', ...tail].join(PATH_SEPARATOR);
  return out.length <= maxChars ? out : middleEllipsis(out, maxChars);
}

function middleEllipsis(s: string, max: number): string {
  if (s.length <= max) return s;
  const keep = Math.max(2, max - 1);
  const head = Math.ceil(keep / 2), tail = Math.floor(keep / 2);
  return `${s.slice(0, head)}…${s.slice(s.length - tail)}`;
}

/** Last segment of a path (the element's own name). */
export function elementName(path: string): string {
  const parts = path.split(PATH_SEPARATOR);
  return parts[parts.length - 1] || path;
}
