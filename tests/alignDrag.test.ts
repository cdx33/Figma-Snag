import { describe, expect, it } from 'vitest';
import {
  AlignHistory, buildRect, centreOf, clampAlign, DRAG_THRESHOLD, hitTest, lockAxis, MIN_VISIBLE, moveAlign, pastThreshold,
  resetAlign, scaleAbout, scaleFromHandle, snapEdges, wheelFactor,
} from '../src/shared/alignDrag';
import { type Align, DEFAULT_ALIGN } from '../src/shared/types';

const frame = { width: 375, height: 812 };
const shot = { width: 750, height: 1624 }; // same aspect ratio as the frame, 2×
const at = (dx: number, dy: number, scale = 1): Align => ({ ...DEFAULT_ALIGN, dx, dy, scale });

describe('drag threshold and axis lock', () => {
  it('needs 4 px of travel before a press becomes a drag', () => {
    expect(DRAG_THRESHOLD).toBe(4);
    expect(pastThreshold(3, 0)).toBe(false);
    expect(pastThreshold(2, 2)).toBe(false); // 2.83 px
    expect(pastThreshold(4, 0)).toBe(true);
    expect(pastThreshold(-3, -3)).toBe(true); // 4.24 px
  });
  it('Shift keeps only the larger axis', () => {
    expect(lockAxis({ x: 30, y: 8 })).toEqual({ x: 30, y: 0 });
    expect(lockAxis({ x: -5, y: -20 })).toEqual({ x: 0, y: -20 });
  });
});

describe('moving', () => {
  it('moves by screen px ÷ zoom, rounded to ½ design px', () => {
    expect(moveAlign(at(0, 0), { x: 30, y: 20 }, 1, frame, shot, { noSnap: true }).align).toMatchObject({ dx: 30, dy: 20 });
    expect(moveAlign(at(0, 0), { x: 30, y: 20 }, 2, frame, shot, { noSnap: true }).align).toMatchObject({ dx: 15, dy: 10 });
    expect(moveAlign(at(10, 10), { x: 33, y: -7 }, 2, frame, shot, { noSnap: true }).align).toMatchObject({ dx: 26.5, dy: 6.5 });
  });
  it('Shift locks to horizontal or vertical', () => {
    expect(moveAlign(at(10, 10), { x: 40, y: 12 }, 1, frame, shot, { lock: true }).align).toMatchObject({ dx: 50, dy: 10 });
    expect(moveAlign(at(10, 10), { x: 5, y: -30 }, 1, frame, shot, { lock: true }).align).toMatchObject({ dx: 10, dy: -20 });
  });
  it('keeps the other fields (scale, status bar)', () => {
    const a = { ...at(0, 0, 1.2), skipStatusBar: true };
    expect(moveAlign(a, { x: 50, y: 50 }, 1, frame, shot).align).toMatchObject({ scale: 1.2, skipStatusBar: true });
  });
});

