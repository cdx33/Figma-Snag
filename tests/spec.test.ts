import { describe, expect, it } from 'vitest';
import { classify, extractSpec, isApproxElement, primaryColor, specLine, specRows } from '../src/shared/spec';
import { MIXED, names, node, solid } from './helpers';

describe('classify', () => {
  it('recognises each kind', () => {
    expect(classify(node({ type: 'TEXT' }))).toBe('text');
    expect(classify(node({ type: 'VECTOR' }))).toBe('icon');
    expect(classify(node({ type: 'RECTANGLE', fills: [{ type: 'IMAGE' }] }))).toBe('image');
    expect(classify(node({ type: 'FRAME', width: 343, height: 56 }))).toBe('container');
    expect(classify(node({ type: 'RECTANGLE' }))).toBe('container');
  });

  it('treats small vector-only frames and instances as icons', () => {
    const icon = node({ type: 'INSTANCE', name: 'chevron', width: 24, height: 24, children: [node({ type: 'VECTOR', width: 8, height: 14 })] });
    expect(classify(icon)).toBe('icon');
    expect(classify(node({ type: 'FRAME', name: 'ic_close', width: 24, height: 24, children: [] }))).toBe('icon');
  });

  it('does not treat large frames or frames with text as icons', () => {
    expect(classify(node({ type: 'FRAME', width: 200, height: 200, children: [node({ type: 'VECTOR' })] }))).toBe('container');
    expect(classify(node({ type: 'FRAME', name: 'icon button', width: 40, height: 40, children: [node({ type: 'TEXT' })] }))).toBe('container');
  });

  it('ignores hidden image fills', () => {
    expect(classify(node({ type: 'RECTANGLE', fills: [{ type: 'IMAGE', visible: false }] }))).toBe('container');
  });
});

describe('text spec', () => {
  it('reads font, line height, letter spacing, case, colour and names', async () => {
    const spec = await extractSpec(node({
      type: 'TEXT', width: 120, height: 22,
      fontName: { family: 'Inter', style: 'Semi Bold' }, fontSize: 17,
      lineHeight: { unit: 'PIXELS', value: 22 }, letterSpacing: { unit: 'PERCENT', value: -2 },
      textCase: 'UPPER', fills: [solid(0.11, 0.11, 0.118, { boundVariables: { color: { id: 'V:primary' } } })],
      fillStyleId: '', textStyleId: 'S:text',
    }), names);
    expect(spec).toEqual({
      kind: 'text', width: 120, height: 22, fontFamily: 'Inter', fontStyle: 'Semi Bold', fontSize: 17,
      lineHeight: '22', letterSpacing: '-2%', textCase: 'Upper',
      color: { hex: '#1C1C1E', variable: 'color/text/primary' }, textStyle: 'Body/Strong',
    });
    expect(specLine(spec)).toBe('Inter Semi Bold 17/22, letter spacing -2%, case Upper, #1C1C1E (color/text/primary), style Body/Strong');
  });

  it('formats auto and percent line heights and pixel letter spacing', async () => {
    const auto = await extractSpec(node({ type: 'TEXT', fontName: { family: 'Roboto', style: 'Regular' }, fontSize: 14, lineHeight: { unit: 'AUTO' }, letterSpacing: { unit: 'PIXELS', value: 0.25 }, textCase: 'ORIGINAL', fills: [] }), names);
    expect(auto).toMatchObject({ lineHeight: 'auto', letterSpacing: '0.25px', textCase: 'Original' });
    expect(auto).not.toHaveProperty('color');
    const pct = await extractSpec(node({ type: 'TEXT', fontName: { family: 'Roboto', style: 'Regular' }, fontSize: 14, lineHeight: { unit: 'PERCENT', value: 150 }, letterSpacing: { unit: 'PERCENT', value: 0 }, textCase: 'TITLE', fills: [] }), names);
    expect(pct).toMatchObject({ lineHeight: '150%', letterSpacing: '0', textCase: 'Title' });
  });

  it('uses the first styled segment for mixed text and flags it', async () => {
    const spec = await extractSpec(node({
      type: 'TEXT', fontName: MIXED, fontSize: MIXED, lineHeight: MIXED, letterSpacing: MIXED, textCase: 'ORIGINAL', fills: MIXED, fillStyleId: MIXED, textStyleId: MIXED,
      getStyledTextSegments: () => [{
        fontName: { family: 'SF Pro Text', style: 'Bold' }, fontSize: 13, lineHeight: { unit: 'AUTO' }, letterSpacing: { unit: 'PIXELS', value: 0 },
        textCase: 'ORIGINAL', fills: [solid(1, 0, 0)], fillStyleId: '', textStyleId: '',
      }],
    }), names);
    expect(spec).toMatchObject({ fontFamily: 'SF Pro Text', fontStyle: 'Bold', fontSize: 13, color: { hex: '#FF0000' }, mixed: true });
  });

  it('records opacity below 100% and paint style names', async () => {
    const spec = await extractSpec(node({ type: 'TEXT', fontName: { family: 'Inter', style: 'Regular' }, fontSize: 12, lineHeight: { unit: 'AUTO' }, letterSpacing: { unit: 'PIXELS', value: 0 }, textCase: 'ORIGINAL', fills: [solid(0, 0, 0, { opacity: 0.6 })], fillStyleId: 'S:fill' }), names);
    expect(spec).toMatchObject({ color: { hex: '#000000', opacity: 0.6, style: 'Surface/Card' } });
    expect(specRows(spec)).toContainEqual(['Colour', '#000000 60% (Surface/Card)']);
  });
});

