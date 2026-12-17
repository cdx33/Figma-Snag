import { describe, expect, it } from 'vitest';
import { buildCommentRequest, commentErrorMessage, commentPrecheck, formatCommentMessage } from '../src/shared/comment';
import { makeSnag } from './helpers';

describe('comment message', () => {
  it('has the header and element line', () => {
    expect(formatCommentMessage(makeSnag())).toBe(
      '[SNAG-1 · Off-design (P2) · Android] Label is too light\nElement: Login › Form › Sign in › Label (TEXT)',
    );
  });

  it('adds Expected and Measured only when present', () => {
    const msg = formatCommentMessage(makeSnag({
      id: 'SNAG-7', severity: 'P1', platform: 'both',
      expected: 'Inter Semi Bold 17/22, #1C1C1E',
      measured: { hex: '#55555A', deltaE: 18.4, against: '#1C1C1E' },
    }));
    expect(msg).toBe([
      '[SNAG-7 · Broken (P1) · iOS + Android] Label is too light',
      'Element: Login › Form › Sign in › Label (TEXT)',
      'Expected: Inter Semi Bold 17/22, #1C1C1E',
      'Measured: #55555A (ΔE 18.4)',
    ].join('\n'));
    expect(formatCommentMessage(makeSnag({ platform: 'ios', measured: { hex: '#000000', deltaE: 1.2, approx: true } })))
      .toContain('Measured: #000000 (ΔE 1.2, approx.)');
    expect(formatCommentMessage(makeSnag({ measured: { hex: '#ABCDEF' } }))).toMatch(/Measured: #ABCDEF$/);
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
