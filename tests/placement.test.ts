import { describe, expect, it } from 'vitest';
import {
  afterSnapFailure, besideRect, CHROME_DEFAULT, isPrecise, MIN_BUILD, resolveOpenPlacement, SNAP_TOOLBAR, snapLayout, switchPlacement,
  type PlacementState,
} from '../src/shared/placement';

const VP = { x: 0, y: 0, width: 1600, height: 1000 }; // canvas units visible
const FRAME = { id: '1:2', x: 200, y: 100, width: 375, height: 812 };
const TOP = CHROME_DEFAULT.titleBar + SNAP_TOOLBAR; // px from window top to pane top
const LEFT = CHROME_DEFAULT.border;

function ok(r: ReturnType<typeof snapLayout>) {
  if (!r.ok) throw new Error(`expected ok, got ${r.reason}`);
  return r;
}

describe('snapLayout — placement maths', () => {
  it('zoom 1: panes sit on the frame; window offset by the chrome', () => {
    const r = ok(snapLayout({ frame: FRAME, viewport: { ...VP, height: 1200 }, zoom: 1 }));
    expect(r.window).toEqual({ x: 200 - LEFT, y: 100 - TOP, width: 750, height: 812 + SNAP_TOOLBAR });
    expect(r.view).toEqual({ frameId: '1:2', scale: 1, designW: 375, buildW: 375, paneH: 812, scrollX: 0, scrollY: 0, toolbar: SNAP_TOOLBAR });
    expect(r.clamped).toBe(false);
  });

  it('zoom 0.5: sizes halve, the chrome offset doubles in canvas units', () => {
    const frame = { ...FRAME, y: 300 };
    const r = ok(snapLayout({ frame, viewport: { ...VP, height: 2000 }, zoom: 0.5 }));
    expect(r.window.x).toBeCloseTo(200 - LEFT / 0.5);
    expect(r.window.y).toBeCloseTo(300 - TOP / 0.5);
    expect(r.view).toMatchObject({ scale: 0.5, designW: 188, buildW: 188, paneH: 406 });
  });

  it('zoom 2: sizes double, the chrome offset halves in canvas units', () => {
    const vp = { x: 150, y: 50, width: 900, height: 500 }; // 1800×1000 px on screen
    const frame = { ...FRAME, x: 200, y: 100, height: 150 };
    const r = ok(snapLayout({ frame, viewport: vp, zoom: 2 }));
    expect(r.window.x).toBeCloseTo(200 - LEFT / 2);
    expect(r.window.y).toBeCloseTo(100 - TOP / 2);
    expect(r.view).toMatchObject({ scale: 2, designW: 750, buildW: 750, paneH: 300, scrollX: 0, scrollY: 0 });
  });

  it('title-bar size and the fine-tune offset shift the window by px/zoom', () => {
    const frame = { ...FRAME, y: 300 }, vp = { ...VP, height: 2000 };
    const base = ok(snapLayout({ frame, viewport: vp, zoom: 0.5 }));
    const taller = ok(snapLayout({ frame, viewport: vp, zoom: 0.5, chrome: { titleBar: 48, border: 1 } }));
    expect(base.window.y - taller.window.y).toBeCloseTo(8 / 0.5);
    const nudged = ok(snapLayout({ frame, viewport: vp, zoom: 0.5, offset: { dx: 3, dy: -2 } }));
    expect(nudged.window.x - base.window.x).toBeCloseTo(3 / 0.5);
    expect(nudged.window.y - base.window.y).toBeCloseTo(-2 / 0.5);
  });

  it('clamps to the top-left of the viewport; the clipped part becomes scroll', () => {
    const frame = { ...FRAME, x: -30, y: 20, height: 400 };
    const r = ok(snapLayout({ frame, viewport: VP, zoom: 1 }));
    expect(r.window.x).toBe(0);
    expect(r.window.y).toBe(0);
    // The pane's top is TOP px below the window top; the frame starts at 20 → 52 px hidden.
    expect(r.view.scrollY).toBe(TOP - 20);
    // The pane's left is LEFT px right of the viewport edge; the frame starts 30 px left of it.
    expect(r.view.scrollX).toBe(30 + LEFT);
    expect(r.view.designW).toBe(375 - 31);
    expect(r.view.paneH).toBe(400 - (TOP - 20));
    expect(r.clamped).toBe(true);
  });

  it('a tall frame keeps its scale and gets a clamped, scrollable height', () => {
    const frame = { ...FRAME, height: 3000 };
    const r = ok(snapLayout({ frame, viewport: VP, zoom: 1 }));
    expect(r.view.scale).toBe(1);
    expect(r.window.y + (CHROME_DEFAULT.titleBar + r.window.height + CHROME_DEFAULT.border)).toBeCloseTo(1000);
    expect(r.view.paneH).toBe(1000 - r.window.y - CHROME_DEFAULT.titleBar - CHROME_DEFAULT.border - SNAP_TOOLBAR);
    expect(r.clamped).toBe(true);
  });

  it('near the right edge the design pane narrows so the build pane keeps its minimum', () => {
    const frame = { ...FRAME, x: 1300 };
    const r = ok(snapLayout({ frame, viewport: VP, zoom: 1 }));
    const avail = 1600 - r.window.x - 2 * CHROME_DEFAULT.border;
    expect(r.view.buildW).toBe(MIN_BUILD);
    expect(r.view.designW + r.view.buildW).toBe(Math.round(avail));
    expect(r.view.designW).toBeLessThan(375);
  });

  it('refuses frames that are too small or off screen', () => {
    expect(snapLayout({ frame: FRAME, viewport: VP, zoom: 0.25 })).toEqual({ ok: false, reason: 'too-small' });
    expect(snapLayout({ frame: { ...FRAME, x: 2000 }, viewport: VP, zoom: 1 })).toEqual({ ok: false, reason: 'offscreen' });
    expect(snapLayout({ frame: { ...FRAME, y: -900 }, viewport: VP, zoom: 1 })).toEqual({ ok: false, reason: 'offscreen' });
  });
});