describe('icon spec', () => {
  it('reads size, fill, stroke and stroke width from vectors inside the icon', async () => {
    const spec = await extractSpec(node({
      type: 'INSTANCE', name: 'Icon/Close', width: 24, height: 24,
      children: [
        node({ type: 'VECTOR', fills: [solid(0.2, 0.2, 0.2)], fillStyleId: 'S:icon' }),
        node({ type: 'VECTOR', fills: [], strokes: [solid(1, 1, 1)], strokeWeight: 1.5 }),
      ],
    }), names);
    expect(spec).toEqual({ kind: 'icon', width: 24, height: 24, fill: { hex: '#333333', style: 'Icon/Primary' }, stroke: { hex: '#FFFFFF' }, strokeWidth: 1.5 });
    expect(specLine(spec)).toBe('24×24, fill #333333 (Icon/Primary), stroke #FFFFFF 1.5px');
  });

  it('skips hidden vectors', async () => {
    const spec = await extractSpec(node({
      type: 'FRAME', name: 'icon', width: 16, height: 16,
      children: [node({ type: 'VECTOR', visible: false, fills: [solid(1, 0, 0)] }), node({ type: 'VECTOR', fills: [solid(0, 0, 1)] })],
    }), names);
    expect(spec).toMatchObject({ kind: 'icon', fill: { hex: '#0000FF' } });
  });
});

describe('container spec', () => {
  it('reads background, radius, border and auto layout', async () => {
    const spec = await extractSpec(node({
      type: 'FRAME', width: 343, height: 56, fills: [solid(1, 1, 1)], cornerRadius: 12,
      strokes: [solid(0.898, 0.898, 0.898, { boundVariables: { color: { id: 'V:border' } } })], strokeWeight: 1,
      layoutMode: 'HORIZONTAL', paddingTop: 12, paddingRight: 16, paddingBottom: 12, paddingLeft: 16, itemSpacing: 8,
    }), names);
    expect(spec).toEqual({
      kind: 'container', width: 343, height: 56, background: { hex: '#FFFFFF' }, cornerRadius: '12',
      border: { color: { hex: '#E5E5E5', variable: 'color/border' }, width: '1' },
      autoLayout: { direction: 'horizontal', padding: '12 16 12 16', gap: '8' },
    });
    expect(specLine(spec)).toBe('343×56, bg #FFFFFF, radius 12, border 1px #E5E5E5 (color/border), padding 12 16 12 16, gap 8');
  });

  it('handles mixed corners, uniform padding and space-between gap', async () => {
    const spec = await extractSpec(node({
      type: 'FRAME', cornerRadius: MIXED, topLeftRadius: 16, topRightRadius: 16, bottomRightRadius: 0, bottomLeftRadius: 0,
      layoutMode: 'VERTICAL', paddingTop: 8, paddingRight: 8, paddingBottom: 8, paddingLeft: 8, itemSpacing: 4, primaryAxisAlignItems: 'SPACE_BETWEEN',
    }), names);
    expect(spec).toMatchObject({ cornerRadius: '16/16/0/0', autoLayout: { direction: 'vertical', padding: '8', gap: 'auto' } });
    expect(spec).not.toHaveProperty('background');
  });

  it('omits zero radius and auto layout when there is none', async () => {
    const spec = await extractSpec(node({ type: 'GROUP', cornerRadius: 0, layoutMode: 'NONE' }), names);
    expect(spec).toEqual({ kind: 'container', width: 100, height: 40 });
  });
});

describe('image spec', () => {
  it('reads size and radius', async () => {
    const spec = await extractSpec(node({ type: 'RECTANGLE', width: 343, height: 200, cornerRadius: 8, fills: [{ type: 'IMAGE' }] }), names);
    expect(spec).toEqual({ kind: 'image', width: 343, height: 200, cornerRadius: '8' });
    expect(specLine(spec)).toBe('343×200, radius 8');
    expect(primaryColor(spec)).toBeUndefined();
  });
});

describe('helpers', () => {
  it('flags very small elements as approximate', () => {
    expect(isApproxElement({ kind: 'icon', width: 6, height: 24 })).toBe(true);
    expect(isApproxElement({ kind: 'icon', width: 24, height: 24 })).toBe(false);
    expect(isApproxElement({ kind: 'text', width: 50, height: 14, fontFamily: 'a', fontStyle: 'b', fontSize: 11, lineHeight: 'auto', letterSpacing: '0', textCase: 'Original' })).toBe(true);
  });
});
