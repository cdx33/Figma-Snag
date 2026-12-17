import { minSizeFor, resizeFrom, type Edge } from '../shared/resize';
import { h } from './dom';
import { applyWindowState, currentPlacement } from './placementUi';
import { call } from './rpc';

/**
 * Resize handles: a visible bottom-right grip plus invisible 6 px hit areas on the right
 * and bottom edges. Pointer capture keeps the drag alive when the cursor leaves the iframe;
 * screenX/Y deltas don't jump while the iframe itself changes size. At most one resize per frame.
 */
const readout = h('div', { class: 'size-readout', 'aria-live': 'polite' });
let fadeTimer: ReturnType<typeof setTimeout> | undefined;

function showSize(w: number, hgt: number) {
  readout.textContent = `${w} × ${hgt}`;
  readout.classList.add('on');
  clearTimeout(fadeTimer);
}
function hideSizeSoon() {
  clearTimeout(fadeTimer);
  fadeTimer = setTimeout(() => readout.classList.remove('on'), 600);
}

function handle(edge: Edge, cls: string, title?: string) {
  const el = h('div', { class: `resize-handle ${cls}`, title, 'aria-hidden': 'true', 'data-edge': edge });
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    document.body.classList.add('resizing', `resizing-${edge}`);
    const start = { width: window.innerWidth, height: window.innerHeight };
    const sx = e.screenX, sy = e.screenY;
    let raf = 0;
    const min = minSizeFor(currentPlacement());
    let next = start;
    let sent = '';
    const flush = () => {
      raf = 0;
      const key = `${next.width}x${next.height}`;
      if (key === sent) return;
      sent = key;
      call('resize', next.width, next.height).then(applyWindowState).catch(() => {});
    };
    const move = (ev: PointerEvent) => {
      next = resizeFrom(start, { dx: ev.screenX - sx, dy: ev.screenY - sy }, edge, min);
      showSize(next.width, next.height);
      if (!raf) raf = requestAnimationFrame(flush);
    };
    const end = () => {
      if (raf) {
        cancelAnimationFrame(raf);
        flush();
      }
      document.body.classList.remove('resizing', `resizing-${edge}`);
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
  const grip = handle('corner', 'grip', 'Drag to resize · double-click to reset the size');
  grip.addEventListener('dblclick', async () => {
    const w = await call('resetSize');
    applyWindowState(w);
    setTimeout(() => { showSize(window.innerWidth, window.innerHeight); hideSizeSoon(); }, 80);
  });
  document.body.append(handle('right', 'edge-right'), handle('bottom', 'edge-bottom'), grip, readout);
}
