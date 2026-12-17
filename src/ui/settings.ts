import { TOKEN_SCOPE } from '../shared/comment';
import type { StorageMode } from '../shared/types';
import { syncCompareData } from './compare';
import { clear, h, toast } from './dom';
import { call } from './rpc';
import { shotListView } from './shotList';
import { reloadSnags } from './snags';
import { changed, state } from './state';

const MODE_LABEL: Record<StorageMode, string> = { local: 'This computer', file: 'Hidden in the Figma file' };

const root = h('div', { class: 'panel' });
let pendingMode: { mode: StorageMode; count: number } | null = null;
let tokenDraft = '';

async function switchMode(mode: StorageMode, move: boolean) {
  try {
    const { moved } = await call('setStorageMode', mode, move);
    state.init!.storageMode = mode;
    pendingMode = null;
    toast(move ? `Moved ${moved} snag${moved === 1 ? '' : 's'} to ${MODE_LABEL[mode].toLowerCase()}` : `Snags now stored: ${MODE_LABEL[mode]}`);
    await reloadSnags();
  } catch (e) {
    toast(`Couldn’t switch storage: ${e instanceof Error ? e.message : e}`, true);
  }
}

async function chooseMode(mode: StorageMode) {
  const cur = state.init!.storageMode;
  if (mode === cur) return;
  const count = await call('countSnags', cur);
  if (count === 0) await switchMode(mode, false);
  else {
    pendingMode = { mode, count };
    changed();
  }
}

export function renderSettings(): HTMLElement {
  const init = state.init;
  if (!init) return root;
  const mode = init.storageMode;
  const radio = (m: StorageMode, desc: string) => h('label', { style: 'align-items:flex-start' },
    h('input', { type: 'radio', name: 'storage', checked: mode === m, onchange: () => chooseMode(m) }),
    h('div', {}, h('div', {}, MODE_LABEL[m]), h('div', { class: 'muted small' }, desc)));

  clear(root,
    h('div', { class: 'card' },
      h('b', {}, 'Where snags are stored'),
      radio('local', 'Plugin storage on this computer, per Figma file. Only you see them.'),
      radio('file', 'Saved invisibly in this Figma file (plugin data). Anyone who opens the file with Figma Snag sees them.'),
      pendingMode ? h('div', { class: 'field' },
        h('div', {}, `Move ${pendingMode.count} existing snag${pendingMode.count === 1 ? '' : 's'} from ${MODE_LABEL[mode].toLowerCase()} to ${MODE_LABEL[pendingMode.mode].toLowerCase()}?`),
        h('div', { class: 'row' },
          h('button', { class: 'primary', onclick: () => switchMode(pendingMode!.mode, true) }, 'Move snags'),
          h('button', { onclick: () => switchMode(pendingMode!.mode, false), title: 'Existing snags stay where they are and reappear if you switch back' }, 'Switch without moving'),
          h('button', { class: 'ghost', onclick: () => { pendingMode = null; changed(); } }, 'Cancel'))) : null,
      h('div', { class: 'muted small' }, 'Build screenshots always stay on this computer.')),

    h('div', { class: 'card' },
      h('b', {}, 'Figma comments (optional)'),
      init.fileKey ? null : h('div', { class: 'warn small' }, 'This file has no file key (unsaved or a local draft), so comments and node links are unavailable.'),
      h('div', { class: 'muted small' }, `To post snags as comments, create a personal access token in Figma → Settings → Security → Personal access tokens with the scope ${TOKEN_SCOPE}. It is stored only in plugin storage on this computer, never in the file.`),
      h('div', { class: 'row' },
        h('input', {
          type: 'password', class: 'grow', style: 'width:auto', placeholder: state.hasToken ? 'Token saved — paste to replace' : 'figd_…',
          autocomplete: 'off', value: tokenDraft,
          oninput: (e: Event) => { tokenDraft = (e.target as HTMLInputElement).value; },
        }),
        h('button', {
          onclick: async () => {
            const t = tokenDraft.trim();
            if (!t) return toast('Paste a token first.', true);
            await call('kvSet', 'token', t);
            tokenDraft = '';
            state.hasToken = true;
            toast('Token saved');
            changed();
          },
        }, 'Save'),
        state.hasToken ? h('button', {
          class: 'danger',
          onclick: async () => {
            await call('kvDelete', 'token');
            state.hasToken = false;
            toast('Token removed');
            changed();
          },
        }, 'Remove') : null),
      h('div', { class: 'small ' + (state.hasToken ? 'ok' : 'muted') }, state.hasToken ? 'Token saved on this computer.' : 'No token saved.')),

    h('div', { class: 'card' },
      h('b', {}, 'Build screenshots on this computer'),
      shotListView(() => syncCompareData(true))),

    h('div', { class: 'card' },
      h('b', {}, 'Shortcuts (Compare)'),
      h('div', { class: 'kv', style: 'grid-template-columns:auto 1fr' },
        [['← ↑ → ↓', 'Move screenshot 1 px (Shift: 10 px)'], ['+ / −', 'Scale screenshot'], ['F', 'Fit width'], ['S', 'Skip status bar'],
          ['1 / 2 / 3', 'Side by side / Overlay / Difference'], ['N', 'Add snag'], ['Esc', 'Cancel colour pick / close']]
          .flatMap(([k, v]) => [h('div', {}, h('kbd', {}, k)), h('div', { class: 'muted' }, v)]))),
    h('div', { class: 'muted small' }, `Figma Snag · file: ${init.fileName}`),
  );
  return root;
}
