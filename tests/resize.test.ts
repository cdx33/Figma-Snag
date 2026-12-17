import { describe, expect, it } from 'vitest';
import { HEADER_H, MIN_PANE_H } from '../src/shared/placement';
import { forget, loadSizes, minSizeFor, remember, resizeFrom, sizeFor } from '../src/shared/resize';

const START = { width: 400, height: 600 };

describe('resizeFrom — drag maths', () => {
  it('right edge changes only the width; bottom only the height; corner both', () => {
    expect(resizeFrom(START, { dx: 50, dy: 80 }, 'right')).toEqual({ width: 450, height: 600 });
    expect(resizeFrom(START, { dx: 50, dy: 80 }, 'bottom')).toEqual({ width: 400, height: 680 });
    expect(resizeFrom(START, { dx: 50, dy: 80 }, 'corner')).toEqual({ width: 450, height: 680 });
  });

  it('never goes below 320×480', () => {
    expect(resizeFrom(START, { dx: -500, dy: -500 }, 'corner')).toEqual({ width: 320, height: 480 });
    expect(resizeFrom(START, { dx: -500, dy: 0 }, 'right')).toEqual({ width: 320, height: 600 });
  });

  it('Snap may be shorter than 480 (header + 120 px pane), but not narrower than 320', () => {
    expect(minSizeFor('float')).toEqual({ width: 320, height: 480 });
    expect(minSizeFor('dock')).toEqual({ width: 320, height: 480 });
    expect(minSizeFor('snap')).toEqual({ width: 320, height: HEADER_H + MIN_PANE_H });
    // A sideways drag on a 474 px-tall snapped window keeps its height.
    expect(resizeFrom({ width: 376, height: 474 }, { dx: -80, dy: 0 }, 'corner', minSizeFor('snap'))).toEqual({ width: 320, height: 474 });
  });

  it('rounds fractional deltas and respects a maximum', () => {
    expect(resizeFrom(START, { dx: 10.6, dy: 0.4 }, 'corner')).toEqual({ width: 411, height: 600 });
    expect(resizeFrom(START, { dx: 9000, dy: 0 }, 'right', undefined, { width: 1200, height: 900 }).width).toBe(1200);
  });
});

describe('size memory per placement', () => {
  it('Float, Dock and Snap remember their sizes separately', () => {
    let m = remember({}, 'float', { width: 420, height: 700 });
    m = remember(m, 'dock', { width: 360, height: 900 });
    m = remember(m, 'snap', { width: 700, height: 500 });
    const fb = { width: 1, height: 1 };
    expect(sizeFor(m, 'float', fb)).toEqual({ width: 420, height: 700 });
    expect(sizeFor(m, 'dock', fb)).toEqual({ width: 360, height: 900 });
    expect(sizeFor(m, 'snap', fb)).toEqual({ width: 700, height: 500 });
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
});
