import { describe, expect, it } from 'vitest';
import { cropAround, designToShot, shotToDesign, sideBySide } from '../src/shared/geometry';
import { findScreen, pathFrom, type TreeNode } from '../src/shared/tree';

describe('geometry', () => {
  it('crops around a box and clamps to the screen', () => {
    expect(cropAround({ x: 10, y: 10, width: 20, height: 20 }, 375, 812, 24)).toEqual({ x: 0, y: 0, width: 54, height: 54 });
  });
  it('maps design px to screenshot px and back', () => {
    const align = { dx: 2, dy: -4, scale: 1, skipStatusBar: false };
    const r = designToShot({ x: 12, y: 16, width: 10, height: 10 }, 750, 375, align);
    expect(r).toEqual({ x: 20, y: 40, width: 20, height: 20 });
    expect(shotToDesign(20, 40, 750, 375, align)).toEqual({ x: 12, y: 16 });
  });
  it('lays out panels side by side within 1200 px', () => {
    const l = sideBySide([{ width: 1000, height: 500 }, { width: 1000, height: 500 }], 16, 1200);
    expect(l.width).toBeLessThanOrEqual(1200);
    expect(l.rects[0].width).toBe(l.rects[1].width);
    expect(sideBySide([{ width: 300, height: 200 }]).width).toBe(300);
  });
});

describe('tree', () => {
  const page: TreeNode = { id: '0:1', name: 'Page', type: 'PAGE', parent: null };
  const section: TreeNode = { id: '1:1', name: 'Flow', type: 'SECTION', parent: page };
  const screen: TreeNode = { id: '1:2', name: 'Login', type: 'FRAME', parent: section };
  const form: TreeNode = { id: '1:3', name: 'Form', type: 'FRAME', parent: screen };
  const label: TreeNode = { id: '1:4', name: 'Label', type: 'TEXT', parent: form };
  it('finds the screen of a nested layer, including inside sections', () => {
    expect(findScreen(label)).toBe(screen);
    expect(findScreen(screen)).toBe(screen);
    expect(findScreen(section)).toBeNull();
  });
  it('builds the layer path', () => {
    expect(pathFrom(screen, label)).toBe('Login › Form › Label');
    expect(pathFrom(screen, screen)).toBe('Login');
  });
});