describe('snapping to the design edges', () => {
  it('snaps the left and top edges within 4 screen px', () => {
    const r = moveAlign(at(10, 10), { x: -7, y: -13 }, 1, frame, shot); // → left 3, top −3
    expect(r.align).toMatchObject({ dx: 0, dy: 0 });
    expect(r.guides).toEqual({ x: [0, 375], y: [0] }); // at scale 1 the right edge lines up too
    expect(moveAlign(at(10, 10), { x: -5, y: 0 }, 1, frame, shot).align.dx).toBe(5); // 5 px away: no snap
  });
  it('threshold is in screen px, so it shrinks in design px when zoomed in', () => {
    // At 2×: 3 design px from the edge = 6 screen px → no snap; 1 design px = 2 screen px → snaps.
    expect(moveAlign(at(10, 30), { x: -14, y: 0 }, 2, frame, shot).align.dx).toBe(3);
    expect(moveAlign(at(10, 30), { x: -18, y: 0 }, 2, frame, shot).align.dx).toBe(0);
    // At 0.5×: 6 design px = 3 screen px → snaps.
    expect(moveAlign(at(10, 30), { x: -2, y: 0 }, 0.5, frame, shot).align.dx).toBe(0);
  });
  it('snaps the right edge for a scaled screenshot', () => {
    const r = snapEdges(at(-35, 40, 1.1), frame, shot, 1); // width 412.5 → right edge 377.5, 2.5 px off
    expect(r.align.dx).toBeCloseTo(375 - 412.5);
    expect(r.guides.x).toEqual([375]);
    expect(r.snapped).toEqual({ x: true, y: false });
  });
  it('Cmd/Ctrl turns snapping off', () => {
    expect(moveAlign(at(10, 10), { x: -8, y: -8 }, 1, frame, shot, { noSnap: true }).align).toMatchObject({ dx: 2, dy: 2 });
  });
  it('a locked drag only snaps along its own axis', () => {
    const r = moveAlign(at(10, 2), { x: -8, y: 1 }, 1, frame, shot, { lock: true });
    expect(r.align).toMatchObject({ dx: 0, dy: 2 });
  });
});

describe('bounds', () => {
  it('keeps at least 24 design px of the screenshot over the frame', () => {
    const far = moveAlign(at(0, 0), { x: 5000, y: 5000 }, 1, frame, shot).align;
    expect(far).toMatchObject({ dx: frame.width - MIN_VISIBLE, dy: frame.height - MIN_VISIBLE });
    const back = moveAlign(at(0, 0), { x: -5000, y: -5000 }, 1, frame, shot).align;
    expect(back).toMatchObject({ dx: MIN_VISIBLE - 375, dy: MIN_VISIBLE - 812 });
    expect(clampAlign(at(0, 0, 50), frame, shot).scale).toBe(5);
    expect(clampAlign(at(0, 0, 0.01), frame, shot).scale).toBe(0.2);
  });
});

describe('scaling', () => {
  it('a corner handle keeps the aspect ratio and anchors the opposite corner', () => {
    const se = scaleFromHandle(at(0, 0), 'se', { x: 37.5, y: 0 }, 1, frame, shot);
    expect(se).toMatchObject({ scale: 1.1, dx: 0, dy: 0 });
    const nw = scaleFromHandle(at(0, 0), 'nw', { x: -37.5, y: -10 }, 1, frame, shot);
    const r = buildRect(nw, 375, shot);
    expect(nw.scale).toBe(1.1);
    expect(r.x + r.width).toBeCloseTo(375, 1); // right edge fixed
    expect(r.y + r.height).toBeCloseTo(812, 1); // bottom edge fixed
    const ne = scaleFromHandle(at(0, 0), 'ne', { x: 0, y: 81.2 }, 1, frame, shot); // down on a top handle = smaller
    expect(ne.scale).toBe(0.9);
    expect(ne.dx).toBe(0);
    expect(buildRect(ne, 375, shot).y + buildRect(ne, 375, shot).height).toBeCloseTo(812, 1);
  });
  it('the axis that moved more decides', () => {
    expect(scaleFromHandle(at(0, 0), 'se', { x: 3.75, y: 162.4 }, 1, frame, shot).scale).toBe(1.2);
  });
  it('Alt scales from the centre (twice the change, centre fixed)', () => {
    const a = scaleFromHandle(at(0, 0), 'se', { x: 18.75, y: 0 }, 1, frame, shot, { fromCentre: true });
    expect(a.scale).toBe(1.1);
    const c0 = centreOf(at(0, 0), 375, shot), c1 = centreOf(a, 375, shot);
    expect(c1.x).toBeCloseTo(c0.x, 1);
    expect(c1.y).toBeCloseTo(c0.y, 1);
  });
  it('zoom: drag distance converts with z', () => {
    expect(scaleFromHandle(at(0, 0), 'se', { x: 75, y: 0 }, 2, frame, shot).scale).toBe(1.1);
  });
  it('scaling about a point keeps that point fixed (wheel at the pointer)', () => {
    const p = { x: 100, y: 200 };
    const a = scaleAbout(at(10, 20), 1.5, p, frame, shot);
    expect(a.scale).toBe(1.5);
    // The screenshot pixel under p before is under p after.
    const before = { u: (p.x - 10) / 1, v: (p.y - 20) / 1 };
    expect((p.x - a.dx) / 1.5).toBeCloseTo(before.u, 1);
    expect((p.y - a.dy) / 1.5).toBeCloseTo(before.v, 1);
  });
  it('wheel: up enlarges, down shrinks, line/page modes are normalised, limits hold', () => {
    expect(wheelFactor(-100)).toBeGreaterThan(1);
    expect(wheelFactor(100)).toBeLessThan(1);
    expect(wheelFactor(3, 1)).toBeCloseTo(wheelFactor(48));
    expect(scaleAbout(at(0, 0, 4.9), wheelFactor(-200), { x: 0, y: 0 }, frame, shot).scale).toBe(5);
  });
  it('reset: no offset, frame width; Skip status bar stays', () => {
    expect(resetAlign({ dx: 12, dy: -3, scale: 1.3, skipStatusBar: true })).toEqual({ dx: 0, dy: 0, scale: 1, skipStatusBar: true });
  });
});

