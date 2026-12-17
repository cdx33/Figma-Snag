import { describe, expect, it } from 'vitest';
import { clampSize, dockRect, elementName, isInside, layoutFor, shortPath } from '../src/shared/layout';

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
  it('is 380 px wide, viewport tall, at the right edge (zoom 1)', () => {
    expect(dockRect({ x: 0, y: 0, width: 1200, height: 800 }, 1)).toEqual({ x: 820, y: 0, width: 380, height: 800 });
  });
  it('converts screen px to canvas units at zoom 2', () => {
    // 600×400 canvas units visible at zoom 2 = 1200×800 px on screen.
    expect(dockRect({ x: 100, y: 50, width: 600, height: 400 }, 2)).toEqual({ x: 100 + 600 - 190, y: 50, width: 380, height: 800 });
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
