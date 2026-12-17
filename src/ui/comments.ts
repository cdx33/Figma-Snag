import { commentPrecheck } from '../shared/comment';
import { postComment, testToken, type TokenTest } from '../shared/figmaApi';
import type { Snag } from '../shared/types';
import { toast } from './dom';
import { call } from './rpc';
import { changed, state } from './state';

export const TOKEN_KEY = 'token';
export const TOKEN_TEST_KEY = 'token-test';

export async function getToken(): Promise<string | undefined> {
  const t = (await call('kvGet', TOKEN_KEY)) as string | undefined;
  return t || undefined;
}

/** The plugin iframe's own fetch; requests go to api.figma.com only (see manifest networkAccess). */
const browserFetch = (url: string, init?: RequestInit) => fetch(url, init);

/** Posts one snag as a comment and records its id. Returns an error message or null. */
export async function postSnagComment(snag: Snag): Promise<string | null> {
  const fileKey = state.init?.fileKey;
  const token = await getToken();
  const pre = commentPrecheck(fileKey, token);
  if (pre) return pre;
  const res = await postComment(browserFetch, fileKey!, token!, snag, state.defaults.commentDetail);
  if (!res.ok) return res.reason;
  if (res.id) {
    await call('updateSnag', snag.id, { commentId: res.id }).catch(() => undefined);
  } else {
    // Posted, but Figma didn't return an id: still mark it so the 💬 shows.
    await call('updateSnag', snag.id, { commentId: 'posted' }).catch(() => undefined);
  }
  return null;
}

/** Posts with progress and result toasts; Retry re-runs it. */
export async function postWithToasts(snag: Snag, prefix: string, onDone: () => void) {
  toast(`${prefix}Posting comment…`);
  const failure = await postSnagComment(snag);
  if (failure) {
    toast(`${prefix}Comment not posted: ${failure}`, { error: true, action: { label: 'Retry', run: () => postWithToasts(snag, '', onDone) } });
  } else {
    toast(`${prefix}Posted as a Figma comment ✓`);
  }
  onDone();
}

export interface SavedTest extends TokenTest {
  at: string;
}

/** Tests a token; saves it (and the result) only if Figma accepted it. */
export async function testAndSave(token: string): Promise<TokenTest> {
  const result = await testToken(browserFetch, token, state.init?.fileKey);
  if (result.valid) {
    await call('kvSet', TOKEN_KEY, token.trim());
    await call('kvSet', TOKEN_TEST_KEY, { ...result, at: new Date().toISOString() } satisfies SavedTest);
    state.hasToken = true;
    changed();
  }
  return result;
}

export async function removeToken() {
  await call('kvDelete', TOKEN_KEY);
  await call('kvDelete', TOKEN_TEST_KEY);
  state.hasToken = false;
  changed();
}

export async function lastTest(): Promise<SavedTest | undefined> {
  return (await call('kvGet', TOKEN_TEST_KEY)) as SavedTest | undefined;
}
