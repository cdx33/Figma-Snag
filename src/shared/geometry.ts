import type { Align, Box, Platform } from './types';

/** Status bar height in design px (iOS points / Android dp). */
export const STATUS_BAR: Record<Platform, number> = { ios: 47, android: 24 };

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** Box with a margin around it, clamped to the screen. */
export function cropAround(box: Box, frameW: number, frameH: number, margin = 24): Box {
  const x = clamp(Math.floor(box.x - margin), 0, frameW);
  const y = clamp(Math.floor(box.y - margin), 0, frameH);
  const r = clamp(Math.ceil(box.x + box.width + margin), 0, frameW);
  const b = clamp(Math.ceil(box.y + box.height + margin), 0, frameH);
  return { x, y, width: Math.max(1, r - x), height: Math.max(1, b - y) };
}

/**
 * The screenshot is drawn on top of the design at (dx, dy), its width fitted to the
 * screen width and multiplied by `scale`. Returns screenshot px per design px.
 */
export function shotPxPerDesignPx(shotW: number, frameW: number, align: Align): number {
  return shotW / (frameW * align.scale);
}

/** Maps a region in design px to the matching region in screenshot px. */
export function designToShot(r: Box, shotW: number, frameW: number, align: Align): Box {
  const k = shotPxPerDesignPx(shotW, frameW, align);
  return { x: (r.x - align.dx) * k, y: (r.y - align.dy) * k, width: r.width * k, height: r.height * k };
}

/** Maps a screenshot pixel to design px. */
export function shotToDesign(px: number, py: number, shotW: number, frameW: number, align: Align): { x: number; y: number } {
  const k = shotPxPerDesignPx(shotW, frameW, align);
  return { x: px / k + align.dx, y: py / k + align.dy };
}

/** Size that fits within maxW × maxH (never upscales), rounded to whole px. */
export function fitWithin(w: number, h: number, maxW: number, maxH = Infinity): { width: number; height: number } {
  const s = Math.min(1, maxW / w, maxH / h);
  return { width: Math.max(1, Math.round(w * s)), height: Math.max(1, Math.round(h * s)) };
}

/** Layout for an export image: panels side by side with a gap, total width ≤ maxW. */
export function sideBySide(panels: { width: number; height: number }[], gap = 16, maxW = 1200) {
  const h = Math.max(...panels.map((p) => p.height));
  // normalise heights, then scale the whole strip to the width limit
  const widths = panels.map((p) => (p.width * h) / p.height);
  const raw = widths.reduce((a, b) => a + b, 0) + gap * (panels.length - 1);
  const s = Math.min(1, maxW / raw);
  let x = 0;
  const rects = widths.map((w) => {
    const r = { x: Math.round(x), y: 0, width: Math.round(w * s), height: Math.round(h * s) };
    x += w * s + gap * s;
    return r;
  });
  return { width: Math.min(maxW, Math.round(raw * s)), height: Math.round(h * s), rects };
}
