import { measuredText } from '../shared/comment';
import { estimateExportBytes, figmaNodeLink } from '../shared/export';
import { bytesLabel } from '../shared/format';
import { elementName } from '../shared/layout';
import { SEVERITY, SEVERITIES } from '../shared/severity';
import { PLATFORM_LABEL, type Snag } from '../shared/types';
import { postWithToasts } from './comments';
import { clear, copyText, h, modal, toast, toggle } from './dom';
import { exportForClaude } from './exportZip';
import { closePopover, openPopover } from './layer';
import { call } from './rpc';
import { openSnagForm } from './snagForm';
import { changed, DEFAULT_FILTERS, state, type SnagFilters } from './state';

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

const SEV_RANK = { P1: 0, P2: 1, P3: 2 } as const;

export function groupByScreen(list: Snag[]): { name: string; nodeId: string; snags: Snag[] }[] {
  const m = new Map<string, { name: string; nodeId: string; snags: Snag[] }>();
  for (const s of list) {
    const g = m.get(s.screen.nodeId) ?? { name: s.screen.name, nodeId: s.screen.nodeId, snags: [] };
    g.snags.push(s);
    m.set(s.screen.nodeId, g);
  }
  const groups = [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  for (const g of groups) g.snags.sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity] || a.id.localeCompare(b.id, 'en', { numeric: true }));
  return groups;
}

export function sevPill(s: Snag['severity']) {
  const m = SEVERITY[s];
  return h('span', { class: `sev sev-${m.tone}`, title: `${m.hint} (${s})` }, h('span', { class: 'sev-dot' }), m.word);
}

// ---------- ⋯ menu (in the popover layer, so a scrolling list can't clip it) ----------

let menuFor = '';

function openMenu(s: Snag, btn: HTMLElement) {
  if (menuFor === s.id) {
    closePopover();
    return;
  }
  const anchor = () => (btn.isConnected ? btn : document.querySelector<HTMLElement>(`.more-btn[data-snag="${s.id}"]`));
  menuFor = s.id;
  const pop = openPopover({
    anchor, label: `Actions for ${s.id}`, role: 'menu', className: 'menu', focusFirst: true, content: [],
    onClose: () => { menuFor = ''; changed(); },
  });
  const close = () => pop.close();
  const showMenu = () => pop.setContent(menuItems(s, close, showConfirm));
  const showConfirm = () => pop.setContent(confirmItems(s, close, showMenu));
  showMenu();
  changed();
}

async function selectInFigma(s: Snag) {
  try {
    await call('selectNode', s.element.nodeId);
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e), true);
  }
}

function confirmItems(s: Snag, close: () => void, back: () => void): Node[] {
  return [
    h('div', { class: 'menu-note' }, `Delete ${s.id}? This can’t be undone.`),
    h('div', { class: 'row', style: 'padding:4px 6px' },
      h('button', { class: 'danger', onclick: async () => { close(); await call('deleteSnag', s.id); toast(`${s.id} deleted`); reloadSnags(); } }, 'Delete'),
      h('button', { class: 'ghost', onclick: back }, 'Keep')),
  ];
}

function menuItems(s: Snag, close: () => void, askDelete: () => void): Node[] {
  const item = (label: string, run: () => void, cls = '') => h('button', { class: `menu-item ${cls}`, role: 'menuitem', onclick: () => { close(); run(); } }, label);
  const link = figmaNodeLink(state.init?.fileKey, s.element.nodeId);
  return [
    item('Edit', () => openSnagForm({ kind: 'edit', snag: s }, reloadSnags)),
    item(s.status === 'open' ? 'Resolve' : 'Reopen', async () => {
      await call('updateSnag', s.id, { status: s.status === 'open' ? 'resolved' : 'open' });
      toast(s.status === 'open' ? `${s.id} resolved` : `${s.id} reopened`);
      reloadSnags();
    }),
    item('Open in Figma', () => selectInFigma(s)),
    link ? item('Copy link', () => toast(copyText(link) ? 'Link copied' : 'Copy failed')) : null,
    !s.commentId && state.init?.fileKey ? item('Post as Figma comment', () => {
      if (!state.hasToken) {
        toast('Connect Figma first (Settings → Figma comments).', { error: true, action: { label: 'Open Settings', run: () => { state.view = 'settings'; changed(); } } });
        return;
      }
      postWithToasts(s, `${s.id} · `, reloadSnags);
    }) : null,
    h('div', { class: 'menu-sep' }),
    h('button', { class: 'menu-item danger', role: 'menuitem', onclick: askDelete }, 'Delete…'),
  ].filter((n) => n !== null) as Node[];
}

