import { describe, expect, it, vi } from 'vitest';
import { formatCommentMessage } from '../src/shared/comment';
import { postComment, testToken, type FetchLike } from '../src/shared/figmaApi';
import { makeSnag } from './helpers';

type Reply = { status: number; body?: unknown } | Error;
/** Mock fetch: replies are matched by "METHOD path" and recorded. */
function mockFetch(routes: Record<string, Reply>) {
  const calls: { url: string; method: string; headers: Record<string, string>; body?: string }[] = [];
  const fn = vi.fn<FetchLike>(async (url, init = {}) => {
    const method = init.method ?? 'GET';
    calls.push({ url, method, headers: init.headers ?? {}, body: init.body });
    const key = `${method} ${new URL(url).pathname}`;
    const r = routes[key];
    if (!r) throw new Error(`unexpected ${key}`);
    if (r instanceof Error) throw r;
    const text = typeof r.body === 'string' ? r.body : JSON.stringify(r.body ?? {});
    return { ok: r.status >= 200 && r.status < 300, status: r.status, text: async () => text };
  });
  return { fn, calls };
}

const ME = 'GET /v1/me';
const COMMENTS = 'POST /v1/files/KEY/comments';
const networkError = () => new TypeError('Failed to fetch');

describe('testToken', () => {
  it('connected: shows the name, and an empty POST answered with 400 means comments are allowed', async () => {
    const { fn, calls } = mockFetch({ [ME]: { status: 200, body: { handle: 'Sam' } }, [COMMENTS]: { status: 400, body: { err: 'message is required' } } });
    const r = await testToken(fn, '  figd_abc ', 'KEY');
    expect(r).toMatchObject({ valid: true, user: 'Sam', comments: 'ok' });
    expect(r.message).toBe('Connected as Sam ✓ — comments allowed on this file.');
    expect(calls[0]).toMatchObject({ url: 'https://api.figma.com/v1/me', method: 'GET', headers: { 'X-Figma-Token': 'figd_abc' } });
    expect(calls[1]).toMatchObject({ url: 'https://api.figma.com/v1/files/KEY/comments', method: 'POST', body: '{}' });
  });

  it('invalid token stops after /v1/me', async () => {
    const { fn, calls } = mockFetch({ [ME]: { status: 403, body: { status: 403, err: 'Invalid token' } } });
    const r = await testToken(fn, 'bad', 'KEY');
    expect(r).toMatchObject({ valid: false, comments: 'unknown' });
    expect(r.message).toMatch(/rejected this token/);
    expect(calls).toHaveLength(1);
  });

  it('a token without current_user:read still works; the name is just hidden', async () => {
    const { fn } = mockFetch({ [ME]: { status: 403, body: { err: 'Invalid scope(s): current_user:read' } }, [COMMENTS]: { status: 400 } });
    const r = await testToken(fn, 't', 'KEY');
    expect(r).toMatchObject({ valid: true, userHidden: true, comments: 'ok', user: undefined });
    expect(r.message).toMatch(/^Token works ✓/);
  });

  it('reports a missing comments scope', async () => {
    const { fn } = mockFetch({ [ME]: { status: 200, body: { handle: 'Sam' } }, [COMMENTS]: { status: 403, body: { err: 'Invalid scope(s): file_comments:write' } } });
    const r = await testToken(fn, 't', 'KEY');
    expect(r).toMatchObject({ valid: true, comments: 'missing-scope' });
    expect(r.message).toMatch(/Comments: write.*file_comments:write/);
  });

  it('reports no access to this file', async () => {
    for (const status of [403, 404]) {
      const { fn } = mockFetch({ [ME]: { status: 200, body: { handle: 'Sam' } }, [COMMENTS]: { status, body: { err: 'Not found' } } });
      expect((await testToken(fn, 't', 'KEY')).comments).toBe('no-access');
    }
  });

  it('without a file key only checks the token', async () => {
    const { fn, calls } = mockFetch({ [ME]: { status: 200, body: { handle: 'Sam' } } });
    const r = await testToken(fn, 't', undefined);
    expect(r).toMatchObject({ valid: true, comments: 'no-file-key' });
    expect(calls).toHaveLength(1);
  });

  it('explains network / CORS failures and empty input', async () => {
    const { fn } = mockFetch({ [ME]: networkError() });
    expect((await testToken(fn, 't', 'KEY')).message).toMatch(/Couldn’t reach api.figma.com.*CORS/);
    expect((await testToken(fn, '   ', 'KEY')).message).toBe('Paste a token first.');
  });

  it('is honest when the comment check is inconclusive', async () => {
    const { fn } = mockFetch({ [ME]: { status: 200, body: { handle: 'Sam' } }, [COMMENTS]: { status: 500 } });
    const r = await testToken(fn, 't', 'KEY');
    expect(r).toMatchObject({ valid: true, comments: 'unknown' });
    expect(r.message).toMatch(/Couldn’t confirm.*500.*try posting a snag/);
  });
});

describe('postComment', () => {
  const snag = makeSnag();

  it('sends the comment and returns its id', async () => {
    const { fn, calls } = mockFetch({ [COMMENTS]: { status: 200, body: { id: '987' } } });
    expect(await postComment(fn, 'KEY', ' figd_t ', snag)).toEqual({ ok: true, id: '987' });
    expect(calls[0].headers).toEqual({ 'X-Figma-Token': 'figd_t', 'Content-Type': 'application/json' });
    expect(JSON.parse(calls[0].body!)).toEqual({
      message: formatCommentMessage(snag),
      client_meta: { node_id: '1:2', node_offset: { x: 130, y: 411 } },
    });
    expect(JSON.parse(calls[0].body!).message).toMatch(/^Label is too light\n\n──────────\nOff-design · Android\n[\s\S]*\nSNAG-1$/);
  });

  it('accepts a 2xx without JSON', async () => {
    const { fn } = mockFetch({ [COMMENTS]: { status: 200, body: 'OK' } });
    expect(await postComment(fn, 'KEY', 't', snag)).toEqual({ ok: true });
  });

  it('gives a reason for each failure', async () => {
    const cases: [Reply, RegExp][] = [
      [{ status: 403, body: { err: 'Invalid token' } }, /rejected/],
      [{ status: 403, body: { err: 'Invalid scope(s)' } }, /Comments: write/],
      [{ status: 403, body: { err: 'Forbidden' } }, /No permission/],
      [{ status: 404 }, /doesn’t have access/],
      [{ status: 429 }, /rate-limiting/],
      [networkError(), /CORS/],
    ];
    for (const [reply, re] of cases) {
      const { fn } = mockFetch({ [COMMENTS]: reply });
      const r = await postComment(fn, 'KEY', 't', snag);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason).toMatch(re);
    }
    const { fn } = mockFetch({ [COMMENTS]: networkError() });
    expect(await postComment(fn, 'KEY', 't', snag)).toMatchObject({ ok: false, status: 0 });
  });
});
