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
export function toast(message: string, error = false) {
  document.querySelector('.toast')?.remove();
  const t = h('div', { class: error ? 'toast err' : 'toast', role: 'status' }, message);
  document.body.append(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), error ? 6000 : 2200);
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

export function segmented<T extends string>(options: { value: T; label: string; title?: string }[], value: T, onChange: (v: T) => void) {
  return h('div', { class: 'seg', role: 'group' }, options.map((o) =>
    h('button', { class: o.value === value ? 'on' : '', title: o.title, 'aria-pressed': String(o.value === value), onclick: () => onChange(o.value) }, o.label)));
}

export function isTyping(e: Event): boolean {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
}

/** Bottom sheet over the panel. Returns a close function. */
export function openSheet(title: string, body: Node, onClose?: () => void): { close: () => void; el: HTMLElement } {
  const sheet = h('div', { class: 'sheet', role: 'dialog', 'aria-label': title });
  const wrap = h('div', { class: 'sheet-wrap' }, sheet);
  const close = () => {
    wrap.remove();
    document.removeEventListener('keydown', onKey, true);
    onClose?.();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && wrap.style.display !== 'none') {
      e.stopPropagation();
      close();
    }
  };
  sheet.append(h('div', { class: 'row between' }, h('h3', {}, title), h('button', { class: 'ghost icon', title: 'Close (Esc)', onclick: close }, '✕')), body);
  wrap.addEventListener('mousedown', (e) => {
    if (e.target === wrap) close();
  });
  document.addEventListener('keydown', onKey, true);
  document.body.append(wrap);
  return { close, el: wrap };
}

export function sheetOpen(): boolean {
  return !!document.querySelector('.sheet-wrap');
}
