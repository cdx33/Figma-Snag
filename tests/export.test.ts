import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { buildDataJson, buildExport, EXPORT_SCHEMA, estimateExportBytes, exportFileName, figmaNodeLink } from '../src/shared/export';
import { specLine } from '../src/shared/spec';
import { makeSnag } from './helpers';

const snags = [
  makeSnag({ id: 'SNAG-1', severity: 'P3', screen: { name: 'Login', nodeId: '1:2' } }),
  makeSnag({ id: 'SNAG-2', severity: 'P1', screen: { name: 'Login', nodeId: '1:2' }, expected: 'Inter Semi Bold 17/22', measured: { hex: '#55555A', deltaE: 18.4, against: '#1C1C1E' } }),
  makeSnag({ id: 'SNAG-3', status: 'resolved', platform: 'both', screen: { name: 'Home', nodeId: '5:1' }, element: { ...makeSnag().element, nodeId: '5:10' } }),
];
const ctx = { fileKey: 'KEY123', fileName: 'Shop App', exportedAt: '2026-12-17T12:00:00.000Z' };

describe('node links', () => {
  it('uses dashes in node ids', () => {
    expect(figmaNodeLink('KEY123', '12:34')).toBe('https://www.figma.com/design/KEY123/?node-id=12-34');
    expect(figmaNodeLink(undefined, '12:34')).toBeNull();
  });
});

describe('data.json', () => {
  it('is versioned and complete', () => {
    const data = buildDataJson(snags, { ...ctx, imageIds: new Set(['SNAG-2']) });
    expect(data.schema).toBe(EXPORT_SCHEMA);
    expect(data.schema).toBe('figma-snag-export@1');
    expect(data.file).toEqual({ key: 'KEY123', name: 'Shop App' });
    expect(data.counts).toEqual({ total: 3, open: 2, resolved: 1 });
    expect(data.screens.map((s) => [s.name, s.snagIds])).toEqual([['Home', ['SNAG-3']], ['Login', ['SNAG-2', 'SNAG-1']]]);
    const s2 = data.snags.find((s) => s.id === 'SNAG-2')!;
    expect(Object.keys(s2).sort()).toEqual(['author', 'box', 'createdAt', 'description', 'element', 'expected', 'id', 'image', 'measured', 'platform', 'screen', 'severity', 'severityLabel', 'status', 'updatedAt'].sort());
    expect(s2).toMatchObject({
      severity: 'P1', severityLabel: 'Broken (P1)', platform: 'android', status: 'open', description: 'Label is too light',
      expected: 'Inter Semi Bold 17/22', measured: { hex: '#55555A', deltaE: 18.4 }, image: 'images/SNAG-2.png',
      screen: { link: 'https://www.figma.com/design/KEY123/?node-id=1-2' },
      element: { path: 'Login › Form › Sign in › Label', type: 'TEXT', nodeId: '1:20', link: 'https://www.figma.com/design/KEY123/?node-id=1-20', spec: { kind: 'text' } },
    });
    const s1 = data.snags.find((s) => s.id === 'SNAG-1')!;
    expect(s1.expected).toBeNull();
    expect(s1.measured).toBeNull();
    expect(s1.image).toBeNull();
  });
});

describe('snags.md', () => {
  const md = buildExport(snags, ctx)['snags.md'];
  it('groups by screen with severity order', () => {
    expect(md.indexOf('## Home')).toBeLessThan(md.indexOf('## Login'));
    expect(md.indexOf('### SNAG-2')).toBeLessThan(md.indexOf('### SNAG-1'));
  });
  it('lists the same readable lines as comments: severity, element, path, spec, measured, status, link', () => {
    const block = md.slice(md.indexOf('### SNAG-2'), md.indexOf('### SNAG-1'));
    expect(block).toContain('### SNAG-2 · Broken (P1) · Android · open');
    expect(block).toContain('Label is too light');
    expect(block).toContain('- Broken · Android');
    expect(block).toContain('- Element: Label (text) · TEXT · node `1:20`');
    expect(block).toContain('- Path: Login › Form › Sign in › Label');
    expect(block).toContain('- Figma: https://www.figma.com/design/KEY123/?node-id=1-20');
    // A hand-written Expected is kept as it is.
    expect(block).toContain('- Expected: Inter Semi Bold 17/22');
    expect(block).toContain('- App shows: #55555A (ΔE 18.4)');
    expect(block).toContain('- Status: open');
    // Without Expected the spec lines come from the design, labelled as such.
    const s1 = md.slice(md.indexOf('### SNAG-1'));
    expect(s1).toContain([
      '- Design (from Figma, not confirmed as the target):',
      '  - Font: Inter Semi Bold 17 / 22',
      '  - Colour: #1C1C1E (color/text/primary)',
      '  - Size: 60 × 22',
    ].join('\n'));
    expect(md).toContain('### SNAG-3 · Off-design (P2) · iOS + Android · resolved');
  });
});

describe('README.md', () => {
  it('describes the data without instructions', () => {
    const readme = buildExport(snags, ctx)['README.md'];
    for (const word of ['severity', 'platform', 'status', 'P1', 'P2', 'P3', 'figma-snag-export@1', 'deltaE']) expect(readme).toContain(word);
    expect(readme).not.toMatch(/\b(please|you should|fix (these|the)|implement|todo)\b/i);
    expect(readme).not.toContain('images/SNAG-n.png');
    expect(buildExport(snags, { ...ctx, imageIds: new Set(['SNAG-1']) })['README.md']).toContain('images/SNAG-n.png');
  });
});

describe('zip archive', () => {
  it('round-trips through JSZip', async () => {
    const zip = new JSZip();
    for (const [name, content] of Object.entries(buildExport(snags, ctx))) zip.file(name, content);
    const back = await JSZip.loadAsync(await zip.generateAsync({ type: 'uint8array' }));
    expect(Object.keys(back.files).sort()).toEqual(['README.md', 'data.json', 'snags.md']);
    const data = JSON.parse(await back.file('data.json')!.async('string'));
    expect(data.schema).toBe('figma-snag-export@1');
    expect(data.snags).toHaveLength(3);
  });
});

describe('misc', () => {
  it('estimates size and names the file', () => {
    expect(estimateExportBytes(snags, 0)).toBeGreaterThan(4000);
    expect(estimateExportBytes(snags, 3) - estimateExportBytes(snags, 0)).toBe(450_000);
    expect(exportFileName('Shop App — QA!', new Date('2026-12-17T08:00:00Z'))).toBe('figma-snag-shop-app-qa-2026-12-17.zip');
  });
});

describe('snags.md with an attached Expected', () => {
  it('lists the spec lines under Expected, without the Design label', () => {
    const s = makeSnag();
    const md = buildExport([{ ...s, expected: specLine(s.element.spec) }], ctx)['snags.md'];
    expect(md).toContain('- Expected:\n  - Font: Inter Semi Bold 17 / 22\n  - Colour: #1C1C1E (color/text/primary)\n  - Size: 60 × 22');
    expect(md).not.toContain('Design (from Figma');
  });
});
