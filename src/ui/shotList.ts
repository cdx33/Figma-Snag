import { bytesLabel } from '../shared/format';
import { PLATFORM_LABEL } from '../shared/types';
import { clear, h } from './dom';
import { NEARLY_FULL, readIndex, removeShot, STORAGE_LIMIT } from './screenshots';

export function meter(used: number): HTMLElement {
  const ratio = Math.min(1, used / STORAGE_LIMIT);
  return h('div', { class: ratio >= NEARLY_FULL ? 'meter full' : 'meter', title: `${bytesLabel(used)} of ${bytesLabel(STORAGE_LIMIT)}` },
    h('div', { style: `width:${(ratio * 100).toFixed(1)}%` }));
}

/** All stored screenshots, oldest first, each removable. */
export function shotListView(onChange: () => void): HTMLElement {
  const root = h('div', { class: 'field' });
  const render = async () => {
    const list = (await readIndex()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const used = list.reduce((a, e) => a + e.bytes, 0);
    clear(root,
      h('div', { class: 'row between' }, h('span', { class: 'muted' }, `${list.length} screenshot${list.length === 1 ? '' : 's'} · ${bytesLabel(used)} of ${bytesLabel(STORAGE_LIMIT)}`)),
      meter(used),
      list.length === 0 ? h('div', { class: 'muted small' }, 'No screenshots stored yet.') : null,
      list.map((e) => h('div', { class: 'row' },
        h('div', { class: 'grow' },
          h('div', {}, `${e.frameName} · ${PLATFORM_LABEL[e.platform]}`),
          h('div', { class: 'muted small' }, `${e.fileName} · ${new Date(e.createdAt).toLocaleDateString()} · ${bytesLabel(e.bytes)}`)),
        h('button', {
          class: 'danger',
          onclick: async () => {
            await removeShot(e.key);
            await render();
            onChange();
          },
        }, 'Remove'))),
    );
  };
  render();
  return root;
}
