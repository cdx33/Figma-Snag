import { describe, expect, it } from 'vitest';
import { DEFAULT_DEFAULTS, formPreset, normalizeDefaults } from '../src/shared/settings';

describe('settings defaults', () => {
  it('starts calm: comments off, last platform, Off-design, no auto expected, close form', () => {
    expect(normalizeDefaults(undefined)).toEqual(DEFAULT_DEFAULTS);
    expect(DEFAULT_DEFAULTS).toMatchObject({ postComments: false, platform: 'last', severity: 'P2', attachExpected: false, afterSave: 'close' });
  });

  it('migrates v1’s remembered comment checkbox only when nothing is saved yet', () => {
    expect(normalizeDefaults(undefined, { postComment: true }).postComments).toBe(true);
    expect(normalizeDefaults(null, { postComment: false }).postComments).toBe(false);
    expect(normalizeDefaults({ postComments: false }, { postComment: true }).postComments).toBe(false);
  });

  it('comment details: Full by default; Short / None kept; garbage dropped', () => {
    expect(DEFAULT_DEFAULTS.commentDetail).toBe('full');
    expect(normalizeDefaults({ commentDetail: 'short' }).commentDetail).toBe('short');
    expect(normalizeDefaults({ commentDetail: 'none' }).commentDetail).toBe('none');
    expect(normalizeDefaults({ commentDetail: 'verbose' }).commentDetail).toBe('full');
  });

  it('keeps valid values and drops garbage', () => {
    const d = normalizeDefaults({ postComments: true, platform: 'android', severity: 'Broken', attachExpected: true, afterSave: 'stay', lastPlatform: 'ios' });
    expect(d).toEqual({ ...DEFAULT_DEFAULTS, postComments: true, platform: 'android', severity: 'P1', attachExpected: true, afterSave: 'stay', lastPlatform: 'ios' });
    const bad = normalizeDefaults({ postComments: 'yes', platform: 'web', severity: 42, attachExpected: 1, afterSave: 'later', lastPlatform: 'web' });
    expect(bad).toEqual({ ...DEFAULT_DEFAULTS, severity: 'P2' });
    expect(normalizeDefaults('nonsense')).toEqual(DEFAULT_DEFAULTS);
  });

  it('validates window placement defaults and migrates v2’s Dock state', () => {
    expect(DEFAULT_DEFAULTS).toMatchObject({ placementOnOpen: 'last', lastPlacement: 'float', snapOffset: { dx: 0, dy: 0 } });
    expect(normalizeDefaults({ placementOnOpen: 'snap', lastPlacement: 'dock', snapOffset: { dx: 2, dy: -3.4 } }))
      .toMatchObject({ placementOnOpen: 'snap', lastPlacement: 'dock', snapOffset: { dx: 2, dy: -3 } });
    expect(normalizeDefaults({ placementOnOpen: 'sideways', lastPlacement: 'top', snapOffset: { dx: 'a', dy: 1 } }))
      .toMatchObject({ placementOnOpen: 'last', lastPlacement: 'float', snapOffset: { dx: 0, dy: 0 } });
    expect(normalizeDefaults({ snapOffset: { dx: 500, dy: -500 } }).snapOffset).toEqual({ dx: 60, dy: -60 });
    expect(normalizeDefaults({ postComments: true }, { docked: true }).lastPlacement).toBe('dock');
    expect(normalizeDefaults({ lastPlacement: 'snap' }, { docked: true }).lastPlacement).toBe('snap');
    // the default object is never shared/mutated
    const a = normalizeDefaults(undefined);
    a.snapOffset.dx = 9;
    expect(DEFAULT_DEFAULTS.snapOffset.dx).toBe(0);
  });

  it('remembers the compare view per placement; drops unknown modes', () => {
    expect(DEFAULT_DEFAULTS.compareModes).toEqual({ float: 'side', dock: 'side', snap: 'side' });
    expect(normalizeDefaults({ compareModes: { snap: 'overlay', dock: 'diff', float: 'blend' } }).compareModes)
      .toEqual({ float: 'side', dock: 'diff', snap: 'overlay' });
    expect(normalizeDefaults({ compareModes: 'overlay' }).compareModes).toEqual(DEFAULT_DEFAULTS.compareModes);
    const a = normalizeDefaults(undefined);
    a.compareModes.snap = 'diff';
    expect(DEFAULT_DEFAULTS.compareModes.snap).toBe('side');
  });

  it('presets the form from defaults', () => {
    const line = 'Inter 17/22, #1C1C1E';
    expect(formPreset(DEFAULT_DEFAULTS, 'android', line)).toEqual({ severity: 'P2', platform: 'android', expected: undefined, comment: false });
    expect(formPreset({ ...DEFAULT_DEFAULTS, lastPlatform: 'both' }, 'android', line).platform).toBe('both');
    expect(formPreset({ ...DEFAULT_DEFAULTS, platform: 'ios', lastPlatform: 'both' }, 'android', line).platform).toBe('ios');
    expect(formPreset({ ...DEFAULT_DEFAULTS, attachExpected: true, postComments: true, severity: 'P3' }, 'ios', line))
      .toEqual({ severity: 'P3', platform: 'ios', expected: line, comment: true });
  });
});
