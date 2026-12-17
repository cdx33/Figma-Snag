import type { CommentDetail } from '../shared/comment';
import type { PlacementOnOpen } from '../shared/placement';
import type { AfterSave, DefaultPlatform } from '../shared/settings';
import type { Severity, StorageMode } from '../shared/types';
import { syncCompareData } from './compare';
import { clear, h, segmented, toast, toggle } from './dom';
import { saveDefaults } from './prefs';
import { call } from './rpc';
import { shotListView } from './shotList';
import { severityOptions } from './snagForm';
import { reloadSnags } from './snags';
import { changed, state } from './state';
import { tokenCard } from './tokenCard';

const MODE_LABEL: Record<StorageMode, string> = { local: 'This computer', file: 'Hidden in the Figma file' };

let pendingMode: { mode: StorageMode; count: number } | null = null;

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

// Persistent sections: only their contents are rebuilt, so the token field keeps focus.
const root = h('div', { class: 'panel settings' });
const defaultsSec = h('section', { class: 'section' });
const commentsSec = h('section', { class: 'section' });
const storageSec = h('section', { class: 'section' });
const footer = h('div', { class: 'muted small' });
root.append(defaultsSec, commentsSec, storageSec, footer);

let card: HTMLElement | null = null;
let cardHasToken: boolean | null = null;
let shots: HTMLElement | null = null;

function formRow(label: string, control: Node, hint?: string) {
  return h('div', { class: 'form-row' }, h('span', { class: 'muted', title: hint }, label), control);
}

function renderDefaults() {
  const d = state.defaults;
  const noKey = !state.init?.fileKey;
  clear(defaultsSec,
    h('h4', {}, 'Defaults'),
    h('div', { class: 'muted small' }, 'Used for every new snag, so you don’t pick them each time.'),
    toggle(h('span', {}, 'Post every snag as a Figma comment',
      d.postComments && !state.hasToken && !noKey ? h('div', { class: 'small warn' }, 'Connect Figma below to post comments.') : null,
      noKey ? h('div', { class: 'small muted' }, 'Not available in this file (no file key).') : null),
    d.postComments, (on) => saveDefaults({ postComments: on })),
    formRow('Details in comments', segmented<CommentDetail>([
      { value: 'full', label: 'Full', title: 'Severity, element, path and the spec lines for its type' },
      { value: 'short', label: 'Short', title: 'Severity, element and colour only' },
      { value: 'none', label: 'None', title: 'Just your text and the SNAG id' },
    ], d.commentDetail, (c) => saveDefaults({ commentDetail: c }), 'Details in comments'), 'What follows your text in Figma comments'),
    formRow('Platform', segmented<DefaultPlatform>([
      { value: 'ios', label: 'iOS' },
      { value: 'android', label: 'Android' },
      { value: 'both', label: 'Both' },
      { value: 'last', label: 'Last used', title: 'The platform you picked last time' },
    ], d.platform, (p) => saveDefaults({ platform: p }), 'Default platform')),
    formRow('Severity', segmented<Severity>(severityOptions(), d.severity, (s) => saveDefaults({ severity: s }), 'Default severity')),
    toggle(h('span', {}, 'Attach expected spec automatically', h('div', { class: 'small muted' }, 'Adds the design values as “Expected”.')),
      d.attachExpected, (on) => saveDefaults({ attachExpected: on })),
    formRow('After saving', segmented<AfterSave>([
      { value: 'stay', label: 'Stay on element', title: 'Keep the form open for another snag on the same element' },
      { value: 'close', label: 'Close form' },
    ], d.afterSave, (a) => saveDefaults({ afterSave: a }), 'After saving')),
    formRow('Window placement on open', segmented<PlacementOnOpen>([
      { value: 'float', label: 'Float' },
      { value: 'dock', label: 'Dock right' },
      { value: 'snap', label: 'Snap', title: 'Snap to screen (needs a selected screen; otherwise opens floating)' },
      { value: 'last', label: 'Remember last' },
    ], d.placementOnOpen, (p) => saveDefaults({ placementOnOpen: p }), 'Window placement on open')),
    d.snapOffset.dx || d.snapOffset.dy ? h('div', { class: 'row small muted' },
      `Snap fine-tune: x ${d.snapOffset.dx} · y ${d.snapOffset.dy} px`,
      h('button', { class: 'ghost small', onclick: async () => { await saveDefaults({ snapOffset: { dx: 0, dy: 0 } }); await call('setSnapOffset', { dx: 0, dy: 0 }); toast('Snap fine-tune reset'); } }, 'Reset')) : null);
}

function renderComments() {
  if (!card || cardHasToken !== state.hasToken) {
    card = tokenCard();
    cardHasToken = state.hasToken;
    clear(commentsSec, h('h4', {}, 'Figma comments'), card);
  }
}

function renderStorage() {
  const mode = state.init!.storageMode;
  const radio = (m: StorageMode, desc: string) => h('label', { class: 'radio' },
    h('input', { type: 'radio', name: 'storage', checked: mode === m, onchange: () => chooseMode(m) }),
    h('div', {}, h('div', {}, MODE_LABEL[m]), h('div', { class: 'muted small' }, desc)));
  if (!shots) shots = shotListView(() => syncCompareData(true), { compact: true });
  clear(storageSec,
    h('h4', {}, 'Storage'),
    radio('local', 'Plugin storage on this computer, per file. Only you see them.'),
    radio('file', 'Invisible plugin data in this file. Anyone who opens it with Figma Snag sees them.'),
    pendingMode ? h('div', { class: 'banner' }, h('div', { class: 'field grow' },
      h('div', {}, `Move ${pendingMode.count} existing snag${pendingMode.count === 1 ? '' : 's'} to ${MODE_LABEL[pendingMode.mode].toLowerCase()}?`),
      h('div', { class: 'row' },
        h('button', { class: 'primary', onclick: () => switchMode(pendingMode!.mode, true) }, 'Move snags'),
        h('button', { onclick: () => switchMode(pendingMode!.mode, false), title: 'Existing snags stay where they are and reappear if you switch back' }, 'Switch without moving'),
        h('button', { class: 'ghost', onclick: () => { pendingMode = null; changed(); } }, 'Cancel')))) : null,
    h('div', { class: 'field' }, h('span', {}, 'Build screenshots (always on this computer)'), shots));
}

export function renderSettings(): HTMLElement {
  if (!state.init) return root;
  renderDefaults();
  renderComments();
  renderStorage();
  footer.textContent = `Figma Snag · ${state.init.fileName}`;
  return root;
}

/** Called when Settings opens, so the screenshot list is fresh. */
export function refreshSettings() {
  shots = null;
}
