import { SIDE_W, type SnapView } from '../shared/placement';
import { PLATFORM_LABEL } from '../shared/types';
import { attachAlignDrag, extrasFor } from './alignDrag';
import { acceptScreenshotFile, alignControls, alignReadout, chooseFile, dragTarget, drawRegion, effectiveMode, isPicking, pickAt } from './compare';
import { clear, ensureChildren, h, MOD } from './dom';
import { saveDefaults } from './prefs';
import { openPopover, type Popover } from './layer';
import { applyWindowState } from './placementUi';
import { call } from './rpc';
import { changed, state } from './state';

/**
 * Snap to screen (below the shared header): the design pane exactly over the frame on the
 * canvas (same scale), the build pane right of it at the same scale and scroll, and an
 * optional Snags/Settings column — beside the build pane, or over it when there's no room.
 * After a manual resize ("Resized") both panes show the whole frame zoomed to fit, centred.
 */
const root = h('div', { class: 'snapview' });
const panes = h('div', { class: 'snap-panes' });
const designPane = h('div', { class: 'snap-pane design' });
const buildPane = h('div', { class: 'snap-pane build' });
const side = h('aside', { class: 'snap-side' });
const resizedHint = h('div', { class: 'resized-hint', role: 'status', 'aria-live': 'polite' }, 'Resized — press S or ↻ to re-snap');
panes.append(designPane, buildPane);
root.append(panes);

/** Extra scroll from the mouse wheel, on top of the clipping offset from the main thread. */
let user = { x: 0, y: 0 };
let lastViewSig = '';

function scroll(v: SnapView) {
  if (v.resized) return { x: 0, y: 0 }; // zoomed to fit: nothing to scroll
  const f = state.frame!;
  // The main thread's scroll keeps the design over the frame: never clamp below it.
  const maxX = Math.max(v.scrollX, f.width * v.scale - Math.max(1, v.designW)), maxY = Math.max(v.scrollY, f.height * v.scale - v.paneH);
  const x = Math.min(maxX, Math.max(0, v.scrollX + user.x)), y = Math.min(maxY, Math.max(0, v.scrollY + user.y));
  return { x, y };
}

panes.addEventListener('wheel', (e) => {
  const v = state.init?.window.view;
  if (!v || !state.frame || v.resized) return;
  e.preventDefault();
  user = { x: user.x + e.deltaX, y: user.y + e.deltaY };
  const s = scroll(v);
  user = { x: s.x - v.scrollX, y: s.y - v.scrollY }; // keep within bounds
  drawPanes(v);
}, { passive: false });

/** What the single (Overlay / Difference) pane shows, for dragging the build screenshot. */
let singleView: { z: number; region: { x: number; y: number; width: number; height: number } } | null = null;
attachAlignDrag(designPane, () => singleView && singlePane() ? dragTarget(designPane.querySelector('canvas'), singleView.z, singleView.region) : null);

let dragDepth = 0;
// Overlay / Difference have no build pane: dropping on the design pane works too.
designPane.addEventListener('dragover', (e) => e.preventDefault());
designPane.addEventListener('drop', (e) => {
  e.preventDefault();
  const file = e.dataTransfer?.files?.[0];
  if (file) acceptScreenshotFile(file);
});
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

/** Overlay / Difference: the build screenshot is drawn on the design pane; no build pane. */
const singlePane = () => effectiveMode() !== 'side';

