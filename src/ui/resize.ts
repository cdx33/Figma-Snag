import { CURSOR, DIRS, dragResize, minSizeFor, type Dir } from '../shared/resize';
import { h } from './dom';
import { applyWindowState, currentPlacement } from './placementUi';
import { call } from './rpc';

/**
 * Resize handles in all 8 directions: 8 px edges, 14 px corners, plus the visible grip
 * (bottom-right). Left/top handles resize *and* move the window; the main thread applies
 * both in the same tick. Pointer capture keeps the drag alive outside the iframe.
 *
 * Deltas come from screenX/Y, which don't move when the window moves under the pointer.
 * Self-check: while only the right/bottom edge moves, the iframe's origin is fixed (unless
 * the main thread nudged it to keep the window on the canvas, which it reports back), so
 * screenX − clientX must stay constant. If it drifts, screen coordinates aren't reliable in
 * this host: switch to client coordinates plus the known window movement.
 */
const readout = h('div', { class: 'size-readout', 'aria-live': 'polite' });
let fadeTimer: ReturnType<typeof setTimeout> | undefined;
let screenOk = true;

function showSize(text: string) {
  readout.textContent = text;
  readout.classList.add('on');
  clearTimeout(fadeTimer);
}
function hideSizeSoon() {
  clearTimeout(fadeTimer);
  fadeTimer = setTimeout(() => readout.classList.remove('on'), 600);
}

const LABEL: Record<Dir, string> = { n: 'top edge', s: 'bottom edge', e: 'right edge', w: 'left edge', ne: 'top-right corner', nw: 'top-left corner', se: 'bottom-right corner', sw: 'bottom-left corner' };

function handle(dir: Dir, extra = '') {
  const el = h('div', { class: `resize-handle rh-${dir} ${extra}`.trim(), 'data-dir': dir, title: dir === 'se' ? 'Drag to resize · double-click to reset the size' : `Resize from the ${LABEL[dir]}`, 'aria-hidden': 'true' });
  el.style.cursor = CURSOR[dir];
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    document.body.classList.add('resizing');
    document.body.style.setProperty('--resize-cursor', CURSOR[dir]);
    el.classList.add('active');
    call('resizeStart').catch(() => {});
    const start = { width: window.innerWidth, height: window.innerHeight };
    const s0 = { x: e.screenX, y: e.screenY }, c0 = { x: e.clientX, y: e.clientY };
    const min = minSizeFor(currentPlacement());
    const moves = dir.includes('n') || dir.includes('w');
    let origin = { x: 0, y: 0 }; // how far the window moved since start (reported by the main thread)
    let pending = 0;
    let drift = 0;
    let raf = 0;
    let last: PointerEvent = e;
    let sent = '';
    let next = dragResize(start, { dx: 0, dy: 0 }, dir, min);

    const delta = (ev: PointerEvent) => screenOk
      ? { dx: ev.screenX - s0.x, dy: ev.screenY - s0.y }
      // Client coordinates are relative to the window, which may have moved by `origin`.
      : { dx: ev.clientX + origin.x - c0.x, dy: ev.clientY + origin.y - c0.y };

    const flush = () => {
      raf = 0;
      const key = `${next.width}x${next.height}:${next.shiftX},${next.shiftY}`;
      if (key === sent) return;
      sent = key;
      pending++;
      call('resize', next.width, next.height, { x: next.shiftX, y: next.shiftY })
        .then((w) => {
          if (w.origin) origin = w.origin;
          applyWindowState(w);
        })
        .catch(() => {})
        .finally(() => { pending--; });
    };

    const move = (ev: PointerEvent) => {
      last = ev;
      // Self-check (see above), only when nothing is in flight and the window shouldn't move.
      if (screenOk && !moves && pending === 0) {
        const off = Math.abs(ev.screenX - ev.clientX - (s0.x - c0.x) - origin.x) + Math.abs(ev.screenY - ev.clientY - (s0.y - c0.y) - origin.y);
        drift = off > 3 ? drift + 1 : 0;
        if (drift >= 3) screenOk = false;
      }
      next = dragResize(start, delta(ev), dir, min);
      showSize(label(ev));
      if (!raf) raf = requestAnimationFrame(flush);
    };

    const label = (ev: PointerEvent) => {
      const base = `${next.width} × ${next.height}`;
      if (!ev.altKey) return base;
      return `${base} · now ${window.innerWidth}×${window.innerHeight} · shift ${next.shiftX},${next.shiftY} · moved ${origin.x},${origin.y} · ${screenOk ? 'screen' : 'client'} Δ`;
    };

    const end = () => {
      if (raf) {
        cancelAnimationFrame(raf);
        flush();
      }
      call('resizeEnd').catch(() => {});
      document.body.classList.remove('resizing');
      el.classList.remove('active');
      showSize(label(last));
      hideSizeSoon();
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('lostpointercapture', end);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('lostpointercapture', end);
  });
  return el;
}

export function installResizeHandles() {
  const handles = DIRS.map((d) => handle(d, d === 'se' ? 'grip' : ''));
  const grip = handles[DIRS.indexOf('se')];
  // In Snap a double-click re-snaps (the window is sized to the frame again).
  grip.addEventListener('pointerenter', () => {
    grip.title = currentPlacement() === 'snap' ? 'Drag to resize · double-click to re-snap' : 'Drag to resize · double-click to reset the size';
  });
  grip.addEventListener('dblclick', async () => {
    const w = await call('resetSize');
    applyWindowState(w);
    setTimeout(() => { showSize(`${window.innerWidth} × ${window.innerHeight}`); hideSizeSoon(); }, 80);
  });
  document.body.append(...handles, readout);
}
