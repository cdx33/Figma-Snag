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

  it('keeps valid values and drops garbage', () => {
    const d = normalizeDefaults({ postComments: true, platform: 'android', severity: 'Broken', attachExpected: true, afterSave: 'stay', lastPlatform: 'ios' });
    expect(d).toEqual({ v: 2, postComments: true, platform: 'android', severity: 'P1', attachExpected: true, afterSave: 'stay', lastPlatform: 'ios' });
    const bad = normalizeDefaults({ postComments: 'yes', platform: 'web', severity: 42, attachExpected: 1, afterSave: 'later', lastPlatform: 'web' });
    expect(bad).toEqual({ ...DEFAULT_DEFAULTS, severity: 'P2' });
    expect(normalizeDefaults('nonsense')).toEqual(DEFAULT_DEFAULTS);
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