export function snagCard(s: Snag): HTMLElement {
  return h('div', {
    class: s.status === 'resolved' ? 'snag resolved' : 'snag',
    title: `${s.id} · ${s.element.path}\nClick to select it in Figma`,
    tabindex: '0',
    onclick: () => selectInFigma(s),
    onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' && e.target === e.currentTarget) selectInFigma(s); },
  },
  h('div', { class: 'row nowrap' },
    sevPill(s.severity),
    h('span', { class: 'muted nowrap' }, PLATFORM_LABEL[s.platform]),
    h('span', { class: 'snag-el ellipsis' }, elementName(s.element.path)),
    h('span', { class: 'grow' }),
    s.status === 'resolved' ? h('span', { class: 'badge' }, 'Resolved') : null,
    s.commentId ? h('span', { class: 'muted', title: 'Posted as a Figma comment', 'aria-label': 'Posted as a Figma comment' }, '💬') : null,
    h('button', {
      class: 'ghost icon more-btn', 'data-snag': s.id, 'aria-label': `Actions for ${s.id}`, 'aria-haspopup': 'menu', 'aria-expanded': String(menuFor === s.id),
      onclick: (e: Event) => { e.stopPropagation(); openMenu(s, e.currentTarget as HTMLElement); },
      onkeydown: (e: KeyboardEvent) => e.stopPropagation(),
    }, '⋯')),
  h('div', { class: 'snag-text' }, s.text),
  s.expected || s.measured ? h('div', { class: 'small muted ellipsis' },
    s.expected ? `Expected ${s.expected}` : '', s.expected && s.measured ? ' · ' : '', s.measured ? `Measured ${measuredText(s.measured)}` : '') : null);
}

// ---------- export dialog ----------

function openExportDialog(list: Snag[]) {
  let busy = '';
  const body = h('div', { class: 'field' });
  const render = () => {
    const est = (img: boolean) => bytesLabel(estimateExportBytes(list, img ? list.length : 0));
    clear(body,
      h('div', { class: 'muted' }, `A ZIP with README.md, snags.md and data.json for the ${list.length} snag${list.length === 1 ? '' : 's'} shown.`),
      toggle(h('span', {}, 'Include images', h('div', { class: 'muted small' }, 'Design crop beside the build crop, per snag')), state.includeImages,
        (on) => { state.includeImages = on; render(); }),
      h('div', { class: 'muted' }, `${list.length} snag${list.length === 1 ? '' : 's'} · about ${est(state.includeImages)}`),
      h('div', { class: 'row' },
        busy ? h('span', { class: 'muted grow' }, busy) : h('span', { class: 'grow' }),
        h('button', { class: 'ghost', onclick: () => dlg.close() }, 'Cancel'),
        h('button', {
          class: 'primary', disabled: !!busy,
          onclick: async () => {
            try {
              const name = await exportForClaude(list, state.includeImages, (m) => { busy = m; render(); });
              dlg.close();
              toast(`Exported ${name}`);
            } catch (e) {
              busy = '';
              render();
              toast(`Export failed: ${e instanceof Error ? e.message : e}`, true);
            }
          },
        }, 'Export ZIP')));
  };
  render();
  const dlg = modal('Export for Claude', body);
}

// ---------- panel ----------

function chipSelect<T extends string>(label: string, value: T, def: T, options: [T, string][], onChange: (v: T) => void) {
  return h('select', {
    class: value === def ? 'chip' : 'chip on', 'aria-label': label, title: label,
    onchange: (e: Event) => onChange((e.target as HTMLSelectElement).value as T),
  }, options.map(([v, l]) => h('option', { value: v, selected: v === value }, l)));
}

const root = h('div', { class: 'panel snags-panel' });

export function renderSnags(): HTMLElement {
  const f = state.filters;
  const all = state.snags;
  if (!all.length) {
    clear(root, h('div', { class: 'empty' },
      h('b', {}, 'No snags yet'),
      h('div', {}, 'Select a layer in Figma, compare it with the build, then press “Add snag”.')));
    return root;
  }
  const screens = [...new Map(all.map((s) => [s.screen.nodeId, s.screen.name])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const list = filterSnags(all, f);
  const set = (patch: Partial<SnagFilters>) => { Object.assign(state.filters, patch); changed(); };
  const open = all.filter((s) => s.status === 'open').length;
  const filtered = JSON.stringify(f) !== JSON.stringify(DEFAULT_FILTERS);
  clear(root,
    h('div', { class: 'list-head' },
      h('div', { class: 'row between nowrap' },
        h('b', {}, `${open} open`, h('span', { class: 'muted', style: 'font-weight:400' }, ` · ${all.length} total`)),
        h('button', { disabled: !list.length, onclick: () => openExportDialog(list), title: 'Export the snags shown as a ZIP' }, 'Export for Claude')),
      h('div', { class: 'row chips' },
        chipSelect('Status', f.status, 'open', [['open', 'Open'], ['resolved', 'Resolved'], ['all', 'Any status']], (v) => set({ status: v })),
        chipSelect('Platform', f.platform, 'all', [['all', 'Any platform'], ['ios', 'iOS'], ['android', 'Android']], (v) => set({ platform: v })),
        chipSelect('Severity', f.severity, 'all', [['all', 'Any severity'], ...SEVERITIES.map((s) => [s, SEVERITY[s].word] as [typeof s, string])], (v) => set({ severity: v })),
        chipSelect('Screen', f.screen, 'all', [['all', 'All screens'], ...screens] as [string, string][], (v) => set({ screen: v })),
        filtered ? h('button', { class: 'ghost small', onclick: () => set({ ...DEFAULT_FILTERS }) }, 'Reset') : null)),
    list.length
      ? groupByScreen(list).map((g) => h('section', { class: 'group' },
        h('div', { class: 'group-head' }, h('span', {}, g.name), h('span', { class: 'muted' }, String(g.snags.length))),
        g.snags.map(snagCard)))
      : h('div', { class: 'empty' }, h('b', {}, 'No snags match these filters'),
        h('button', { onclick: () => set({ ...DEFAULT_FILTERS, status: 'all' }) }, 'Show all')),
  );
  return root;
}
