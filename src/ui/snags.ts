import { measuredText } from '../shared/comment';
import { estimateExportBytes } from '../shared/export';
import { bytesLabel } from '../shared/format';
import { PLATFORM_LABEL, type Snag } from '../shared/types';
import { clear, h, toast } from './dom';
import { exportForClaude } from './exportZip';
import { call } from './rpc';
import { changed, state, type SnagFilters } from './state';
import { openSnagForm } from './snagForm';

export async function reloadSnags() {
  try {
    state.snags = await call('listSnags');
  } catch (e) {
    toast(`Couldn’t load snags: ${e instanceof Error ? e.message : e}`, true);
  }
  changed();
}

export function filterSnags(list: Snag[], f: SnagFilters): Snag[] {
  return list.filter((s) =>
    (f.status === 'all' || s.status === f.status)
    && (f.platform === 'all' || s.platform === f.platform || s.platform === 'both')
    && (f.severity === 'all' || s.severity === f.severity)
    && (f.screen === 'all' || s.screen.nodeId === f.screen));
}

function select<T extends string>(label: string, value: T, options: [T, string][], onChange: (v: T) => void) {
  return h('select', {
    'aria-label': label,
    title: label,
    onchange: (e: Event) => onChange((e.target as HTMLSelectElement).value as T),
  }, options.map(([v, l]) => h('option', { value: v, selected: v === value }, l)));
}

const root = h('div', { class: 'panel' });
let confirmDelete = '';
let exporting = '';

function snagRow(s: Snag) {
  const row = h('div', {
    class: s.status === 'resolved' ? 'snag resolved' : 'snag',
    title: 'Click to select the element in Figma',
    onclick: async () => {
      try {
        await call('selectNode', s.element.nodeId);
      } catch (e) {
        toast(e instanceof Error ? e.message : String(e), true);
      }
    },
  },
  h('div', { class: 'row' },
    h('b', {}, s.id), h('span', { class: `sev ${s.severity}` }, s.severity),
    h('span', { class: 'muted' }, PLATFORM_LABEL[s.platform]),
    s.commentId ? h('span', { class: 'muted', title: 'Posted as a Figma comment' }, '💬') : null,
    h('span', { class: 'grow' }),
    h('span', { class: 'muted small' }, s.screen.name)),
  h('div', {}, s.text),
  h('div', { class: 'muted small path', style: 'font-weight:400' }, s.element.path),
  s.expected ? h('div', { class: 'small' }, h('span', { class: 'muted' }, 'Expected '), s.expected) : null,
  s.measured ? h('div', { class: 'small' }, h('span', { class: 'muted' }, 'Measured '), measuredText(s.measured)) : null,
  h('div', { class: 'actions', onclick: (e: Event) => e.stopPropagation() },
    confirmDelete === s.id
      ? [h('span', { class: 'err' }, `Delete ${s.id}?`),
        h('button', { class: 'danger', onclick: async () => { confirmDelete = ''; await call('deleteSnag', s.id); toast(`${s.id} deleted`); reloadSnags(); } }, 'Delete'),
        h('button', { onclick: () => { confirmDelete = ''; changed(); } }, 'Keep')]
      : [h('button', { class: 'ghost', onclick: () => openSnagForm({ kind: 'edit', snag: s }, reloadSnags) }, 'Edit'),
        h('button', {
          class: 'ghost',
          onclick: async () => {
            await call('updateSnag', s.id, { status: s.status === 'open' ? 'resolved' : 'open' });
            toast(s.status === 'open' ? `${s.id} resolved` : `${s.id} reopened`);
            reloadSnags();
          },
        }, s.status === 'open' ? 'Resolve' : 'Reopen'),
        h('button', { class: 'ghost danger', onclick: () => { confirmDelete = s.id; changed(); } }, 'Delete')]));
  return row;
}

export function renderSnags(): HTMLElement {
  const f = state.filters;
  const all = state.snags;
  if (!all.length) {
    clear(root, h('div', { class: 'empty' },
      h('b', {}, 'No snags yet'),
      h('div', {}, 'Select an element in Figma, compare it with the build in Compare, then press “Add snag”.'),
      h('button', { onclick: () => { state.tab = 'compare'; changed(); } }, 'Go to Compare')));
    return root;
  }
  const screens = [...new Map(all.map((s) => [s.screen.nodeId, s.screen.name])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const list = filterSnags(all, f);
  const set = (patch: Partial<SnagFilters>) => { Object.assign(state.filters, patch); changed(); };
  const images = state.includeImages ? list.length : 0;
  clear(root,
    h('div', { class: 'filters' },
      select('Status', f.status, [['open', 'Open'], ['resolved', 'Resolved'], ['all', 'Open + resolved']], (v) => set({ status: v })),
      select('Platform', f.platform, [['all', 'All platforms'], ['ios', 'iOS'], ['android', 'Android']], (v) => set({ platform: v })),
      select('Severity', f.severity, [['all', 'All severities'], ['P1', 'P1'], ['P2', 'P2'], ['P3', 'P3']], (v) => set({ severity: v })),
      select('Screen', f.screen, [['all', 'All screens'], ...screens] as [string, string][], (v) => set({ screen: v }))),
    list.length ? list.map(snagRow) : h('div', { class: 'empty' }, h('b', {}, 'No snags match these filters'),
      h('button', { onclick: () => set({ status: 'all', platform: 'all', severity: 'all', screen: 'all' }) }, 'Show all')),
    h('div', { class: 'card' },
      h('div', { class: 'row between' },
        h('b', {}, 'Export for Claude'),
        h('span', { class: 'muted' }, `${list.length} snag${list.length === 1 ? '' : 's'} · ~${bytesLabel(estimateExportBytes(list, images))}`)),
      h('div', { class: 'muted small' }, 'ZIP with README.md, snags.md and data.json for the snags shown above.'),
      h('label', { title: 'Adds images/SNAG-n.png: design crop beside the build crop' },
        h('input', { type: 'checkbox', checked: state.includeImages, onchange: (e: Event) => { state.includeImages = (e.target as HTMLInputElement).checked; changed(); } }),
        'Include images'),
      h('div', { class: 'row' },
        exporting ? h('span', { class: 'muted grow' }, exporting) : h('span', { class: 'grow' }),
        h('button', {
          class: 'primary',
          disabled: !list.length || !!exporting,
          onclick: async () => {
            try {
              const name = await exportForClaude(list, state.includeImages, (m) => { exporting = m; changed(); });
              toast(`Exported ${name}`);
            } catch (e) {
              toast(`Export failed: ${e instanceof Error ? e.message : e}`, true);
            } finally {
              exporting = '';
              changed();
            }
          },
        }, 'Export for Claude'))),
  );
  return root;
}
