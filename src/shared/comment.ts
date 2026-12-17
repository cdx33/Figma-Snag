import { num } from './format';
import { shortPath } from './layout';
import { SEVERITY } from './severity';
import { colorText, primaryColor, specLine } from './spec';
import { PATH_SEPARATOR } from './tree';
import { PLATFORM_LABEL, type Snag, type Spec } from './types';

export const FIGMA_API = 'https://api.figma.com';
export const TOKEN_SCOPE = 'file_comments:write';
/** Optional: lets the token test show who the token belongs to. */
export const USER_SCOPE = 'current_user:read';

export function measuredText(m: NonNullable<Snag['measured']>): string {
  if (m.deltaE === undefined) return m.hex;
  return `${m.hex} (ΔE ${m.deltaE}${m.approx ? ', approx.' : ''})`;
}

/** How much detail a Figma comment carries after the description. */
export type CommentDetail = 'full' | 'short' | 'none';
export const COMMENT_DETAILS: readonly CommentDetail[] = ['full', 'short', 'none'];

/** Line between the description and the details (Figma comments are plain text). */
export const SEPARATOR = '──────────';
const PATH_MAX = 60;

/** The readable pieces of a snag, shared by Figma comments and snags.md. */
export interface SnagDetails {
  /** "Off-design · Android" */
  severityLine: string;
  /** "Price (text)" */
  elementLine: string;
  /** Ancestors between the screen and the element (the screen when there are none). Full, not shortened. */
  path: string;
  /** "Design:" when the lines are the element's design values, not an attached Expected target. */
  specHeader?: 'Design:';
  /** Labelled lines: "Font: …", "Colour: …", "Size: …". */
  specLines: string[];
  /** "App shows: #000000 (ΔE 32)" */
  measuredLine?: string;
  id: string;
}

const size = (w: number, hh: number) => `${num(w)} × ${num(hh)}`;
/** "1px" → "1", "-2%" stays. */
const spacing = (ls: string) => ls.replace(/px$/, '');

/** Labelled spec lines by element type; only lines with a value. */
export function specDetailLines(spec: Spec): string[] {
  const lines: string[] = [];
  switch (spec.kind) {
    case 'text': {
      let font = `Font: ${spec.fontFamily} ${spec.fontStyle} ${num(spec.fontSize)} / ${spec.lineHeight}`;
      if (spec.letterSpacing && spec.letterSpacing !== '0') font += ` · letter spacing ${spacing(spec.letterSpacing)}`;
      if (spec.textCase && spec.textCase !== 'Original') font += ` · case ${spec.textCase}`;
      if (spec.mixed) font += ' (mixed styles)';
      lines.push(font);
      if (spec.color) lines.push(`Colour: ${colorText(spec.color)}`);
      lines.push(`Size: ${size(spec.width, spec.height)}`);
      break;
    }
    case 'icon':
      lines.push(`Size: ${size(spec.width, spec.height)}`);
      if (spec.fill) lines.push(`Colour: ${colorText(spec.fill)}`);
      if (spec.stroke) lines.push(`Stroke: ${colorText(spec.stroke)}${spec.strokeWidth !== undefined ? ` · ${num(spec.strokeWidth)} px` : ''}`);
      break;
    case 'container':
      lines.push(`Size: ${size(spec.width, spec.height)}`);
      if (spec.background) lines.push(`Background: ${colorText(spec.background)}`);
      if (spec.cornerRadius) lines.push(`Radius: ${spec.cornerRadius}`);
      if (spec.autoLayout) {
        lines.push(`Padding: ${spec.autoLayout.padding}`);
        lines.push(`Gap: ${spec.autoLayout.gap}`);
      }
      break;
    case 'image':
      lines.push(`Size: ${size(spec.width, spec.height)}`);
      if (spec.cornerRadius) lines.push(`Radius: ${spec.cornerRadius}`);
      break;
  }
  return lines;
}

/** The one colour line Short comments keep: text colour, icon fill/stroke or background. */
function colourLine(spec: Spec): string | undefined {
  const c = primaryColor(spec);
  if (!c) return undefined;
  return `${spec.kind === 'container' ? 'Background' : 'Colour'}: ${colorText(c)}`;
}

