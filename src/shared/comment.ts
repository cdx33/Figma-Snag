import { severityLabel } from './severity';
import { PLATFORM_LABEL, type Snag } from './types';

export const FIGMA_API = 'https://api.figma.com';
export const TOKEN_SCOPE = 'file_comments:write';
/** Optional: lets the token test show who the token belongs to. */
export const USER_SCOPE = 'current_user:read';

export function measuredText(m: NonNullable<Snag['measured']>): string {
  if (m.deltaE === undefined) return m.hex;
  return `${m.hex} (ΔE ${m.deltaE}${m.approx ? ', approx.' : ''})`;
}

export function formatCommentMessage(snag: Snag): string {
  const lines = [
    `[${snag.id} · ${severityLabel(snag.severity)} · ${PLATFORM_LABEL[snag.platform]}] ${snag.text}`,
    `Element: ${snag.element.path} (${snag.element.type})`,
  ];
  if (snag.expected) lines.push(`Expected: ${snag.expected}`);
  if (snag.measured) lines.push(`Measured: ${measuredText(snag.measured)}`);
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
export function buildCommentRequest(fileKey: string, token: string, snag: Snag): CommentRequest {
  const { box } = snag;
  const body = {
    message: formatCommentMessage(snag),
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
