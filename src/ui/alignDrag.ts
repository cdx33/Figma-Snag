import {
  buildRect, centreOf, CORNER_CURSOR, type Guides, type Hit, hitTest, moveAlign, NO_GUIDES, pastThreshold, type Point,
  scaleAbout, scaleFromHandle, type Size, wheelFactor,
} from '../shared/alignDrag';
import { num } from '../shared/format';
import type { Align } from '../shared/types';
import { commitAlign, recordAlign, resetAlign } from './align';
import { h } from './dom';
import { state } from './state';

/** Extra drawing on top of the overlay while hovering or dragging the build screenshot. */
export interface DrawExtras {
  handles?: boolean;
  guides?: Guides;
}

/** What the pointer is over: the canvas showing Overlay / Difference, and how it maps to design px. */
export interface AlignTarget {
  canvas: HTMLCanvasElement;
  /** Screen px per design px. */
  z: number;
  /** The canvas's region offset (screen px at scale z, from the frame's top-left). */
  ox: number;
  oy: number;
  frame: Size;
  shot: Size;
  /** Redraw just this canvas (no full render, so the drag stays smooth). */
  draw(extras: DrawExtras): void;
}

interface Gesture {
  pointerId: number;
  start: Point; // client px
  startDesign: Point;
  startAlign: Align;
  hit: Exclude<Hit, null>;
  active: boolean;
}

interface HostState {
  hover: Hit;
  gesture: Gesture | null;
  guides: Guides;
  suppressClick: boolean;
}
const hosts = new WeakMap<HTMLElement, HostState>();

/** Handles/guides to draw for a host during its next full render. */
export function extrasFor(host: HTMLElement): DrawExtras {
  const s = hosts.get(host);
  if (!s) return {};
  return { handles: !!s.hover || !!s.gesture?.active, guides: s.gesture?.active ? s.guides : undefined };
}

// ---------- x / y / scale readout while dragging ----------

const hud = h('div', { class: 'align-hud', role: 'status', 'aria-live': 'off', hidden: true });
let hudTimer: ReturnType<typeof setTimeout> | undefined;
export function alignHudText(a: Align) {
  return `x ${num(a.dx)} · y ${num(a.dy)} · ${num(a.scale * 100)}%`;
}
function showHud(host: HTMLElement, linger = false) {
  if (!hud.isConnected) document.body.append(hud);
  const r = host.getBoundingClientRect();
  hud.style.left = `${Math.max(4, r.left + 8)}px`;
  hud.style.top = `${Math.max(4, r.top + 8)}px`;
  hud.textContent = alignHudText(state.align);
  hud.hidden = false;
  clearTimeout(hudTimer);
  if (linger) hudTimer = setTimeout(() => { hud.hidden = true; }, 800);
}

// ---------- pointer handling ----------

function toDesign(e: { clientX: number; clientY: number }, t: AlignTarget): Point {
  const r = t.canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left + t.ox) / t.z, y: (e.clientY - r.top + t.oy) / t.z };
}

function hitAt(e: MouseEvent, t: AlignTarget): Hit {
  return hitTest(toDesign(e, t), buildRect(state.align, t.frame.width, t.shot), t.z);
}

const cursorFor = (hit: Hit, dragging: boolean) => (!hit ? '' : hit === 'body' ? (dragging ? 'grabbing' : 'grab') : CORNER_CURSOR[hit]);

/**
 * Drag the build screenshot in Overlay / Difference. `host` must outlive re-renders (the
 * canvas inside is replaced on each render, so it's looked up through `getTarget`).
 * `getTarget` returns null when dragging isn't available (Side by side, no screenshot, picking).
 */
