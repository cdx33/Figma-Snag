import { figmaRgbToHex } from './color';
import { num } from './format';
import type { ColorValue, ContainerSpec, IconSpec, ImageSpec, Spec, SpecKind, TextSpec } from './types';

/**
 * The parts of a Figma node that spec extraction reads. Real SceneNodes satisfy it;
 * tests pass plain objects. `figma.mixed` is a symbol, so "mixed" is `typeof v === 'symbol'`.
 */
export interface SpecNode {
  type: string;
  name: string;
  width: number;
  height: number;
  visible?: boolean;
  children?: readonly SpecNode[];
  fills?: readonly PaintLike[] | symbol;
  strokes?: readonly PaintLike[];
  strokeWeight?: number | symbol;
  fillStyleId?: string | symbol;
  strokeStyleId?: string;
  cornerRadius?: number | symbol;
  topLeftRadius?: number;
  topRightRadius?: number;
  bottomRightRadius?: number;
  bottomLeftRadius?: number;
  layoutMode?: 'NONE' | 'HORIZONTAL' | 'VERTICAL' | 'GRID';
  paddingTop?: number;
  paddingRight?: number;
  paddingBottom?: number;
  paddingLeft?: number;
  itemSpacing?: number;
  primaryAxisAlignItems?: string;
  // text
  fontName?: { family: string; style: string } | symbol;
  fontSize?: number | symbol;
  lineHeight?: LineHeightLike | symbol;
  letterSpacing?: LetterSpacingLike | symbol;
  textCase?: string | symbol;
  textStyleId?: string | symbol;
  getStyledTextSegments?: (fields: any[]) => readonly TextSegmentLike[];
}

export interface PaintLike {
  type: string;
  visible?: boolean;
  opacity?: number;
  color?: { r: number; g: number; b: number };
  boundVariables?: { color?: { id: string } };
}
type LineHeightLike = { unit: 'AUTO' } | { unit: 'PIXELS' | 'PERCENT'; value: number };
type LetterSpacingLike = { unit: 'PIXELS' | 'PERCENT'; value: number };
interface TextSegmentLike {
  fontName: { family: string; style: string };
  fontSize: number;
  lineHeight: LineHeightLike;
  letterSpacing: LetterSpacingLike;
  textCase: string;
  fills: readonly PaintLike[];
  fillStyleId: string;
  textStyleId: string;
}

/** Looks up style and variable names (async in Figma's dynamic-page mode). */
export interface NameResolver {
  styleName(id: string): Promise<string | undefined>;
  variableName(id: string): Promise<string | undefined>;
}

const isMixed = (v: unknown): v is symbol => typeof v === 'symbol';
const VECTOR_TYPES = new Set(['VECTOR', 'BOOLEAN_OPERATION', 'STAR', 'LINE', 'ELLIPSE', 'POLYGON']);
const ICON_MAX = 64;

function visiblePaints(p: readonly PaintLike[] | symbol | undefined): PaintLike[] {
  if (!p || isMixed(p)) return [];
  return p.filter((x) => x.visible !== false);
}
const hasImageFill = (n: SpecNode) => visiblePaints(n.fills).some((p) => p.type === 'IMAGE');

/** True when every visible leaf is a vector shape (no text or images). */
function isVectorOnly(n: SpecNode): boolean {
  if (n.type === 'TEXT' || hasImageFill(n)) return false;
  if (VECTOR_TYPES.has(n.type)) return true;
  const kids = (n.children ?? []).filter((c) => c.visible !== false);
  return kids.length > 0 && kids.every(isVectorOnly);
}

export function classify(n: SpecNode): SpecKind {
  if (n.type === 'TEXT') return 'text';
  if (hasImageFill(n)) return 'image';
  if (VECTOR_TYPES.has(n.type)) return 'icon';
  const small = Math.max(n.width, n.height) <= ICON_MAX;
  if (small && (isVectorOnly(n) || /(^|[^a-z])(icon|ic)([^a-z]|$)/i.test(n.name)) && !(n.children ?? []).some((c) => c.type === 'TEXT')) {
    return 'icon';
  }
  return 'container';
}