describe('precision and fallback', () => {
  it('compares in screen px, so the tolerance tightens at high zoom', () => {
    expect(isPrecise({ x: 10, y: 10 }, { x: 11, y: 10 }, 1)).toBe(true);
    expect(isPrecise({ x: 10, y: 10 }, { x: 11, y: 10 }, 2)).toBe(false);
    expect(isPrecise({ x: 10, y: 10 }, { x: 12, y: 10 }, 0.5)).toBe(true);
    expect(isPrecise({ x: 10, y: 10 }, undefined, 1)).toBe(false);
  });

  it('opens beside the screen, inside the viewport', () => {
    expect(besideRect(FRAME, VP, 1, { width: 380, height: 640 })).toEqual({ x: 200 + 375 + 16, y: 100 - CHROME_DEFAULT.titleBar });
    const p = besideRect({ ...FRAME, x: 1400 }, VP, 1, { width: 380, height: 640 });
    expect(p.x + 380 + 2 * CHROME_DEFAULT.border).toBeLessThanOrEqual(1600);
  });
});

describe('mode switching restores the previous geometry', () => {
  const floatGeo = { width: 420, height: 700, pos: { x: 50, y: 60 } };
  const s0: PlacementState = { mode: 'float' };

  it('Float → Dock → Float', () => {
    const a = switchPlacement(s0, 'dock', floatGeo);
    expect(a.state).toEqual({ mode: 'dock', float: floatGeo });
    const b = switchPlacement(a.state, 'float', { width: 380, height: 1000 });
    expect(b).toEqual({ state: { mode: 'float' }, restore: floatGeo });
  });

  it('Float → Snap → Dock → Float restores the original Float window', () => {
    const a = switchPlacement(s0, 'snap', floatGeo);
    const b = switchPlacement(a.state, 'dock', { width: 750, height: 844, pos: { x: 1, y: 2 } });
    expect(b.state).toEqual({ mode: 'dock', float: floatGeo });
    expect(switchPlacement(b.state, 'float', { width: 380, height: 1000 }).restore).toEqual(floatGeo);
  });

  it('Float → Float changes nothing; the saved geometry is a copy', () => {
    expect(switchPlacement(s0, 'float', floatGeo)).toEqual({ state: { mode: 'float' } });
    const geo = { width: 400, height: 600 };
    const a = switchPlacement(s0, 'snap', geo);
    geo.width = 999;
    expect(a.state.float?.width).toBe(400);
  });

  it('a failed Snap stays (or goes back to) Float', () => {
    expect(afterSnapFailure(s0, floatGeo)).toEqual({ state: { mode: 'float' } });
    const docked = switchPlacement(s0, 'dock', floatGeo).state;
    expect(afterSnapFailure(docked, { width: 380, height: 1000 })).toEqual({ state: { mode: 'float' }, restore: floatGeo });
  });

  it('resolves the placement on open', () => {
    expect(resolveOpenPlacement('last', undefined)).toBe('float');
    expect(resolveOpenPlacement('last', 'snap')).toBe('snap');
    expect(resolveOpenPlacement('dock', 'snap')).toBe('dock');
  });
});
