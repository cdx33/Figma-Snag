import { SIDE_W, type SnapView } from '../shared/placement';
import { PLATFORM_LABEL } from '../shared/types';
import { acceptScreenshotFile, chooseFile, drawRegion, isPicking, pickAt } from './compare';
import { clear, ensureChildren, h, MOD } from './dom';
import { saveDefaults } from './prefs';
import { applyWindowState } from './placementUi';
import { call } from './rpc';
import { changed, state } from './state';

/**
 * Snap to screen (below the shared header): the design pane exactly over the frame on the
 * canvas (same scale), the build pane right of it at the same scale and scroll, and an
 * optional Snags/Settings column — beside the build pane, or over it when there's no room.
 */
const root = h('div', { class: 'snapview' });
const panes = h('div', { class: 'snap-panes' });
const designPane = h('div', { class: 'snap-pane design' });
const buildPane = h('div', { class: 'snap-pane build' });
const side = h('aside', { class: 'snap-side' });
panes.append(designPane, buildPane);
root.append(panes);

/** Extra scroll from the mouse wheel, on top of the clipping offset from the main thread. */
let user = { x: 0, y: 0 };
let lastViewSig = '';

function scroll(v: SnapView) {
  const f = state.frame!;
  const maxX = Math.max(0, f.width * v.scale - Math.max(1, v.designW)), maxY = Math.max(0, f.height * v.scale - v.paneH);
  const x = Math.min(maxX, Math.max(0, v.scrollX + user.x)), y = Math.min(maxY, Math.max(0, v.scrollY + user.y));
  return { x, y };
}

panes.addEventListener('wheel', (e) => {
  const v = state.init?.window.view;
  if (!v || !state.frame) return;
  e.preventDefault();
  user = { x: user.x + e.deltaX, y: user.y + e.deltaY };
  const s = scroll(v);
  user = { x: s.x - v.scrollX, y: s.y - v.scrollY }; // keep within bounds
  drawPanes(v);
}, { passive: false });

let dragDepth = 0;
buildPane.addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; buildPane.classList.add('drag'); });
buildPane.addEventListener('dragover', (e) => e.preventDefault());
buildPane.addEventListener('dragleave', () => { if (--dragDepth <= 0) buildPane.classList.remove('drag'); });
buildPane.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  buildPane.classList.remove('drag');
  const file = e.dataTransfer?.files?.[0];
  if (file) acceptScreenshotFile(file);
});

function drawPanes(v: SnapView) {
  const f = state.frame;
  designPane.style.width = `${v.designW}px`;
  buildPane.style.width = `${v.buildW}px`;
  panes.style.height = `${v.paneH}px`;
  if (!f || f.id !== v.frameId) {
    clear(designPane, h('div', { class: 'snap-note' }, 'Loading…'));
    clear(buildPane);
    return;
  }
  const s = scroll(v);
  const d = h('canvas', { title: 'Design (same scale as the canvas)' });
  drawRegion(d, v.scale, 'design', { x: s.x, y: s.y, width: v.designW, height: v.paneH });
  clear(designPane, d);
  if (state.shot) {
    const b = h('canvas', { title: isPicking() ? 'Click to pick a colour' : `Build · ${PLATFORM_LABEL[state.platform]}` });
    drawRegion(b, v.scale, 'build', { x: s.x, y: s.y, width: v.buildW, height: v.paneH });
    b.addEventListener('click', (ev) => pickAt(ev, v.scale, s.x, s.y));
    clear(buildPane, b);
  } else {
    clear(buildPane, h('div', { class: 'dropzone snap-drop' },
      h('div', {}, state.shotLoading ? 'Loading…' : `No ${PLATFORM_LABEL[state.platform]} build screenshot`),
      state.shotLoading ? null : h('div', { class: 'small' }, `Drop, paste (${MOD}V) or `, h('button', { class: 'link', onclick: chooseFile }, 'choose a file'))));
  }
  buildPane.classList.toggle('pick', isPicking());
}

