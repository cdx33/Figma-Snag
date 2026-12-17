import { describe, expect, it } from 'vitest';
import {
  afterSnapFailure, besideRect, CHROME_DEFAULT, fitSnapView, isPrecise, MIN_BUILD, resolveOpenPlacement, HEADER_H, SIDE_W, snapLayout, switchPlacement,
  type PlacementState,
} from '../src/shared/placement';

const VP = { x: 0, y: 0, width: 1600, height: 1000 }; // canvas units visible
const FRAME = { id: '1:2', x: 200, y: 100, width: 375, height: 812 };
const TOP = CHROME_DEFAULT.titleBar + HEADER_H; // px from window top to pane top (title bar + our header)
const LEFT = CHROME_DEFAULT.border;

function ok(r: ReturnType<typeof snapLayout>) {
  if (!r.ok) throw new Error(`expected ok, got ${r.reason}`);
  return r;
}

describe('snapLayout — placement maths', () => {
  it('zoom 1: panes sit on the frame; window offset by the chrome', () => {
    const frame = { ...FRAME, y: 200 };
    const r = ok(snapLayout({ frame, viewport: { ...VP, height: 1200 }, zoom: 1 }));
    expect(r.window).toEqual({ x: 200 - LEFT, y: 200 - TOP, width: 750, height: 812 + HEADER_H });
    expect(r.view).toEqual({
      frameId: '1:2', scale: 1, designW: 375, buildW: 375, paneH: 812, scrollX: 0, scrollY: 0,
      fullW: 375, fullH: 812, frameW: 375, frameH: 812, panes: 2, side: 'none', sideW: 0, header: HEADER_H,
    });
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
    const vp = { x: 150, y: 0, width: 900, height: 550 }; // 1800×1100 px on screen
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
    // The pane's top is TOP px below the window top; the frame starts at 20 → TOP − 20 px hidden.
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
    expect(r.view.paneH).toBe(1000 - r.window.y - CHROME_DEFAULT.titleBar - CHROME_DEFAULT.border - HEADER_H);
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

describe('snapLayout — shared header, side column', () => {
  const frame = { ...FRAME, y: 400 };
  const vp = { ...VP, height: 4000 };

  it.each([0.5, 1, 2])('zoom %s: the header sits above the frame, so the window y includes HEADER_H', (z) => {
    const r = ok(snapLayout({ frame, viewport: { x: -500, y: -500, width: 4000, height: 4000 }, zoom: z }));
    expect(r.window.y).toBeCloseTo(400 - (CHROME_DEFAULT.titleBar + HEADER_H) / z);
    expect(r.window.height).toBe(r.view.paneH + HEADER_H);
    expect(r.view.header).toBe(HEADER_H);
  });

  it('every header px moves the window up by 1/zoom canvas units', () => {
    const r = ok(snapLayout({ frame, viewport: vp, zoom: 0.5 }));
    const withoutHeader = frame.y - CHROME_DEFAULT.titleBar / 0.5;
    expect(withoutHeader - r.window.y).toBeCloseTo(HEADER_H / 0.5);
  });

  it('opens the side column beside the build pane when there is room; x/y unchanged', () => {
    const closed = ok(snapLayout({ frame, viewport: vp, zoom: 1 }));
    const open = ok(snapLayout({ frame, viewport: vp, zoom: 1, side: true }));
    expect(open.view.side).toBe('beside');
    expect(open.view.sideW).toBe(SIDE_W);
    expect(open.window.width).toBe(closed.window.width + SIDE_W);
    expect({ x: open.window.x, y: open.window.y }).toEqual({ x: closed.window.x, y: closed.window.y });
    expect(open.view.designW).toBe(closed.view.designW);
  });

  it('overlays the build pane when there is no room; width and x/y unchanged', () => {
    const near = { ...frame, x: 900 }; // 1600 − 900 = 700 px of room, 750 needed for the panes
    const closed = ok(snapLayout({ frame: near, viewport: vp, zoom: 1 }));
    const open = ok(snapLayout({ frame: near, viewport: vp, zoom: 1, side: true }));
    expect(open.view.side).toBe('overlay');
    expect(open.window).toEqual(closed.window);
  });

  it('a narrow frame still gets a 320 px window (extra width goes to the build pane)', () => {
    const r = ok(snapLayout({ frame: { ...frame, width: 130 }, viewport: vp, zoom: 1 }));
    expect(r.view.designW).toBe(130);
    expect(r.window.width).toBe(320);
  });
});

describe('Snap sizing follows the zoom (no remembered Snap size)', () => {
  /** A canvas view `px` screen px big at zoom z, with the frame `inset` screen px from its top-left. */
  const view = (z: number, px: { w: number; h: number }, inset = 200) => {
    const vp = { x: 1000, y: 500, width: px.w / z, height: px.h / z };
    return { vp, frame: { ...FRAME, x: vp.x + inset / z, y: vp.y + inset / z } };
  };
  const inScreen = (r: { window: { x: number; y: number; width: number; height: number } }, vp: { x: number; y: number }, z: number, px: { w: number; h: number }) => {
    expect((r.window.x - vp.x) * z + r.window.width + 2 * CHROME_DEFAULT.border).toBeLessThanOrEqual(px.w + 0.5);
    expect((r.window.y - vp.y) * z + CHROME_DEFAULT.titleBar + r.window.height + CHROME_DEFAULT.border).toBeLessThanOrEqual(px.h + 0.5);
  };

  it.each([0.5, 1, 2, 4])('zoom %s with room: window = frame on screen ×2 (design + build), panes at canvas scale', (z) => {
    const px = { w: 4000, h: 4000 };
    const { vp, frame } = view(z, px);
    const r = ok(snapLayout({ frame, viewport: vp, zoom: z }));
    expect(r.view.scale).toBe(z);
    expect(r.window.width).toBe(Math.round(375 * z) * 2);
    expect(r.window.height).toBe(Math.round(812 * z) + HEADER_H);
    expect(r.view).toMatchObject({ designW: Math.round(375 * z), buildW: Math.round(375 * z), paneH: Math.round(812 * z), scrollX: 0, scrollY: 0 });
    expect(r.clamped).toBe(false);
    inScreen(r, vp, z, px);
  });

  it.each([0.5, 1, 2])('zoom %s with the side column open: frame ×2 plus SIDE_W', (z) => {
    const { vp, frame } = view(z, { w: 4000, h: 4000 });
    const r = ok(snapLayout({ frame, viewport: vp, zoom: z, side: true }));
    expect(r.view.side).toBe('beside');
    expect(r.window.width).toBe(Math.round(375 * z) * 2 + SIDE_W);
  });

  it.each([0.5, 1, 2, 4])('zoom %s on a 1200×800 canvas: clamped to the canvas, never past it, same scale', (z) => {
    const px = { w: 1200, h: 800 };
    const { vp, frame } = view(z, px);
    const r = ok(snapLayout({ frame, viewport: vp, zoom: z }));
    inScreen(r, vp, z, px);
    expect(r.view.scale).toBe(z);
    // Room right of the window: 1200 − 199 (window left) − 2 (border) = 999 px.
    expect(r.window.width).toBe(Math.min(Math.round(375 * z) * 2, 999));
    expect(r.view.buildW).toBeGreaterThanOrEqual(Math.min(MIN_BUILD, Math.round(375 * z)));
    // Room below: 800 − (200 − 40 − 68) − 40 − 1 px for title bar + border.
    expect(r.view.paneH).toBe(Math.min(Math.round(812 * z), 800 - 92 - 41 - HEADER_H));
    expect(r.clamped).toBe(z >= 1);
  });

  it('zooming in grows the window, zooming out shrinks it', () => {
    const px = { w: 1600, h: 1200 };
    const sizes = [0.4, 0.5, 1, 2].map((z) => {
      const { vp, frame } = view(z, px);
      return ok(snapLayout({ frame, viewport: vp, zoom: z })).window;
    });
    for (let i = 1; i < sizes.length; i++) {
      expect(sizes[i].width).toBeGreaterThanOrEqual(sizes[i - 1].width);
      expect(sizes[i].height).toBeGreaterThan(sizes[i - 1].height);
    }
    expect(sizes[1].width).toBeLessThan(sizes[2].width);
  });

  it('400%, frame past the top-left: window at the canvas corner, the hidden part scrolls (in px at 400%)', () => {
    const z = 4;
    const vp = { x: 1000, y: 500, width: 1200 / z, height: 800 / z };
    const r = ok(snapLayout({ frame: { ...FRAME, x: vp.x - 50, y: vp.y - 20 }, viewport: vp, zoom: z }));
    expect({ x: r.window.x, y: r.window.y }).toEqual({ x: vp.x, y: vp.y });
    expect(r.view.scrollX).toBe(50 * z + LEFT);
    expect(r.view.scrollY).toBe(20 * z + TOP);
    inScreen(r, vp, z, { w: 1200, h: 800 });
  });

  it('a fresh snap is never "resized", whatever the window was before', () => {
    const r = ok(snapLayout({ frame: FRAME, viewport: VP, zoom: 1 }));
    expect(r.view.resized).toBeFalsy();
  });
});

describe('fitSnapView — a manual resize zooms both panes to fit', () => {
  const base = ok(snapLayout({ frame: { ...FRAME, y: 400 }, viewport: { ...VP, height: 4000 }, zoom: 1 })).view;

  it('wide and short: height-limited; design and build the same width; nothing scrolls', () => {
    const v = fitSnapView({ ...base, scrollX: 40, scrollY: 100 }, { width: 800, height: 600 });
    expect(v).toMatchObject({ designW: 400, buildW: 400, paneH: 600 - HEADER_H, scrollX: 0, scrollY: 0, resized: true });
    expect(v.scale).toBeCloseTo((600 - HEADER_H) / 812);
    expect(v.fullH).toBe(600 - HEADER_H);
    expect(v.fullW).toBeLessThanOrEqual(v.designW);
  });

  it('tall and narrow: width-limited', () => {
    const v = fitSnapView(base, { width: 400, height: 1200 });
    expect(v.designW).toBe(200);
    expect(v.scale).toBeCloseTo(200 / 375);
    expect(v.fullW).toBe(200);
    expect(v.fullH).toBeLessThanOrEqual(v.paneH);
  });

  it('keeps the aspect ratio at any size; odd widths split within 1 px', () => {
    for (const size of [{ width: 801, height: 700 }, { width: 333, height: 300 }, { width: 1500, height: 1000 }]) {
      const v = fitSnapView(base, size);
      expect(v.fullW / v.fullH).toBeCloseTo(375 / 812, 1);
      expect(Math.abs(v.designW - v.buildW)).toBeLessThanOrEqual(1);
      expect(v.designW + v.buildW).toBe(size.width);
    }
  });

  it('a bigger window zooms in; a smaller one zooms out', () => {
    const small = fitSnapView(base, { width: 500, height: 500 });
    const big = fitSnapView(base, { width: 1000, height: 1000 });
    expect(big.scale).toBeGreaterThan(small.scale);
  });

  it('re-fitting a fitted view depends only on the size (no drift)', () => {
    const once = fitSnapView(base, { width: 700, height: 650 });
    const twice = fitSnapView(fitSnapView(once, { width: 1200, height: 900 }), { width: 700, height: 650 });
    expect(twice).toEqual(once);
  });

  it('the side column stays beside while the panes keep 320 px, then overlays', () => {
    const open = { ...base, side: 'beside' as const, sideW: SIDE_W };
    const wide = fitSnapView(open, { width: 1200, height: 700 });
    expect(wide).toMatchObject({ side: 'beside', sideW: SIDE_W, designW: 440, buildW: 440 });
    const tight = fitSnapView(open, { width: 600, height: 700 });
    expect(tight).toMatchObject({ side: 'overlay', designW: 300, buildW: 300, sideW: SIDE_W });
    expect(fitSnapView(base, { width: 600, height: 700 }).side).toBe('none');
  });
});

describe('Snap with one pane (Overlay / Difference)', () => {
  const view = (z: number, px: { w: number; h: number }, inset = 200) => {
    const vp = { x: 1000, y: 500, width: px.w / z, height: px.h / z };
    return { vp, frame: { ...FRAME, x: vp.x + inset / z, y: vp.y + inset / z } };
  };

  it.each([0.5, 1, 2, 4])('zoom %s with room: window = the frame on screen (min 320); same x/y as Side by side', (z) => {
    const { vp, frame } = view(z, { w: 4000, h: 4000 });
    const two = ok(snapLayout({ frame, viewport: vp, zoom: z }));
    const one = ok(snapLayout({ frame, viewport: vp, zoom: z, panes: 1 }));
    expect(one.view).toMatchObject({ panes: 1, buildW: 0, scale: z, scrollX: 0, scrollY: 0 });
    expect(one.window.width).toBe(Math.max(320, Math.round(375 * z)));
    expect(one.view.designW).toBe(one.window.width);
    expect({ x: one.window.x, y: one.window.y, height: one.window.height }).toEqual({ x: two.window.x, y: two.window.y, height: two.window.height });
    expect(two.window.width).toBe(2 * Math.round(375 * z));
  });

  it('a frame narrower than 320 px on screen: the pane is 320 wide, the frame still at its left edge', () => {
    const { vp, frame } = view(0.5, { w: 4000, h: 4000 });
    const one = ok(snapLayout({ frame, viewport: vp, zoom: 0.5, panes: 1 }));
    expect(one.view.designW).toBe(320);
    expect(one.view.fullW).toBe(Math.round(375 * 0.5));
    expect(one.clamped).toBe(false);
  });

  it.each([1, 2, 4])('zoom %s on a 1200×800 canvas: clamped to the canvas like Side by side', (z) => {
    const { vp, frame } = view(z, { w: 1200, h: 800 });
    const one = ok(snapLayout({ frame, viewport: vp, zoom: z, panes: 1 }));
    expect(one.window.width).toBe(Math.min(Math.round(375 * z), 999));
    expect(one.view.paneH).toBe(Math.min(Math.round(812 * z), 800 - 92 - 41 - HEADER_H));
    expect((one.window.x - vp.x) * z + one.window.width + 2).toBeLessThanOrEqual(1200.5);
  });

  it('400%, frame past the top-left: the hidden part scrolls, as with two panes', () => {
    const z = 4, vp = { x: 1000, y: 500, width: 1200 / z, height: 800 / z };
    const frame = { ...FRAME, x: vp.x - 50, y: vp.y - 20 };
    const one = ok(snapLayout({ frame, viewport: vp, zoom: z, panes: 1 }));
    const two = ok(snapLayout({ frame, viewport: vp, zoom: z }));
    expect({ x: one.view.scrollX, y: one.view.scrollY }).toEqual({ x: two.view.scrollX, y: two.view.scrollY });
    expect(one.window.width).toBe(1200 - 2);
  });

  it('the side column goes beside the design pane when there is room, else over it', () => {
    const { vp, frame } = view(1, { w: 4000, h: 4000 });
    const beside = ok(snapLayout({ frame, viewport: vp, zoom: 1, panes: 1, side: true }));
    expect(beside.view.side).toBe('beside');
    expect(beside.window.width).toBe(375 + SIDE_W);
    const tight = ok(snapLayout({ frame, viewport: { ...vp, width: (200 + 375 + 100) }, zoom: 1, panes: 1, side: true }));
    expect(tight.view.side).toBe('overlay');
    expect(tight.window.width).toBe(375);
  });

  it('switching 2 → 1 → 2 panes keeps x/y and gives back the same view', () => {
    const { vp, frame } = view(2, { w: 1600, h: 1200 });
    const a = ok(snapLayout({ frame, viewport: vp, zoom: 2 }));
    const b = ok(snapLayout({ frame, viewport: vp, zoom: 2, panes: 1 }));
    const c = ok(snapLayout({ frame, viewport: vp, zoom: 2, panes: 2 }));
    expect({ x: b.window.x, y: b.window.y }).toEqual({ x: a.window.x, y: a.window.y });
    expect(c).toEqual(a);
    expect(b.window.width).toBeLessThan(a.window.width);
  });

  it('fitSnapView with one pane: the whole width is the design pane, zoomed to fit', () => {
    const base = ok(snapLayout({ frame: { ...FRAME, y: 400 }, viewport: { ...VP, height: 4000 }, zoom: 1, panes: 1 })).view;
    const tall = fitSnapView(base, { width: 400, height: 1200 });
    expect(tall).toMatchObject({ designW: 400, buildW: 0, panes: 1, resized: true });
    expect(tall.scale).toBeCloseTo(400 / 375);
    const wide = fitSnapView(base, { width: 900, height: 600 });
    expect(wide.scale).toBeCloseTo((600 - HEADER_H) / 812);
    // The same window in Side by side is half as wide per pane.
    expect(fitSnapView({ ...base, panes: 2 }, { width: 400, height: 1200 }).scale).toBeCloseTo(200 / 375);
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
