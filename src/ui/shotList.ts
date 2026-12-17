import { bytesLabel } from '../shared/format';
import { PLATFORM_LABEL } from '../shared/types';
import { clear, disclosure, h, toast } from './dom';
import { NEARLY_FULL, readIndex, removeShot, STORAGE_LIMIT } from './screenshots';

export function meter(used: number): HTMLElement {
  const ratio = Math.min(1, used / STORAGE_LIMIT);
  return h('div', { class: ratio >= NEARLY_FULL ? 'meter full' : 'meter', title: `${bytesLabel(used)} of ${bytesLabel(STORAGE_LIMIT)}`, role: 'meter', 'aria-valuenow': String(Math.round(ratio * 100)), 'aria-valuemin': '0', 'aria-valuemax': '100' },
    h('div', { style: `width:${(ratio * 100).toFixed(1)}%` }));
}

/**
 * Stored screenshots: a meter, "Remove oldest", and (compact) a collapsible list,
 * oldest first, each removable.
 */
export function shotListView(onChange: () => void, opts: { compact?: boolean } = {}): HTMLElement {
  const root = h('div', { class: 'field' });
  const render = async () => {
    const list = (await readIndex()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const used = list.reduce((a, e) => a + e.bytes, 0);
    const remove = async (key: string) => {
      await removeShot(key);
      await render();
      onChange();
    };
    const rows = list.map((e) => h('div', { class: 'row nowrap' },
      h('div', { class: 'grow' },
        h('div', {}, `${e.frameName} · ${PLATFORM_LABEL[e.platform]}`),
        h('div', { class: 'muted small' }, `${e.fileName} · ${new Date(e.createdAt).toLocaleDateString()} · ${bytesLabel(e.bytes)}`)),
      h('button', { class: 'ghost danger', onclick: () => remove(e.key) }, 'Remove')));
    clear(root,
      h('div', { class: 'row nowrap' },
        h('span', { class: 'muted nowrap' }, `${bytesLabel(used)} of ${bytesLabel(STORAGE_LIMIT)}`),
        h('span', { class: 'grow' }, meter(used)),
        list.length ? h('button', {
          title: `Remove the oldest screenshot (${list[0].frameName})`,
          onclick: async () => { const first = list[0]; await remove(first.key); toast(`Removed ${first.frameName} · ${PLATFORM_LABEL[first.platform]}`); },
        }, 'Remove oldest') : null),
      list.length === 0 ? h('div', { class: 'muted small' }, 'No screenshots stored yet.') : null,
      list.length && opts.compact ? disclosure('shot-list', `${list.length} screenshot${list.length === 1 ? '' : 's'}, oldest first`, rows) : rows);
  };
  render();
  return root;
}