describe('hit testing', () => {
  const r = buildRect(at(10, 20), 375, shot);
  it('corners first (within 8 screen px), then the image', () => {
    expect(hitTest({ x: 10, y: 20 }, r, 1)).toBe('nw');
    expect(hitTest({ x: 10 + 375 + 6, y: 20 - 6 }, r, 1)).toBe('ne');
    expect(hitTest({ x: 14, y: 20 + 812 }, r, 1)).toBe('sw');
    expect(hitTest({ x: 385, y: 832 }, r, 1)).toBe('se');
    expect(hitTest({ x: 200, y: 400 }, r, 1)).toBe('body');
    expect(hitTest({ x: 5, y: 400 }, r, 1)).toBeNull();
  });
  it('handle size is in screen px', () => {
    expect(hitTest({ x: 16, y: 26 }, r, 1)).toBe('nw');
    expect(hitTest({ x: 16, y: 26 }, r, 2)).toBe('body'); // 6 design px = 12 screen px at 2×
  });
});

describe('undo history', () => {
  it('undoes changes in reverse, per screen + platform', () => {
    const h = new AlignHistory();
    h.record('a', at(0, 0), 'drag', 0);
    h.record('a', at(5, 5), 'drag', 100);
    h.record('b', at(9, 9), 'drag', 100);
    expect(h.undo('a')).toEqual(at(5, 5));
    expect(h.undo('a')).toEqual(at(0, 0));
    expect(h.undo('a')).toBeUndefined();
    expect(h.undo('b')).toEqual(at(9, 9));
  });
  it('merges a burst of arrow nudges or wheel steps into one step', () => {
    const h = new AlignHistory();
    h.record('k', at(0, 0), 'nudge', 0);
    h.record('k', at(1, 0), 'nudge', 300);
    h.record('k', at(2, 0), 'nudge', 900); // 600 ms after the last one: still the same burst
    h.record('k', at(3, 0), 'nudge', 2000); // a new burst
    expect(h.size('k')).toBe(2);
    expect(h.undo('k')).toEqual(at(3, 0));
    expect(h.undo('k')).toEqual(at(0, 0));
    h.record('k', at(0, 0), 'drag', 0);
    h.record('k', at(1, 0), 'drag', 10); // drags never merge
    expect(h.size('k')).toBe(2);
  });
  it('keeps at most 50 steps', () => {
    const h = new AlignHistory();
    for (let i = 0; i < 60; i++) h.record('k', at(i, 0), 'drag', i * 1000);
    expect(h.size('k')).toBe(50);
  });
});
