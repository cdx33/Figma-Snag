import { describe, expect, it } from 'vitest';
import { clampSize, dockRect, elementName, isInside, layoutFor, placePopover, regionsFor, shortPath } from '../src/shared/layout';

describe('layout breakpoints', () => {
  it('stacks below 640 px and splits from 640 px', () => {
    expect(layoutFor(320)).toBe('stacked');
    expect(layoutFor(639)).toBe('stacked');
    expect(layoutFor(640)).toBe('split');
    expect(layoutFor(1200)).toBe('split');
  });

  it('clamps the window to at least 320×480', () => {
    expect(clampSize(100, 100)).toEqual({ width: 320, height: 480 });
    expect(clampSize(500.4, 700.6)).toEqual({ width: 500, height: 701 });
    expect(clampSize(NaN, Infinity)).toEqual({ width: 320, height: 480 });
    expect(clampSize(9000, 9000)).toEqual({ width: 4000, height: 4000 });
  });
});

describe('dock right', () => {
  it('is 380 px wide and as tall as the canvas — window chrome included — at the right edge (zoom 1)', () => {
    // 40 px title bar + 1 px bottom border, 1 px border each side, all inside the canvas.
    expect(dockRect({ x: 0, y: 0, width: 1200, height: 800 }, 1)).toEqual({ x: 1200 - 382, y: 0, width: 380, height: 800 - 41 });
  });
  it('converts screen px to canvas units at zoom 2', () => {
    // 600×400 canvas units visible at zoom 2 = 1200×800 px on screen.
    expect(dockRect({ x: 100, y: 50, width: 600, height: 400 }, 2)).toEqual({ x: 100 + 600 - 191, y: 50, width: 380, height: 800 - 41 });
  });
  it('keeps the minimum height on small screens', () => {
    expect(dockRect({ x: 0, y: 0, width: 1000, height: 300 }, 1).height).toBe(480);
  });
  it('knows when a saved position is still visible', () => {
    const vp = { x: 0, y: 0, width: 100, height: 100 };
    expect(isInside({ x: 10, y: 10 }, vp)).toBe(true);
    expect(isInside({ x: 150, y: 10 }, vp)).toBe(false);
  });
});

describe('shortPath', () => {
  const long = 'Checkout › Content › Payment section › Card form › Row 2 › Expiry field › Label';
  it('keeps short paths', () => {
    expect(shortPath('Login › Form › Label', 40)).toBe('Login › Form › Label');
  });
  it('drops middle segments, keeping the screen and the element', () => {
    expect(shortPath(long, 40)).toBe('Checkout › … › Expiry field › Label');
    expect(shortPath(long, 26)).toBe('Checkout › … › Label');
  });
  it('falls back to a character ellipsis for one long name', () => {
    const out = shortPath('A very long single layer name that goes on', 20);
    expect(out.length).toBe(20);
    expect(out).toContain('…');
  });
  it('gets the element name', () => {
    expect(elementName(long)).toBe('Label');
    expect(elementName('Login')).toBe('Login');
  });
});

describe('regionsFor — the same header everywhere', () => {
  const modes = ['float', 'dock', 'snap'] as const;
  const tabs = ['compare', 'snags'] as const;
  const views = ['main', 'settings'] as const;
  for (const mode of modes) for (const tab of tabs) for (const view of views) for (const wide of [false, true]) {
    it(`${mode} · ${tab} · ${view} · ${wide ? 'wide' : 'narrow'} has the header`, () => {
      expect(regionsFor({ mode, tab, view, wide }).header).toBe(true);
    });
  }

  it('Snap keeps the panes; Snags/Settings open as a side column with the element bar on top', () => {
    expect(regionsFor({ mode: 'snap', tab: 'compare', view: 'main', wide: true })).toEqual({ header: true, elementBar: false, main: 'snap-panes', side: 'none' });
    expect(regionsFor({ mode: 'snap', tab: 'snags', view: 'main', wide: false })).toMatchObject({ elementBar: true, main: 'snap-panes', side: 'snags' });
    expect(regionsFor({ mode: 'snap', tab: 'compare', view: 'settings', wide: false })).toMatchObject({ main: 'snap-panes', side: 'settings' });
  });

  it('Float/Dock: settings replace the content; wide Compare adds the spec column', () => {
    expect(regionsFor({ mode: 'float', tab: 'compare', view: 'settings', wide: false })).toMatchObject({ main: 'settings', elementBar: false });
    expect(regionsFor({ mode: 'dock', tab: 'compare', view: 'main', wide: true })).toMatchObject({ main: 'compare', side: 'spec', elementBar: true });
    expect(regionsFor({ mode: 'float', tab: 'snags', view: 'main', wide: false })).toMatchObject({ main: 'snags', side: 'none' });
  });
});

describe('placePopover — always inside the window', () => {
  const vp = { width: 360, height: 600 };
  it('opens below a header button, aligned to its end edge', () => {
    const p = placePopover({ x: 300, y: 40, width: 26, height: 26 }, { width: 280, height: 300 }, vp);
    expect(p).toMatchObject({ side: 'below', top: 70, left: 326 - 280 });
  });
  it('clamps horizontally and narrows to the window', () => {
    expect(placePopover({ x: 4, y: 40, width: 26, height: 26 }, { width: 280, height: 100 }, vp).left).toBe(8);
    const p = placePopover({ x: 300, y: 40, width: 26, height: 26 }, { width: 500, height: 100 }, { width: 320, height: 600 });
    expect(p.width).toBe(304);
    expect(p.left).toBe(8);
  });
  it('flips above when there is more room above; caps the height to the free space', () => {
    const p = placePopover({ x: 100, y: 500, width: 30, height: 24 }, { width: 200, height: 300 }, vp);
    expect(p.side).toBe('above');
    expect(p.top).toBeGreaterThanOrEqual(8);
    expect(p.top + Math.min(300, p.maxHeight)).toBeLessThanOrEqual(500);
    const tall = placePopover({ x: 300, y: 40, width: 26, height: 26 }, { width: 280, height: 900 }, vp);
    expect(tall.side).toBe('below');
    expect(tall.top + tall.maxHeight).toBeLessThanOrEqual(600 - 8);
  });
});
