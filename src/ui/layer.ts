import { placePopover } from '../shared/layout';

/**
 * One body-level layer for popovers and menus, so nothing is clipped by a scrolling panel
 * or the fixed-height header. Positioned from the anchor's rect: below by default, flipped
 * above when there's more room, always inside the window. Closes on outside click and Esc.
 */
const layer = document.createElement('div');
layer.id = 'layer';
document.body.append(layer);

export interface PopoverOptions {
  /** A getter: the header re-renders, so the anchor node can be replaced while open. */
  anchor: () => HTMLElement | null;
  content: Node | Node[];
  align?: 'start' | 'end';
  role?: 'menu' | 'dialog';
  label: string;
  className?: string;
  onClose?: () => void;
  /** Focus the first item on open (menus). */
  focusFirst?: boolean;
}

export interface Popover {
  el: HTMLElement;
  close: () => void;
  setContent: (content: Node | Node[]) => void;
  place: () => void;
}

let current: (Popover & { opts: PopoverOptions }) | null = null;

export function popoverOpen(): boolean {
  return !!current;
}

export function closePopover(): boolean {
  if (!current) return false;
  current.close();
  return true;
}

/** Re-place the open popover (after a render or a window resize); close it if its anchor is gone. */
export function placePopovers() {
  current?.place();
}

const items = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('[role=menuitem], [role=menuitemradio], button:not([disabled])')];

export function openPopover(opts: PopoverOptions): Popover {
  current?.close();
  const el = document.createElement('div');
  el.className = `pop ${opts.className ?? ''}`.trim();
  el.setAttribute('role', opts.role ?? 'dialog');
  el.setAttribute('aria-label', opts.label);
  const anchorAtOpen = opts.anchor();

  const place = () => {
    const a = opts.anchor();
    if (!a || !a.isConnected) {
      pop.close();
      return;
    }
    const r = a.getBoundingClientRect();
    el.style.maxHeight = '';
    el.style.width = '';
    const natural = { width: el.offsetWidth, height: el.scrollHeight };
    const p = placePopover({ x: r.left, y: r.top, width: r.width, height: r.height }, natural, { width: window.innerWidth, height: window.innerHeight }, { align: opts.align ?? 'end' });
    el.style.left = `${p.left}px`;
    el.style.top = `${p.top}px`;
    el.style.maxHeight = `${p.maxHeight}px`;
    if (p.width < natural.width) el.style.width = `${p.width}px`;
    el.dataset.side = p.side;
  };

  const onDown = (e: PointerEvent) => {
    const t = e.target as Node;
    if (el.contains(t) || opts.anchor()?.contains(t)) return;
    pop.close();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      pop.close(true);
      return;
    }
    if (opts.role === 'menu' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      const list = items(el);
      if (!list.length) return;
      e.preventDefault();
      e.stopPropagation();
      const i = list.indexOf(document.activeElement as HTMLElement);
      const next = e.key === 'ArrowDown' ? (i + 1) % list.length : (i - 1 + list.length) % list.length;
      list[next].focus();
    }
  };
  const onResize = () => place();

  const pop: Popover & { opts: PopoverOptions; close: (refocus?: boolean) => void } = {
    el,
    opts,
    place,
    setContent(content) {
      el.replaceChildren(...(Array.isArray(content) ? content : [content]));
      place();
      if (opts.focusFirst) items(el)[0]?.focus();
    },
    close(refocus = false) {
      if (current !== pop) return;
      current = null;
      el.remove();
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onResize);
      if (refocus) (opts.anchor() ?? anchorAtOpen)?.focus();
      opts.onClose?.();
    },
  };
  current = pop;
  el.replaceChildren(...(Array.isArray(opts.content) ? opts.content : [opts.content]));
  layer.append(el);
  place();
  document.addEventListener('pointerdown', onDown, true);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', onResize);
  if (opts.focusFirst) items(el)[0]?.focus();
  return pop;
}
