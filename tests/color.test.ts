import { describe, expect, it } from 'vitest';
import { compareColors, deltaE2000, figmaRgbToHex, hexToRgb, medianColor, rgbToHex } from '../src/shared/color';

describe('colour', () => {
  it('converts hex', () => {
    expect(rgbToHex({ r: 28, g: 28, b: 30 })).toBe('#1C1C1E');
    expect(figmaRgbToHex({ r: 1, g: 0.5, b: 0 })).toBe('#FF8000');
    expect(hexToRgb('#abc')).toEqual({ r: 170, g: 187, b: 204 });
    expect(() => hexToRgb('nope')).toThrow();
  });

  it('matches CIEDE2000 reference values (Sharma et al.)', () => {
    expect(deltaE2000([50, 2.6772, -79.7751], [50, 0, -82.7485])).toBeCloseTo(2.0425, 4);
    expect(deltaE2000([50, -1.3802, -84.2814], [50, 0, -82.7485])).toBeCloseTo(1.0, 4);
    expect(deltaE2000([50, 2.5, 0], [73, 25, -18])).toBeCloseTo(27.1492, 4);
    expect(deltaE2000([2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514])).toBeCloseTo(0.9082, 4);
  });

  it('compares with a tolerance', () => {
    expect(compareColors('#1C1C1E', '#1C1C1E')).toEqual({ deltaE: 0, match: true });
    expect(compareColors('#1D1C1E', '#1C1C1E').match).toBe(true);
    expect(compareColors('#55555A', '#1C1C1E').match).toBe(false);
  });

  it('takes a per-channel median, ignoring transparent pixels', () => {
    const px = [10, 10, 10, 255, 12, 12, 12, 255, 200, 0, 0, 255, 0, 0, 0, 0];
    expect(medianColor(px)).toEqual({ r: 12, g: 10, b: 10 });
    expect(medianColor([0, 0, 0, 0])).toBeNull();
  });
});
