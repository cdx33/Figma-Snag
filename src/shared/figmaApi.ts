import { buildCommentRequest, type CommentDetail, commentErrorMessage, errorDetail, FIGMA_API, NETWORK_ERROR, TOKEN_SCOPE } from './comment';
import type { Snag } from './types';

/** The subset of window.fetch used here (tests pass a mock). */
export type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{
  ok: boolean;
  status: number;
  text(): Promise<string>;
}>;

export type PostResult = { ok: true; id?: string } | { ok: false; status: number; reason: string };

/** Sends one comment. Never throws: network/CORS failures come back as status 0 with a reason. */
export async function postComment(fetchFn: FetchLike, fileKey: string, token: string, snag: Snag, detail: CommentDetail = 'full'): Promise<PostResult> {
  const req = buildCommentRequest(fileKey, token.trim(), snag, detail);
  let res: Awaited<ReturnType<FetchLike>>;
  try {
    res = await fetchFn(req.url, req.init);
  } catch {
    // fetch rejects with a TypeError for offline, DNS, TLS and CORS failures alike.
    return { ok: false, status: 0, reason: NETWORK_ERROR };
  }
  const body = await res.text().catch(() => '');
  if (!res.ok) return { ok: false, status: res.status, reason: commentErrorMessage(res.status, body) };
  try {
    const id = JSON.parse(body).id;
    return { ok: true, id: id ? String(id) : undefined };
  } catch {
    return { ok: true };
  }
}

export type CommentAccess = 'ok' | 'missing-scope' | 'no-access' | 'no-file-key' | 'unknown';

export interface TokenTest {
  /** false when the token itself was rejected or the API couldn't be reached. */
  valid: boolean;
  /** Handle from GET /v1/me, when the token may read it. */
  user?: string;
  /** The token works but lacks current_user:read, so the name is unknown. */
  userHidden?: boolean;
  comments: CommentAccess;
  /** One line for the person: what's wrong and what to do. */
  message: string;
}

const isScopeError = (status: number, body: string) => status === 403 && /scope/i.test(errorDetail(body));
const isInvalidToken = (status: number, body: string) => status === 401 || (status === 403 && /invalid token|token expired|expired/i.test(errorDetail(body)));

/**
 * 1. GET /v1/me — is the token valid, and whose is it?
 * 2. POST /v1/files/:key/comments with an empty body — posts nothing. Figma checks the token,
 *    scope and file access first, so 400 (missing message) means commenting is allowed.
 */
export async function testToken(fetchFn: FetchLike, token: string, fileKey: string | undefined): Promise<TokenTest> {
  const t = token.trim();
  if (!t) return { valid: false, comments: 'unknown', message: 'Paste a token first.' };
  const headers = { 'X-Figma-Token': t };
  let user: string | undefined;
  let userHidden = false;
  try {
    const me = await fetchFn(`${FIGMA_API}/v1/me`, { method: 'GET', headers });
    const body = await me.text().catch(() => '');
    if (me.ok) {
      try {
        const j = JSON.parse(body);
        user = String(j.handle ?? j.email ?? '') || undefined;
      } catch {
        // valid, but no readable name
      }
    } else if (isScopeError(me.status, body)) {
      userHidden = true;
    } else if (isInvalidToken(me.status, body)) {
      return { valid: false, comments: 'unknown', message: 'Figma rejected this token (invalid or expired). Generate a new one and paste it again.' };
    } else if (me.status === 429) {
      return { valid: false, comments: 'unknown', message: 'Figma is rate-limiting requests. Wait a minute and test again.' };
    } else {
      return { valid: false, comments: 'unknown', message: `Figma returned ${me.status}${errorDetail(body) ? `: ${errorDetail(body)}` : ''}.` };
    }
  } catch {
    return { valid: false, comments: 'unknown', message: NETWORK_ERROR };
  }

  const who = user ? `Connected as ${user}` : 'Token works';
  if (!fileKey) {
    return { valid: true, user, userHidden, comments: 'no-file-key', message: `${who}. This file has no file key (unsaved or a local draft), so comments can’t be posted here.` };
  }
  let status: number, body: string;
  try {
    const res = await fetchFn(`${FIGMA_API}/v1/files/${encodeURIComponent(fileKey)}/comments`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: '{}',
    });
    status = res.status;
    body = await res.text().catch(() => '');
  } catch {
    return { valid: true, user, userHidden, comments: 'unknown', message: `${who}, but the comment check couldn’t reach Figma. Try posting a snag.` };
  }
  if (status === 400) return { valid: true, user, userHidden, comments: 'ok', message: `${who} ✓ — comments allowed on this file.` };
  if (isScopeError(status, body)) {
    return { valid: true, user, userHidden, comments: 'missing-scope', message: `${who}, but it can’t write comments. Generate a token with “Comments: write” (${TOKEN_SCOPE}).` };
  }
  if (isInvalidToken(status, body)) {
    return { valid: false, user, comments: 'unknown', message: 'Figma rejected this token (invalid or expired). Generate a new one and paste it again.' };
  }
  if (status === 403 || status === 404) {
    return { valid: true, user, userHidden, comments: 'no-access', message: `${who}, but that account has no access to this file. Use a token from an account that can open and comment on it.` };
  }
  return { valid: true, user, userHidden, comments: 'unknown', message: `${who}. Couldn’t confirm comment access (Figma returned ${status}) — try posting a snag.` };
}