async function paintColor(
  paints: readonly PaintLike[] | symbol | undefined,
  styleId: string | symbol | undefined,
  r: NameResolver,
): Promise<ColorValue | undefined> {
  const solid = visiblePaints(paints).find((p) => p.type === 'SOLID' && p.color);
  if (!solid || !solid.color) return undefined;
  const c: ColorValue = { hex: figmaRgbToHex(solid.color) };
  const opacity = solid.opacity ?? 1;
  if (opacity < 1) c.opacity = Math.round(opacity * 100) / 100;
  const varId = solid.boundVariables?.color?.id;
  if (varId) {
    const v = await r.variableName(varId);
    if (v) c.variable = v;
  }
  if (typeof styleId === 'string' && styleId) {
    const s = await r.styleName(styleId);
    if (s) c.style = s;
  }
  return c;
}

function radius(n: SpecNode): string | undefined {
  if (n.cornerRadius === undefined) return undefined;
  if (isMixed(n.cornerRadius)) {
    return [n.topLeftRadius, n.topRightRadius, n.bottomRightRadius, n.bottomLeftRadius].map((v) => num(v ?? 0)).join('/');
  }
  return n.cornerRadius ? num(n.cornerRadius) : undefined;
}

function lineHeightText(lh: LineHeightLike): string {
  if (lh.unit === 'AUTO') return 'auto';
  return lh.unit === 'PERCENT' ? `${num(lh.value)}%` : num(lh.value);
}
function letterSpacingText(ls: LetterSpacingLike): string {
  if (!ls.value) return '0';
  return ls.unit === 'PERCENT' ? `${num(ls.value)}%` : `${num(ls.value)}px`;
}
const CASE: Record<string, string> = {
  ORIGINAL: 'Original', UPPER: 'Upper', LOWER: 'Lower', TITLE: 'Title',
  SMALL_CAPS: 'Small caps', SMALL_CAPS_FORCED: 'Small caps (forced)',
};

async function textSpec(n: SpecNode, r: NameResolver): Promise<TextSpec> {
  const fields = ['fontName', 'fontSize', 'lineHeight', 'letterSpacing', 'textCase', 'fills', 'fillStyleId', 'textStyleId'];
  const mixed = [n.fontName, n.fontSize, n.lineHeight, n.letterSpacing, n.textCase, n.fills, n.fillStyleId, n.textStyleId].some(isMixed);
  let s: TextSegmentLike;
  if (mixed && n.getStyledTextSegments) {
    s = n.getStyledTextSegments(fields)[0];
  } else {
    s = {
      fontName: n.fontName as TextSegmentLike['fontName'],
      fontSize: n.fontSize as number,
      lineHeight: (n.lineHeight as LineHeightLike) ?? { unit: 'AUTO' },
      letterSpacing: (n.letterSpacing as LetterSpacingLike) ?? { unit: 'PIXELS', value: 0 },
      textCase: (n.textCase as string) ?? 'ORIGINAL',
      fills: (n.fills as readonly PaintLike[]) ?? [],
      fillStyleId: (n.fillStyleId as string) ?? '',
      textStyleId: (n.textStyleId as string) ?? '',
    };
  }
  const spec: TextSpec = {
    kind: 'text',
    width: n.width,
    height: n.height,
    fontFamily: s.fontName?.family ?? '?',
    fontStyle: s.fontName?.style ?? '?',
    fontSize: s.fontSize,
    lineHeight: lineHeightText(s.lineHeight),
    letterSpacing: letterSpacingText(s.letterSpacing),
    textCase: CASE[s.textCase] ?? s.textCase,
  };
  const color = await paintColor(s.fills, s.fillStyleId, r);
  if (color) spec.color = color;
  if (s.textStyleId) {
    const name = await r.styleName(s.textStyleId);
    if (name) spec.textStyle = name;
  }
  if (mixed) spec.mixed = true;
  return spec;
}

