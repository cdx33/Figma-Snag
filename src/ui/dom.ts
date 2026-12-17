type Child = Node | string | number | null | undefined | false;
type Props = Record<string, unknown> & { class?: string; style?: string };

/** Tiny element builder: h('button', { class: 'primary', onclick }, 'Save'). */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (k === 'style') el.setAttribute('style', String(v));
    else if (k in el && typeof v !== 'string') (el as unknown as Record<string, unknown>)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
  return el;
}

export function clear(el: Element, ...children: (Child | Child[])[]) {
  el.replaceChildren();
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
}

/** navigator.clipboard is blocked in plugin iframes; execCommand still works. */
export function copyText(text: string): boolean {
  const ta = h('textarea', { style: 'position:fixed;opacity:0;top:0;left:0' });
  ta.value = text;
  document.body.append(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;
export interface ToastOptions {
  error?: boolean;
  action?: { label: string; run: () => void };
}
/** One toast at a time, above the action bar. Errors stay longer and can carry an action (e.g. Retry). */
export function toast(message: string, opts: boolean | ToastOptions = false) {
  const o: ToastOptions = typeof opts === 'boolean' ? { error: opts } : opts;
  document.querySelector('.toast')?.remove();
  const t = h('div', { class: o.error ? 'toast err' : 'toast', role: o.error ? 'alert' : 'status' },
    h('span', { class: 'grow' }, message),
    o.action ? h('button', { class: 'toast-action', onclick: () => { t.remove(); o.action!.run(); } }, o.action.label) : null,
    h('button', { class: 'toast-x', 'aria-label': 'Dismiss', onclick: () => t.remove() }, '✕'));
  document.body.append(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), o.error || o.action ? 8000 : 2600);
}

export function copyButton(text: () => string, title = 'Copy'): HTMLButtonElement {
  return h('button', {
    class: 'ghost icon',
    title,
    'aria-label': title,
    onclick: (e: Event) => {
      e.stopPropagation();
      toast(copyText(text()) ? 'Copied' : 'Copy failed', false);
    },
  }, '⧉');
}

export interface SegOption<T extends string> {
  value: T;
  label: string | Node;
  title?: string;
  class?: string;
  /** Accessible name when the label is an icon. */
  ariaLabel?: string;
  disabled?: boolean;
}
export function segmented<T extends string>(options: SegOption<T>[], value: T, onChange: (v: T) => void, label?: string, groupClass = '') {
  return h('div', { class: `seg ${groupClass}`.trim(), role: 'group', 'aria-label': label }, options.map((o) =>
    h('button', {
      class: [o.class, o.value === value ? 'on' : ''].filter(Boolean).join(' '),
      title: o.title, 'aria-label': o.ariaLabel, 'aria-pressed': String(o.value === value), disabled: o.disabled,
      'data-value': o.value, onclick: () => onChange(o.value),
    }, o.label)));
}

/** On/off switch with a label; the whole row is clickable. */
export function toggle(label: string | Node, checked: boolean, onChange: (v: boolean) => void, title?: string) {
  return h('label', { class: 'switch-row', title },
    h('span', { class: 'grow' }, label),
    h('input', { type: 'checkbox', role: 'switch', class: 'switch', checked, onchange: (e: Event) => onChange((e.target as HTMLInputElement).checked) }));
}

const openDisclosures = new Set<string>();
/** Collapsible section whose open state survives re-renders (keyed by id). */
export function disclosure(id: string, summary: string | Node | (string | Node | null)[], ...content: (Child | Child[])[]) {
  const d = h('details', { class: 'disclosure', open: openDisclosures.has(id) },
    h('summary', {}, summary as Child | Child[]), h('div', { class: 'disclosure-body' }, ...content));
  d.addEventListener('toggle', () => {
    if (d.open) openDisclosures.add(id);
    else openDisclosures.delete(id);
  });
  return d;
}

/** Centered dialog. Returns a close function. */
export function modal(title: string, body: Node, onClose?: () => void): { close: () => void } {
  const box = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title });
  const wrap = h('div', { class: 'modal-wrap' }, box);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
  };
  const close = () => {
    wrap.remove();
    document.removeEventListener('keydown', onKey, true);
    onClose?.();
  };
  box.append(h('div', { class: 'row between' }, h('h3', {}, title), h('button', { class: 'ghost icon', title: 'Close (Esc)', 'aria-label': 'Close', onclick: close }, '✕')), body);
  wrap.addEventListener('mousedown', (e) => {
    if (e.target === wrap) close();
  });
  document.addEventListener('keydown', onKey, true);
  document.body.append(wrap);
  return { close };
}

export function isTyping(e: Event): boolean {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
}

/** Bottom sheet over the lower part of the window; the preview stays visible above it. */
export function openSheet(title: string | Node, body: Node, onClose?: () => void): { close: () => void; el: HTMLElement; sheet: HTMLElement } {
  const sheet = h('div', { class: 'sheet', role: 'dialog', 'aria-label': typeof title === 'string' ? title : 'Sheet' });
  const wrap = h('div', { class: 'sheet-wrap' }, sheet);
  const close = () => {
    wrap.remove();
    document.removeEventListener('keydown', onKey, true);
    onClose?.();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && wrap.style.display !== 'none' && !document.querySelector('.modal-wrap')) {
      e.stopPropagation();
      close();
    }
  };
  sheet.append(h('div', { class: 'row between sheet-head' }, h('h3', {}, title), h('button', { class: 'ghost icon', title: 'Close (Esc)', 'aria-label': 'Close', onclick: close }, '✕')), body);
  wrap.addEventListener('mousedown', (e) => {
    if (e.target === wrap) close();
  });
  document.addEventListener('keydown', onKey, true);
  document.body.append(wrap);
  return { close, el: wrap, sheet };
}

export function sheetOpen(): boolean {
  return !!document.querySelector('.sheet-wrap, .modal-wrap');
}

/** Replaces children only when they differ, so persistent nodes keep focus and scroll. */
export function ensureChildren(el: Element, nodes: Node[]) {
  const cur = [...el.childNodes];
  if (cur.length === nodes.length && cur.every((n, i) => n === nodes[i])) return;
  el.replaceChildren(...nodes);
}

export const MOD = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl+';
