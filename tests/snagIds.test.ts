import { describe, expect, it } from 'vitest';
import { compareSnagIds, nextSnagId, snagNumber } from '../src/shared/snagIds';

describe('snag ids', () => {
  it('starts at SNAG-1', () => {
    expect(nextSnagId([], 0)).toEqual({ id: 'SNAG-1', counter: 1 });
  });
  it('continues after the highest number, ignoring gaps', () => {
    expect(nextSnagId(['SNAG-1', 'SNAG-4', 'SNAG-2'], 4).id).toBe('SNAG-5');
  });
  it('never reuses a deleted number', () => {
    expect(nextSnagId(['SNAG-1'], 3).id).toBe('SNAG-4');
  });
  it('recovers when the counter is behind the ids', () => {
    expect(nextSnagId(['SNAG-9'], 2)).toEqual({ id: 'SNAG-10', counter: 10 });
  });
  it('parses and sorts numerically', () => {
    expect(snagNumber('SNAG-12')).toBe(12);
    expect(snagNumber('nope')).toBe(0);
    expect(['SNAG-10', 'SNAG-2', 'SNAG-1'].sort(compareSnagIds)).toEqual(['SNAG-1', 'SNAG-2', 'SNAG-10']);
  });
});