// ---------- fine-tune: one-time offset for this machine's window chrome ----------

let tuning = false;
async function nudgeOffset(dx: number, dy: number, reset = false) {
  const o = reset ? { dx: 0, dy: 0 } : { dx: state.defaults.snapOffset.dx + dx, dy: state.defaults.snapOffset.dy + dy };
  const saved = saveDefaults({ snapOffset: o }); // updates state.defaults synchronously
  const next = { ...state.defaults.snapOffset };
  applyWindowState(await call('setSnapOffset', next));
  await saved;
}
document.addEventListener('keydown', (e) => {
  if (!tuning) return;
  const step = e.shiftKey ? 5 : 1;
  const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
  if (e.key === 'Escape' || e.key === 'Enter') {
    e.preventDefault();
    e.stopPropagation();
    tuning = false;
    changed();
  } else if (moves[e.key]) {
    e.preventDefault();
    e.stopPropagation();
    nudgeOffset(...moves[e.key]);
  }
}, true);

function tunePopover() {
  const o = state.defaults.snapOffset;
  return h('div', { class: 'popover tune-pop', role: 'dialog', 'aria-label': 'Fine-tune snap' },
    h('div', { class: 'row between' }, h('b', {}, 'Fine-tune snap'), h('button', { class: 'ghost icon', 'aria-label': 'Done', onclick: () => { tuning = false; changed(); } }, '✕')),
    h('div', { class: 'muted' }, 'If the design pane sits a few pixels off the frame on the canvas, nudge it with the arrow keys (Shift = 5 px) until the edges line up. Saved for this computer.'),
    h('div', { class: 'row' },
      h('span', { class: 'readout' }, `x ${o.dx > 0 ? '+' : ''}${o.dx} · y ${o.dy > 0 ? '+' : ''}${o.dy} px`),
      h('span', { class: 'grow' }),
      h('button', { class: 'icon', 'aria-label': 'Left', onclick: () => nudgeOffset(-1, 0) }, '←'),
      h('button', { class: 'icon', 'aria-label': 'Up', onclick: () => nudgeOffset(0, -1) }, '↑'),
      h('button', { class: 'icon', 'aria-label': 'Down', onclick: () => nudgeOffset(0, 1) }, '↓'),
      h('button', { class: 'icon', 'aria-label': 'Right', onclick: () => nudgeOffset(1, 0) }, '→')),
    h('div', { class: 'row' }, h('button', { class: 'ghost', onclick: () => nudgeOffset(0, 0, true) }, 'Reset'), h('span', { class: 'grow' }),
      h('button', { class: 'primary', onclick: () => { tuning = false; changed(); } }, 'Done')));
}

export const isTuning = () => tuning;
export function toggleTuning() {
  tuning = !tuning;
  changed();
}

/** `sideContent`: the Snags/Settings column, or null when closed. */
export function renderSnapView(sideContent: HTMLElement[] | null): HTMLElement {
  const v = state.init?.window.view;
  if (!v) return root;
  const sig = `${v.frameId}|${v.scale}|${v.scrollX}|${v.scrollY}`;
  if (sig !== lastViewSig) {
    lastViewSig = sig;
    user = { x: 0, y: 0 };
  }
  drawPanes(v);
  if (sideContent) {
    // Until the main thread answers setSnapSide the column overlays the build pane.
    const mode = v.side === 'none' ? 'overlay' : v.side;
    side.className = `snap-side ${mode}`;
    side.style.width = `${v.sideW || Math.min(SIDE_W, v.designW + v.buildW)}px`;
    side.style.height = `${v.paneH}px`;
    ensureChildren(side, sideContent);
    if (side.parentNode !== root) root.append(side);
  } else side.remove();
  const pop = root.querySelector('.tune-pop');
  if (tuning) {
    const next = tunePopover();
    if (pop) pop.replaceWith(next);
    else root.append(next);
  } else pop?.remove();
  return root;
}

export function stopTuning() {
  if (!tuning) return false;
  tuning = false;
  changed();
  return true;
}
