import { TOKEN_SCOPE, USER_SCOPE } from '../shared/comment';
import type { TokenTest } from '../shared/figmaApi';
import { clear, h, toast } from './dom';
import { lastTest, removeToken, testAndSave, type SavedTest } from './comments';
import { call } from './rpc';
import { state } from './state';

const SETTINGS_URL = 'https://www.figma.com/settings';

function steps() {
  const link = h('a', {
    href: SETTINGS_URL, target: '_blank', rel: 'noreferrer',
    onclick: (e: Event) => {
      e.preventDefault();
      call('openExternal', SETTINGS_URL).catch(() => window.open(SETTINGS_URL, '_blank'));
    },
  }, 'Figma → Settings');
  return h('ol', { class: 'steps' },
    h('li', {}, 'Open ', link, ' (or your avatar menu → Settings).'),
    h('li', {}, 'Go to ', h('b', {}, 'Security'), ' → ', h('b', {}, 'Personal access tokens'), ' → ', h('b', {}, 'Generate new token'), '.'),
    h('li', {}, 'Name it “Figma Snag”. Under scopes set ', h('b', {}, 'Comments: write'), ` (${TOKEN_SCOPE}). Optional: Current user: read (${USER_SCOPE}) to show your name here.`),
    h('li', {}, 'Copy the token, paste it below and press ', h('b', {}, 'Test'), '.'));
}

const statusClass = (t: TokenTest) => (!t.valid ? 'err' : t.comments === 'ok' ? 'ok' : 'warn');

/**
 * Guided token setup, shared by Settings and the Add snag sheet. Manages its own
 * re-rendering so typing isn't interrupted by app re-renders.
 */
export function tokenCard(opts: { compact?: boolean; onConnected?: () => void } = {}): HTMLElement {
  const root = h('div', { class: opts.compact ? 'token-card compact' : 'token-card' });
  let draft = '';
  let busy = false;
  let result: TokenTest | SavedTest | undefined;
  let replacing = false;

  const input = h('input', {
    type: 'password', placeholder: 'figd_…', autocomplete: 'off', spellcheck: false, 'aria-label': 'Figma personal access token',
    oninput: () => { draft = input.value; },
    onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); runTest(); } },
  }) as HTMLInputElement;

  async function runTest() {
    const t = draft.trim();
    if (!t && !state.hasToken) {
      result = { valid: false, comments: 'unknown', message: 'Paste a token first.' };
      render();
      return;
    }
    busy = true;
    render();
    try {
      if (t) {
        result = await testAndSave(t);
        if (result.valid) {
          draft = '';
          input.value = '';
          replacing = false;
          toast(result.message);
          opts.onConnected?.();
        }
      } else {
        // Re-test the saved token without showing it.
        const saved = (await call('kvGet', 'token')) as string | undefined;
        result = await testAndSave(saved ?? '');
      }
    } catch (e) {
      result = { valid: false, comments: 'unknown', message: `Test failed: ${e instanceof Error ? e.message : e}` };
    } finally {
      busy = false;
      render();
    }
  }

  function render() {
    const connected = state.hasToken && !replacing;
    const status = result ? h('div', { class: `small ${statusClass(result)}`, role: 'status' }, result.message,
      result.valid && result.userHidden ? h('div', { class: 'muted' }, `Add the ${USER_SCOPE} scope to see your name here.`) : null) : null;
    if (connected) {
      clear(root,
        h('div', { class: 'row between' }, h('b', {}, 'Figma comments'), h('span', { class: 'badge ok' }, 'Token saved')),
        status ?? h('div', { class: 'small muted' }, 'Token saved on this computer. Test it to check this file.'),
        h('div', { class: 'row' },
          h('button', { disabled: busy, onclick: runTest }, busy ? 'Testing…' : 'Test again'),
          h('button', { class: 'ghost', onclick: () => { replacing = true; result = undefined; render(); setTimeout(() => input.focus(), 0); } }, 'Replace'),
          h('span', { class: 'grow' }),
          h('button', { class: 'ghost danger', onclick: async () => { await removeToken(); result = undefined; toast('Token removed'); render(); } }, 'Remove token')),
        opts.compact ? null : h('div', { class: 'small muted' }, 'Stored only in plugin storage on this computer — never in the file.'));
      return;
    }
    clear(root,
      h('div', { class: 'row between' }, h('b', {}, opts.compact ? 'Connect Figma to post comments' : 'Connect Figma comments'),
        replacing ? h('button', { class: 'ghost small', onclick: () => { replacing = false; result = undefined; render(); } }, 'Cancel') : null),
      steps(),
      h('div', { class: 'row nowrap' }, input,
        h('button', { class: 'primary', disabled: busy, onclick: runTest }, busy ? 'Testing…' : 'Test')),
      status,
      h('div', { class: 'small muted' }, 'The token is stored only in plugin storage on this computer, never in the file.'));
  }

  render();
  if (state.hasToken) {
    lastTest().then((t) => {
      if (t && !result) {
        result = t;
        render();
      }
    }).catch(() => undefined);
  }
  return root;
}
