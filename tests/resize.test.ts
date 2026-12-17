import { describe, expect, it } from 'vitest';
import { HEADER_H, MIN_PANE_H } from '../src/shared/placement';
import { DIRS, dragResize, forget, keepInside, loadSizes, minSizeFor, remember, sizeFor } from '../src/shared/resize';

const START = { width: 400, height: 600 };

describe('dragResize — 8 directions', () => {
  const d = { dx: 50, dy: 80 };
  it('edges change one dimension; corners both', () => {
    expect(dragResize(START, d, 'e')).toEqual({ width: 450, height: 600, shiftX: 0, shiftY: 0 });
    expect(dragResize(START, d, 's')).toEqual({ width: 400, height: 680, shiftX: 0, shiftY: 0 });
    expect(dragResize(START, d, 'se')).toEqual({ width: 450, height: 680, shiftX: 0, shiftY: 0 });
  });

  it('left/top edges resize and move: the opposite edge stays put', () => {
    // Dragging the left edge 50 px right: 50 px narrower, left edge moves 50 px right.
    expect(dragResize(START, d, 'w')).toEqual({ width: 350, height: 600, shiftX: 50, shiftY: 0 });
    expect(dragResize(START, { dx: -60, dy: -40 }, 'n')).toEqual({ width: 400, height: 640, shiftX: 0, shiftY: -40 });
    expect(dragResize(START, { dx: -60, dy: -40 }, 'nw')).toEqual({ width: 460, height: 640, shiftX: -60, shiftY: -40 });
    expect(dragResize(START, { dx: -60, dy: 40 }, 'sw')).toEqual({ width: 460, height: 640, shiftX: -60, shiftY: 0 });
    expect(dragResize(START, { dx: 60, dy: -40 }, 'ne')).toEqual({ width: 460, height: 640, shiftX: 0, shiftY: -40 });
    for (const dir of DIRS) {
      const r = dragResize(START, { dx: -33, dy: 27 }, dir);
      // right edge = shiftX + width stays at START.width unless the right edge is dragged
      if (!dir.includes('e')) expect(r.shiftX + r.width).toBe(START.width);
      if (!dir.includes('s')) expect(r.shiftY + r.height).toBe(START.height);
    }
  });

  it('never goes below 320×480 — and the window does not walk at the minimum', () => {
    expect(dragResize(START, { dx: -500, dy: -500 }, 'se')).toMatchObject({ width: 320, height: 480 });
    expect(dragResize(START, { dx: 500, dy: 500 }, 'nw')).toEqual({ width: 320, height: 480, shiftX: 80, shiftY: 120 });
    expect(dragResize(START, { dx: 900, dy: 0 }, 'w').shiftX).toBe(80);
  });

  it('Snap may be shorter than 480 (header + 120 px pane), but not narrower than 320', () => {
    expect(minSizeFor('float')).toEqual({ width: 320, height: 480 });
    expect(minSizeFor('dock')).toEqual({ width: 320, height: 480 });
    expect(minSizeFor('snap')).toEqual({ width: 320, height: HEADER_H + MIN_PANE_H });
    expect(dragResize({ width: 376, height: 474 }, { dx: -80, dy: 0 }, 'se', minSizeFor('snap'))).toMatchObject({ width: 320, height: 474 });
  });

  it('rounds, ignores NaN and respects a maximum', () => {
    expect(dragResize(START, { dx: 10.6, dy: NaN }, 'se')).toMatchObject({ width: 411, height: 600 });
    expect(dragResize(START, { dx: 9000, dy: 0 }, 'e', undefined, { width: 1200, height: 900 }).width).toBe(1200);
  });
});

describe('keepInside — Figma keeps plugin windows inside the canvas', () => {
  const vp = { x: 0, y: 0, width: 1000, height: 800 };
  it('a window growing past the right edge shifts left instead', () => {
    // 600 px wide + 2 px border at zoom 1, placed at x 500 → right edge 1102 > 1000.
    expect(keepInside({ x: 500, y: 10 }, { width: 600, height: 400 }, vp, 1)).toEqual({ x: 398, y: 10 });
  });
  it('works in canvas units at other zooms; bottom too; never past the top-left', () => {
    expect(keepInside({ x: 0, y: 500 }, { width: 400, height: 700 }, vp, 2)).toEqual({ x: 0, y: 800 - (700 + 41) / 2 });
    expect(keepInside({ x: 50, y: 50 }, { width: 3000, height: 3000 }, vp, 1)).toEqual({ x: 0, y: 0 });
    expect(keepInside({ x: 50, y: 50 }, { width: 300, height: 300 }, vp, 1)).toEqual({ x: 50, y: 50 });
  });
});

describe('size memory per placement', () => {
  it('Float and Dock remember their sizes separately; Snap never does', () => {
    let m = remember({}, 'float', { width: 420, height: 700 });
    m = remember(m, 'dock', { width: 360, height: 900 });
    m = remember(m, 'snap', { width: 700, height: 500 });
    const fb = { width: 1, height: 1 };
    expect(sizeFor(m, 'float', fb)).toEqual({ width: 420, height: 700 });
    expect(sizeFor(m, 'dock', fb)).toEqual({ width: 360, height: 900 });
    expect(sizeFor(m, 'snap', fb)).toEqual(fb);
    expect(Object.keys(m).sort()).toEqual(['dock', 'float']);
    expect(forget(m, 'snap')).toBe(m);
  });

  it('remember does not mutate; forget resets one placement only', () => {
    const a = remember({}, 'float', { width: 420, height: 700 });
    const b = remember(a, 'dock', { width: 360, height: 900 });
    expect(a.dock).toBeUndefined();
    const c = forget(b, 'dock');
    expect(c).toEqual({ float: { width: 420, height: 700 } });
    expect(sizeFor(c, 'dock', { width: 380, height: 640 })).toEqual({ width: 380, height: 640 });
  });

  it('migrates the v2 ui-size to Float and drops garbage', () => {
    expect(loadSizes(undefined, { width: 500, height: 700 })).toEqual({ float: { width: 500, height: 700 } });
    expect(loadSizes({ float: { width: 410, height: 650 } }, { width: 500, height: 700 }).float).toEqual({ width: 410, height: 650 });
    expect(loadSizes({ dock: { width: 'x' }, snap: null, float: { width: NaN, height: 1 } })).toEqual({});
  });

  it('drops a Snap size saved by v2.2/v2.3 (Snap now always fits the frame)', () => {
    expect(loadSizes({ float: { width: 410, height: 650 }, snap: { width: 500, height: 400 } })).toEqual({ float: { width: 410, height: 650 } });
  });
});