function drawPanes(v: SnapView) {
  const f = state.frame;
  const single = singlePane();
  designPane.style.width = `${v.designW}px`;
  // Until the main thread answers setSnapPanes the view may still have a build pane: hide it.
  buildPane.style.width = `${single ? 0 : v.buildW}px`;
  buildPane.hidden = single;
  panes.style.height = `${v.paneH}px`;
  if (!f || f.id !== v.frameId) {
    clear(designPane, h('div', { class: 'snap-note' }, 'Loading…'));
    clear(buildPane);
    return;
  }
  const s = scroll(v);
  // Resized: centre the fitted frame horizontally in each pane (a negative region offset).
  const fitW = f.width * v.scale;
  const dx = v.resized ? -Math.round((v.designW - fitW) / 2) : s.x;
  const bx = v.resized ? -Math.round((v.buildW - fitW) / 2) : s.x;
  if (single) {
    // Build over design at the same scale and position (alignment, scale, status bar included).
    const mode = effectiveMode() as 'overlay' | 'diff';
    const d = h('canvas', { title: isPicking() ? 'Click to pick a colour' : mode === 'overlay' ? 'Build over design' : 'Difference (black = identical)' });
    const region = { x: dx, y: s.y, width: v.designW, height: v.paneH };
    singleView = { z: v.scale, region };
    drawRegion(d, v.scale, state.shot ? mode : 'design', region, extrasFor(designPane));
    d.addEventListener('click', (ev) => pickAt(ev, v.scale, dx, s.y));
    clear(designPane, d);
    designPane.classList.toggle('pick', isPicking());
    clear(buildPane);
    return;
  }
  designPane.classList.remove('pick');
  const d = h('canvas', { title: v.resized ? 'Design (zoomed to fit)' : 'Design (same scale as the canvas)' });
  drawRegion(d, v.scale, 'design', { x: dx, y: s.y, width: v.designW, height: v.paneH });
  clear(designPane, d);
  if (state.shot) {
    const b = h('canvas', { title: isPicking() ? 'Click to pick a colour' : `Build · ${PLATFORM_LABEL[state.platform]}` });
    drawRegion(b, v.scale, 'build', { x: bx, y: s.y, width: v.buildW, height: v.paneH });
    b.addEventListener('click', (ev) => pickAt(ev, v.scale, bx, s.y));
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

function tuneContent(): Node[] {
  const o = state.defaults.snapOffset;
  return [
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
      h('button', { class: 'primary', onclick: () => { tuning = false; changed(); } }, 'Done')),
  ];
}

let tunePop: Popover | null = null;
let tuneSig = '';
/** The Fine-tune popover lives in the popover layer, under the header's ◎ button. */
function syncTunePopover() {
  if (!tuning) {
    tunePop?.close();
    tunePop = null;
    return;
  }
  const sig = `${state.defaults.snapOffset.dx},${state.defaults.snapOffset.dy}`;
  if (!tunePop) {
    tuneSig = sig;
    tunePop = openPopover({
      anchor: () => document.querySelector<HTMLElement>('.hdr [aria-label=Fine-tune]'),
      label: 'Fine-tune snap', className: 'tune-pop', align: 'start', content: tuneContent(),
      onClose: () => { tunePop = null; if (tuning) { tuning = false; changed(); } },
    });
  } else if (sig !== tuneSig) {
    tuneSig = sig;
    tunePop.setContent(tuneContent());
  }
}

// ---------- Align: Adjust alignment of the build screenshot (all three modes) ----------

let aligning = false;
let alignPop: Popover | null = null;
let alignSig = '';
function alignContent(): Node[] {
  return [
    h('div', { class: 'row between' }, h('b', {}, 'Adjust alignment'), h('span', { class: 'readout align-readout' }, alignReadout().replace(/^ · /, '')),
      h('button', { class: 'ghost icon', 'aria-label': 'Close', onclick: () => { aligning = false; changed(); } }, '✕')),
    ...alignControls(),
  ];
}
function syncAlignPopover() {
  if (!aligning || !state.shot) {
    alignPop?.close();
    alignPop = null;
    aligning = false;
    return;
  }
  const a = state.align;
  const sig = `${a.dx},${a.dy},${a.scale},${a.skipStatusBar}`;
  if (!alignPop) {
    alignSig = sig;
    alignPop = openPopover({
      anchor: () => document.querySelector<HTMLElement>('.hdr [aria-label=Align]') ?? document.querySelector<HTMLElement>('.hdr .snap-more'),
      label: 'Adjust alignment', className: 'align-pop', align: 'start', content: alignContent(),
      onClose: () => { alignPop = null; if (aligning) { aligning = false; changed(); } },
    });
  } else if (sig !== alignSig) {
    alignSig = sig;
    alignPop.setContent(alignContent());
  }
}
export const isAligning = () => aligning;
export function toggleAligning() {
  aligning = !aligning && !!state.shot;
  if (aligning) tuning = false;
  changed();
}

export const isTuning = () => tuning;
export function toggleTuning() {
  tuning = !tuning;
  if (tuning) aligning = false;
  changed();
}

/** `sideContent`: the Snags/Settings column, or null when closed. */
export function renderSnapView(sideContent: HTMLElement[] | null): HTMLElement {
  const v = state.init?.window.view;
  if (!v) return root;
  const sig = `${v.frameId}|${v.scale}|${v.scrollX}|${v.scrollY}|${v.resized ? 1 : 0}`;
  if (sig !== lastViewSig) {
    lastViewSig = sig;
    user = { x: 0, y: 0 };
  }
  drawPanes(v);
  if (v.resized) {
    if (resizedHint.parentNode !== root) root.append(resizedHint);
  } else resizedHint.remove();
  if (sideContent) {
    // Until the main thread answers setSnapSide the column overlays the build pane.
    const mode = v.side === 'none' ? 'overlay' : v.side;
    side.className = `snap-side ${mode}`;
    side.style.width = `${v.sideW || Math.min(SIDE_W, v.designW + v.buildW)}px`;
    side.style.height = `${v.paneH}px`;
    ensureChildren(side, sideContent);
    if (side.parentNode !== root) root.append(side);
  } else side.remove();
  return root;
}

export function stopTuning() {
  if (!tuning) return false;
  tuning = false;
  changed();
  return true;
}

/** After each render (the ◎ anchor exists only once the header is rendered). */
export function afterRenderSnap() {
  if (state.init?.window.mode !== 'snap') tuning = aligning = false;
  syncTunePopover();
  syncAlignPopover();
}