/** Depth-first search for the first visible vector descendant (including the node itself). */
function firstVector(n: SpecNode, pred: (v: SpecNode) => boolean): SpecNode | undefined {
  if (n.visible === false) return undefined;
  if (VECTOR_TYPES.has(n.type) && pred(n)) return n;
  for (const c of n.children ?? []) {
    const hit = firstVector(c, pred);
    if (hit) return hit;
  }
  return undefined;
}

async function iconSpec(n: SpecNode, r: NameResolver): Promise<IconSpec> {
  const spec: IconSpec = { kind: 'icon', width: n.width, height: n.height };
  const fillNode = firstVector(n, (v) => visiblePaints(v.fills).some((p) => p.type === 'SOLID'));
  const strokeNode = firstVector(n, (v) => visiblePaints(v.strokes).some((p) => p.type === 'SOLID'));
  if (fillNode) spec.fill = await paintColor(fillNode.fills, fillNode.fillStyleId, r);
  if (strokeNode) {
    spec.stroke = await paintColor(strokeNode.strokes, strokeNode.strokeStyleId, r);
    if (typeof strokeNode.strokeWeight === 'number') spec.strokeWidth = strokeNode.strokeWeight;
  }
  return spec;
}

async function containerSpec(n: SpecNode, r: NameResolver): Promise<ContainerSpec> {
  const spec: ContainerSpec = { kind: 'container', width: n.width, height: n.height };
  const bg = await paintColor(n.fills, n.fillStyleId, r);
  if (bg) spec.background = bg;
  const cr = radius(n);
  if (cr) spec.cornerRadius = cr;
  const border = await paintColor(n.strokes, n.strokeStyleId, r);
  if (border && n.strokeWeight !== undefined) {
    spec.border = { color: border, width: isMixed(n.strokeWeight) ? 'mixed' : num(n.strokeWeight) };
  }
  if (n.layoutMode === 'HORIZONTAL' || n.layoutMode === 'VERTICAL') {
    const p = [n.paddingTop, n.paddingRight, n.paddingBottom, n.paddingLeft].map((v) => v ?? 0);
    const padding = p.every((v) => v === p[0]) ? num(p[0]) : p.map(num).join(' ');
    spec.autoLayout = {
      direction: n.layoutMode === 'HORIZONTAL' ? 'horizontal' : 'vertical',
      padding,
      gap: n.primaryAxisAlignItems === 'SPACE_BETWEEN' ? 'auto' : num(n.itemSpacing ?? 0),
    };
  }
  return spec;
}

function imageSpec(n: SpecNode): ImageSpec {
  const spec: ImageSpec = { kind: 'image', width: n.width, height: n.height };
  const cr = radius(n);
  if (cr) spec.cornerRadius = cr;
  return spec;
}

export async function extractSpec(n: SpecNode, r: NameResolver): Promise<Spec> {
  switch (classify(n)) {
    case 'text': return textSpec(n, r);
    case 'icon': return iconSpec(n, r);
    case 'image': return imageSpec(n);
    default: return containerSpec(n, r);
  }
}

/** The colour a measured pixel should be compared with. */
export function primaryColor(spec: Spec): ColorValue | undefined {
  switch (spec.kind) {
    case 'text': return spec.color;
    case 'icon': return spec.fill ?? spec.stroke;
    case 'container': return spec.background;
    default: return undefined;
  }
}

/** Very small elements (or small text) make a pixel sample unreliable. */
export function isApproxElement(spec: Spec): boolean {
  if (spec.kind === 'text') return spec.fontSize < 12;
  return Math.min(spec.width, spec.height) < 8;
}