export function snagDetails(snag: Snag, detail: CommentDetail = 'full'): SnagDetails {
  const parts = snag.element.path.split(PATH_SEPARATOR);
  const name = parts[parts.length - 1] || snag.element.path;
  const ancestors = parts.slice(1, -1);
  const path = ancestors.length ? ancestors.join(PATH_SEPARATOR) : snag.screen.name || parts[0];
  const spec = snag.element.spec;
  // The chip attaches specLine(spec); anything else is a hand-written or legacy Expected.
  const expectedIsSpec = !!snag.expected && snag.expected === specLine(spec);
  let specLines: string[];
  if (detail === 'none') specLines = [];
  else if (snag.expected && !expectedIsSpec) specLines = [`Expected: ${snag.expected}`];
  else if (detail === 'short') specLines = [colourLine(spec)].filter((l): l is string => !!l);
  else specLines = specDetailLines(spec);
  return {
    severityLine: `${SEVERITY[snag.severity].word} · ${PLATFORM_LABEL[snag.platform]}`,
    elementLine: `${name} (${spec.kind})`,
    path,
    specHeader: !snag.expected && specLines.length ? 'Design:' : undefined,
    specLines,
    measuredLine: snag.measured && detail !== 'none' ? `App shows: ${measuredText(snag.measured)}` : undefined,
    id: snag.id,
  };
}

/**
 * Plain-text Figma comment: the description, a separator, short labelled lines, and the
 * SNAG id last (it matches comments to snags).
 */
export function formatCommentMessage(snag: Snag, detail: CommentDetail = 'full'): string {
  const text = snag.text.trim();
  if (detail === 'none') return `${text}\n\n${snag.id}`;
  const d = snagDetails(snag, detail);
  const lines = [text, '', SEPARATOR, d.severityLine, d.elementLine];
  if (detail === 'full') lines.push(shortPath(d.path, PATH_MAX));
  if (d.specHeader) lines.push(d.specHeader);
  lines.push(...d.specLines);
  if (d.measuredLine) lines.push(d.measuredLine);
  lines.push(d.id);
  return lines.join('\n');
}

export interface CommentRequest {
  url: string;
  init: { method: 'POST'; headers: Record<string, string>; body: string };
}

/**
 * POST /v1/files/:key/comments, pinned to the screen at the element's centre
 * (the REST API pins comments to a frame plus an offset inside it).
 */
export function buildCommentRequest(fileKey: string, token: string, snag: Snag, detail: CommentDetail = 'full'): CommentRequest {
  const { box } = snag;
  const body = {
    message: formatCommentMessage(snag, detail),
    client_meta: {
      node_id: snag.screen.nodeId,
      node_offset: { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) },
    },
  };
  return {
    url: `${FIGMA_API}/v1/files/${encodeURIComponent(fileKey)}/comments`,
    init: {
      method: 'POST',
      headers: { 'X-Figma-Token': token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  };
}

/** Problems found before sending; null when the comment can be posted. */
export function commentPrecheck(fileKey: string | undefined, token: string | undefined): string | null {
  if (!fileKey) return 'This file has no file key (it may be unsaved or a local draft), so Figma comments are unavailable.';
  if (!token || !token.trim()) return `Add a Figma personal access token (scope ${TOKEN_SCOPE}) in Settings to post comments.`;
  return null;
}

/** Turns an HTTP failure into something a person can act on. status 0 = network error. */
export function errorDetail(body = ''): string {
  try {
    const j = JSON.parse(body);
    return String(j.err ?? j.message ?? '');
  } catch {
    return body.slice(0, 200);
  }
}

export const NETWORK_ERROR = 'Couldn’t reach api.figma.com — no connection, or a VPN, proxy or browser policy blocked the request (CORS). Check your connection and try again.';

export function commentErrorMessage(status: number, body = ''): string {
  const detail = errorDetail(body);
  if (status === 0) return NETWORK_ERROR;
  if (status === 403 && /scope/i.test(detail)) {
    return `Your token is missing the “Comments: write” scope (${TOKEN_SCOPE}). Create a new token with that scope in Settings.`;
  }
  if (status === 401 || (status === 403 && /invalid token|token expired/i.test(detail))) {
    return `Your Figma token was rejected (invalid or expired). Create a new token with the ${TOKEN_SCOPE} scope and save it in Settings.`;
  }
  if (status === 403) {
    return `No permission to comment on this file. Check that the token’s account can open and comment on the file, and that the token has the ${TOKEN_SCOPE} scope.`;
  }
  if (status === 404) return 'File not found for this token. The token’s Figma account doesn’t have access to this file.';
  if (status === 429) return 'Figma is rate-limiting requests. Wait a minute and try again.';
  return `Figma returned ${status}${detail ? `: ${detail}` : ''}.`;
}