export function attachAlignDrag(host: HTMLElement, getTarget: () => AlignTarget | null) {
  const s: HostState = { hover: null, gesture: null, guides: NO_GUIDES, suppressClick: false };
  hosts.set(host, s);

  const setHover = (hit: Hit, t: AlignTarget | null) => {
    host.style.cursor = cursorFor(hit, false);
    const was = !!s.hover;
    s.hover = hit;
    if (t && was !== !!hit) t.draw(extrasFor(host));
  };

  const end = (commit: boolean) => {
    const g = s.gesture;
    s.gesture = null;
    s.guides = NO_GUIDES;
    if (!g?.active) return;
    s.suppressClick = true;
    setTimeout(() => { s.suppressClick = false; }, 0);
    host.style.cursor = cursorFor(s.hover, false);
    if (commit) commitAlign();
    showHud(host, true);
  };

  host.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const t = getTarget();
    if (!t) return;
    const hit = hitAt(e, t);
    if (!hit) return;
    // Not a drag yet: under the threshold this stays a click (colour pick works as before).
    s.gesture = { pointerId: e.pointerId, start: { x: e.clientX, y: e.clientY }, startDesign: toDesign(e, t), startAlign: { ...state.align }, hit, active: false };
  });

  host.addEventListener('pointermove', (e) => {
    const t = getTarget();
    const g = s.gesture;
    if (!g || g.pointerId !== e.pointerId) {
      setHover(t ? hitAt(e, t) : null, t);
      return;
    }
    if (!t) return end(true);
    const d = { x: e.clientX - g.start.x, y: e.clientY - g.start.y };
    if (!g.active) {
      if (!pastThreshold(d.x, d.y)) return;
      g.active = true;
      recordAlign(g.hit === 'body' && !e.altKey ? 'drag' : 'scale');
      try { host.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    }
    e.preventDefault();
    let guides = NO_GUIDES;
    if (g.hit !== 'body') {
      state.align = scaleFromHandle(g.startAlign, g.hit, d, t.z, t.frame, t.shot, { fromCentre: e.altKey });
    } else if (e.altKey) {
      // Alt/Option + drag on the image: scale about its centre.
      const c = centreOf(g.startAlign, t.frame.width, t.shot);
      const p = toDesign(e, t);
      const d0 = Math.hypot(g.startDesign.x - c.x, g.startDesign.y - c.y);
      if (d0 * t.z >= 4) state.align = scaleAbout(g.startAlign, Math.hypot(p.x - c.x, p.y - c.y) / d0, c, t.frame, t.shot);
    } else {
      const m = moveAlign(g.startAlign, d, t.z, t.frame, t.shot, { lock: e.shiftKey, noSnap: e.metaKey || e.ctrlKey });
      state.align = m.align;
      guides = m.guides;
    }
    s.guides = guides;
    host.style.cursor = cursorFor(g.hit, true);
    t.draw({ handles: true, guides });
    showHud(host);
  });

  host.addEventListener('pointerup', (e) => {
    if (s.gesture?.pointerId === e.pointerId) end(true);
  });
  host.addEventListener('pointercancel', () => end(true));
  // The press may end outside the host before it became a drag.
  window.addEventListener('pointerup', (e) => {
    if (s.gesture?.pointerId === e.pointerId) end(true);
  });
  host.addEventListener('pointerleave', () => {
    if (!s.gesture) setHover(null, getTarget());
  });

  // After a real drag, the click that follows must not pick a colour or select anything.
  host.addEventListener('click', (e) => {
    if (!s.suppressClick) return;
    s.suppressClick = false;
    e.stopPropagation();
    e.preventDefault();
  }, true);

  host.addEventListener('dblclick', (e) => {
    const t = getTarget();
    if (!t || !hitAt(e, t)) return;
    e.preventDefault();
    resetAlign();
    showHud(host, true);
  });

  // Cmd/Ctrl + scroll (and trackpad pinch): scale about the pointer.
  host.addEventListener('wheel', (e) => {
    if (!(e.metaKey || e.ctrlKey)) return;
    const t = getTarget();
    if (!t) return;
    e.preventDefault();
    e.stopPropagation();
    recordAlign('wheel');
    state.align = scaleAbout(state.align, wheelFactor(e.deltaY, e.deltaMode), toDesign(e, t), t.frame, t.shot);
    commitAlign();
    showHud(host, true);
  }, { passive: false });
}