export function colorText(c: ColorValue): string {
  let s = c.hex;
  if (c.opacity !== undefined) s += ` ${Math.round(c.opacity * 100)}%`;
  const name = c.variable ?? c.style;
  if (name) s += ` (${name})`;
  return s;
}

/** Inspector rows: [label, value]. */
export function specRows(spec: Spec): [string, string][] {
  const size: [string, string] = ['Size', `${num(spec.width)} × ${num(spec.height)}`];
  switch (spec.kind) {
    case 'text': {
      const rows: [string, string][] = [
        ['Font', `${spec.fontFamily} ${spec.fontStyle}`],
        ['Size', num(spec.fontSize)],
        ['Line height', spec.lineHeight],
        ['Letter spacing', spec.letterSpacing],
        ['Case', spec.textCase],
      ];
      if (spec.color) rows.push(['Colour', colorText(spec.color)]);
      if (spec.textStyle) rows.push(['Text style', spec.textStyle]);
      if (spec.mixed) rows.push(['Note', 'Mixed styles — first run shown']);
      return rows;
    }
    case 'icon': {
      const rows: [string, string][] = [size];
      if (spec.fill) rows.push(['Fill', colorText(spec.fill)]);
      if (spec.stroke) rows.push(['Stroke', colorText(spec.stroke)]);
      if (spec.strokeWidth !== undefined) rows.push(['Stroke width', num(spec.strokeWidth)]);
      return rows;
    }
    case 'container': {
      const rows: [string, string][] = [size];
      if (spec.background) rows.push(['Background', colorText(spec.background)]);
      if (spec.cornerRadius) rows.push(['Radius', spec.cornerRadius]);
      if (spec.border) rows.push(['Border', `${spec.border.width} ${colorText(spec.border.color)}`]);
      if (spec.autoLayout) {
        rows.push(['Auto layout', spec.autoLayout.direction]);
        rows.push(['Padding', spec.autoLayout.padding]);
        rows.push(['Gap', spec.autoLayout.gap]);
      }
      return rows;
    }
    case 'image': {
      const rows: [string, string][] = [size];
      if (spec.cornerRadius) rows.push(['Radius', spec.cornerRadius]);
      return rows;
    }
  }
}

/** One-line description of a spec, used for "Expected". */
export function specLine(spec: Spec): string {
  const size = `${num(spec.width)}×${num(spec.height)}`;
  const parts: string[] = [];
  switch (spec.kind) {
    case 'text':
      parts.push(`${spec.fontFamily} ${spec.fontStyle} ${num(spec.fontSize)}/${spec.lineHeight}`);
      if (spec.letterSpacing !== '0') parts.push(`letter spacing ${spec.letterSpacing}`);
      if (spec.textCase !== 'Original') parts.push(`case ${spec.textCase}`);
      if (spec.color) parts.push(colorText(spec.color));
      if (spec.textStyle) parts.push(`style ${spec.textStyle}`);
      break;
    case 'icon':
      parts.push(size);
      if (spec.fill) parts.push(`fill ${colorText(spec.fill)}`);
      if (spec.stroke) parts.push(`stroke ${colorText(spec.stroke)}${spec.strokeWidth !== undefined ? ` ${num(spec.strokeWidth)}px` : ''}`);
      break;
    case 'container':
      parts.push(size);
      if (spec.background) parts.push(`bg ${colorText(spec.background)}`);
      if (spec.cornerRadius) parts.push(`radius ${spec.cornerRadius}`);
      if (spec.border) parts.push(`border ${spec.border.width}px ${colorText(spec.border.color)}`);
      if (spec.autoLayout) parts.push(`padding ${spec.autoLayout.padding}`, `gap ${spec.autoLayout.gap}`);
      break;
    case 'image':
      parts.push(size);
      if (spec.cornerRadius) parts.push(`radius ${spec.cornerRadius}`);
      break;
  }
  return parts.join(', ');
}
