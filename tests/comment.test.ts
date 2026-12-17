import { describe, expect, it } from 'vitest';
import { buildCommentRequest, type CommentDetail, commentErrorMessage, commentPrecheck, formatCommentMessage, SEPARATOR, snagDetails } from '../src/shared/comment';
import { specLine } from '../src/shared/spec';
import type { Snag, Spec } from '../src/shared/types';
import { makeSnag } from './helpers';

const TEXT: Spec = {
  kind: 'text', width: 120, height: 17, fontFamily: 'Gotham', fontStyle: 'Medium', fontSize: 14,
  lineHeight: '16.8', letterSpacing: '1px', textCase: 'Original', color: { hex: '#542338', style: 'Cherry Cocoa' },
};
const ICON: Spec = { kind: 'icon', width: 24, height: 24, fill: { hex: '#1C1C1E' }, stroke: { hex: '#FF0000', variable: 'color/alert' }, strokeWidth: 1.5 };
const CONTAINER: Spec = {
  kind: 'container', width: 343, height: 56, background: { hex: '#FFFFFF', opacity: 0.9 }, cornerRadius: '12',
  border: { color: { hex: '#DDDDDD' }, width: '1' }, autoLayout: { direction: 'horizontal', padding: '16 12', gap: '8' },
};
const IMAGE: Spec = { kind: 'image', width: 375, height: 200, cornerRadius: '8/8/0/0' };

function snag(spec: Spec, over: Partial<Snag> = {}): Snag {
  return makeSnag({
    id: 'SNAG-12',
    text: 'Price is black in the app — should be Cherry Cocoa.',
    screen: { name: 'PDP', nodeId: '1:2' },
    element: { path: 'PDP › Product info › Price row › Price', type: spec.kind === 'text' ? 'TEXT' : 'FRAME', nodeId: '1:20', spec },
    ...over,
  });
}
const msg = (s: Snag, d: CommentDetail = 'full') => formatCommentMessage(s, d);

describe('readable comment: the example from the brief', () => {
  it('text, Expected attached, measured colour', () => {
    const s = snag(TEXT, { expected: specLine(TEXT), measured: { hex: '#000000', deltaE: 32, against: '#542338' } });
    expect(msg(s)).toBe([
      'Price is black in the app — should be Cherry Cocoa.',
      '',
      '──────────',
      'Off-design · Android',
      'Price (text)',
      'Product info › Price row',
      'Font: Gotham Medium 14 / 16.8 · letter spacing 1',
      'Colour: #542338 (Cherry Cocoa)',
      'Size: 120 × 17',
      'App shows: #000000 (ΔE 32)',
      'SNAG-12',
    ].join('\n'));
  });
});

describe('readable comment: element types × Full / Short / None × Expected', () => {
  const cases: [string, Spec, string[], string[]][] = [
    ['text', TEXT,
      ['Font: Gotham Medium 14 / 16.8 · letter spacing 1', 'Colour: #542338 (Cherry Cocoa)', 'Size: 120 × 17'],
      ['Colour: #542338 (Cherry Cocoa)']],
    ['icon', ICON,
      ['Size: 24 × 24', 'Colour: #1C1C1E', 'Stroke: #FF0000 (color/alert) · 1.5 px'],
      ['Colour: #1C1C1E']],
    ['container', CONTAINER,
      ['Size: 343 × 56', 'Background: #FFFFFF 90%', 'Radius: 12', 'Padding: 16 12', 'Gap: 8'],
      ['Background: #FFFFFF 90%']],
    ['image', IMAGE,
      ['Size: 375 × 200', 'Radius: 8/8/0/0'],
      []],
  ];
  for (const [kind, spec, full, short] of cases) {
    for (const withExpected of [false, true]) {
      const label = `${kind}, ${withExpected ? 'with' : 'without'} Expected`;
      const s = snag(spec, withExpected ? { expected: specLine(spec) } : {});
      const head = ['Price is black in the app — should be Cherry Cocoa.', '', SEPARATOR, 'Off-design · Android', `Price (${kind})`];
      const design = withExpected ? [] : ['Design:'];
      it(`${label}: Full`, () => {
        expect(msg(s, 'full').split('\n')).toEqual([...head, 'Product info › Price row', ...design, ...full, 'SNAG-12']);
      });
      it(`${label}: Short`, () => {
        expect(msg(s, 'short').split('\n')).toEqual([...head, ...(short.length ? [...design, ...short] : []), 'SNAG-12']);
      });
      it(`${label}: None`, () => {
        expect(msg(s, 'none')).toBe('Price is black in the app — should be Cherry Cocoa.\n\nSNAG-12');
      });
    }
  }
});

