import { describe, expect, it } from 'vitest';
import { normalizeSeverity, SEVERITY, severityLabel } from '../src/shared/severity';
import { FileBackend, LocalBackend, normalizeSnag } from '../src/shared/store';
import type { Snag } from '../src/shared/types';
import { MemoryKV, MemoryRoot, makeSnag } from './helpers';

describe('severity words', () => {
  it('uses plain words with fixed colours', () => {
    expect(SEVERITY.P1).toMatchObject({ word: 'Broken', tone: 'red' });
    expect(SEVERITY.P2).toMatchObject({ word: 'Off-design', tone: 'amber' });
    expect(SEVERITY.P3).toMatchObject({ word: 'Polish', tone: 'blue' });
    expect(severityLabel('P1')).toBe('Broken (P1)');
    expect(severityLabel('P3')).toBe('Polish (P3)');
  });

  it('normalizes ids, words and old aliases', () => {
    expect(['P1', 'p1', 'Broken', 'broken', 'high', 'Broken (P1)', 1].map(normalizeSeverity)).toEqual(Array(7).fill('P1'));
    expect(['P2', 'Off-design', 'off design', 'medium'].map(normalizeSeverity)).toEqual(Array(4).fill('P2'));
    expect(['P3', 'Polish', 'low', 'minor'].map(normalizeSeverity)).toEqual(Array(4).fill('P3'));
    expect([undefined, null, 'whatever', {}].map(normalizeSeverity)).toEqual(Array(4).fill('P2'));
  });
});

describe('snag migration', () => {
  const odd = { ...makeSnag({ id: 'SNAG-4' }), severity: 'broken', platform: undefined, status: undefined } as unknown as Snag;

  it('normalizeSnag fixes severity, platform and status', () => {
    expect(normalizeSnag(odd)).toMatchObject({ id: 'SNAG-4', severity: 'P1', platform: 'both', status: 'open' });
    const good = makeSnag();
    expect(normalizeSnag(good)).toEqual(good);
  });

  it('applies when reading from either backend', async () => {
    const kv = new MemoryKV();
    kv.data.set('snags:F', { v: 1, counter: 4, snags: [odd] });
    expect((await new LocalBackend(kv, 'F').list())[0]).toMatchObject({ severity: 'P1', platform: 'both', status: 'open' });
    const root = new MemoryRoot();
    root.setPluginData('snag:SNAG-4', JSON.stringify({ ...odd, severity: 'Polish' }));
    expect((await new FileBackend(root).list())[0].severity).toBe('P3');
  });
});