describe('readable comment: rules', () => {
  it('shows only lines with a value', () => {
    const bare: Spec = { kind: 'container', width: 10.5, height: 20 };
    expect(msg(snag(bare)).split('\n').slice(5)).toEqual(['Product info › Price row', 'Design:', 'Size: 10.5 × 20', 'SNAG-12']);
    const plain: Spec = { ...TEXT, letterSpacing: '0', color: undefined };
    expect(msg(snag(plain))).toContain('\nFont: Gotham Medium 14 / 16.8\nSize: 120 × 17\n');
    const icon: Spec = { kind: 'icon', width: 16, height: 16, stroke: { hex: '#000000' } };
    expect(msg(snag(icon))).toContain('\nSize: 16 × 16\nStroke: #000000\nSNAG-12');
  });

  it('keeps % letter spacing, case and mixed styles on the Font line', () => {
    const s: Spec = { ...TEXT, letterSpacing: '-2%', textCase: 'Upper', mixed: true };
    expect(msg(snag(s))).toContain('Font: Gotham Medium 14 / 16.8 · letter spacing -2% · case Upper (mixed styles)');
  });

  it('labels design values “Design:” only when no Expected is attached', () => {
    expect(msg(snag(TEXT))).toContain('\nDesign:\nFont:');
    expect(msg(snag(TEXT, { expected: specLine(TEXT) }))).not.toContain('Design:');
  });

  it('shows a hand-written or legacy Expected as it is', () => {
    const s = snag(TEXT, { expected: 'Inter 17/22, #1C1C1E' });
    expect(msg(s).split('\n').slice(5)).toEqual(['Product info › Price row', 'Expected: Inter 17/22, #1C1C1E', 'SNAG-12']);
    expect(msg(s, 'short')).toContain('\nExpected: Inter 17/22, #1C1C1E\nSNAG-12');
  });

  it('puts severity in words with the platform, and the element with its type', () => {
    const s = snag(TEXT, { severity: 'P1', platform: 'both' });
    expect(snagDetails(s).severityLine).toBe('Broken · iOS + Android');
    expect(snagDetails(snag(TEXT, { severity: 'P3', platform: 'ios' })).severityLine).toBe('Polish · iOS');
    expect(snagDetails(s).elementLine).toBe('Price (text)');
  });

  it('shortens long paths in the middle; uses the screen when the element sits on it', () => {
    const long = 'PDP › Scroll view › Content stack › Product information section › Price and offers row › Price group › Price';
    const s = snag(TEXT, { element: { ...snag(TEXT).element, path: long } });
    const line = msg(s).split('\n')[5];
    expect(line.length).toBeLessThanOrEqual(60);
    expect(line).toMatch(/^Scroll view › … › .*Price group$/);
    expect(snagDetails(s).path).toBe('Scroll view › Content stack › Product information section › Price and offers row › Price group');
    const top = snag(TEXT, { element: { ...snag(TEXT).element, path: 'PDP › Price' } });
    expect(msg(top).split('\n')[5]).toBe('PDP');
  });

  it('measured colour: approx and no-ΔE forms; Short keeps it, None drops it', () => {
    expect(msg(snag(TEXT, { measured: { hex: '#000000', deltaE: 1.2, approx: true } }))).toContain('\nApp shows: #000000 (ΔE 1.2, approx.)\nSNAG-12');
    expect(msg(snag(IMAGE, { measured: { hex: '#ABCDEF' } }), 'short')).toMatch(/Price \(image\)\nApp shows: #ABCDEF\nSNAG-12$/);
    expect(msg(snag(TEXT, { measured: { hex: '#000000', deltaE: 32 } }), 'none')).not.toContain('App shows');
  });

  it('always ends with the SNAG id and trims the description', () => {
    for (const d of ['full', 'short', 'none'] as const) {
      const m = msg(snag(CONTAINER, { text: '  Too tall \n' }), d);
      expect(m.split('\n').at(-1)).toBe('SNAG-12');
      expect(m.startsWith('Too tall\n')).toBe(true);
    }
  });
});

describe('comment request', () => {
  it('posts to the file comments endpoint pinned to the screen at the element centre', () => {
    const req = buildCommentRequest('abc123', 'figd_token', makeSnag());
    expect(req.url).toBe('https://api.figma.com/v1/files/abc123/comments');
    expect(req.init.method).toBe('POST');
    expect(req.init.headers).toEqual({ 'X-Figma-Token': 'figd_token', 'Content-Type': 'application/json' });
    expect(JSON.parse(req.init.body)).toEqual({
      message: formatCommentMessage(makeSnag()),
      client_meta: { node_id: '1:2', node_offset: { x: 130, y: 411 } },
    });
  });
  it('uses the chosen detail level', () => {
    expect(JSON.parse(buildCommentRequest('k', 't', makeSnag(), 'none').init.body).message).toBe('Label is too light\n\nSNAG-1');
    expect(JSON.parse(buildCommentRequest('k', 't', makeSnag(), 'short').init.body).message).toBe(formatCommentMessage(makeSnag(), 'short'));
  });
});

describe('comment errors', () => {
  it('explains missing token or file key', () => {
    expect(commentPrecheck('abc', undefined)).toMatch(/personal access token.*file_comments:write.*Settings/);
    expect(commentPrecheck('abc', '  ')).toMatch(/token/);
    expect(commentPrecheck(undefined, 'x')).toMatch(/no file key/);
    expect(commentPrecheck('abc', 'x')).toBeNull();
  });
  it('maps HTTP failures to clear messages', () => {
    expect(commentErrorMessage(403, '{"status":403,"err":"Invalid token"}')).toMatch(/rejected \(invalid or expired\)/);
    expect(commentErrorMessage(401)).toMatch(/rejected/);
    expect(commentErrorMessage(403, '{"err":"Forbidden"}')).toMatch(/No permission to comment/);
    expect(commentErrorMessage(403, '{"err":"Invalid scope(s): file_comments:write"}')).toMatch(/missing the “Comments: write” scope/);
    expect(commentErrorMessage(404)).toMatch(/doesn’t have access/);
    expect(commentErrorMessage(0)).toMatch(/Couldn’t reach api.figma.com.*CORS/);
    expect(commentErrorMessage(429)).toMatch(/rate-limiting/);
    expect(commentErrorMessage(500, '{"err":"boom"}')).toBe('Figma returned 500: boom.');
  });
});
