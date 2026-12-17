import { medianColor, rgbToHex } from '../shared/color';
import { bytesLabel, num } from '../shared/format';
import { buildRect } from '../shared/alignDrag';
import { designToShot, STATUS_BAR } from '../shared/geometry';
import { PLATFORM_LABEL, type Platform } from '../shared/types';
import { fitWidth, resetAlign, toggleStatusBar, zoomShot } from './align';
import { type AlignTarget, attachAlignDrag, type DrawExtras, extrasFor } from './alignDrag';
import { clear, disclosure, h, MOD, openSheet, segmented, toast } from './dom';
import { saveDefaults } from './prefs';
import { call } from './rpc';
import { loadAlign, loadShot, NEARLY_FULL, prepareScreenshot, removeShot, saveShot, shotKey, STORAGE_LIMIT, StorageFullError, usedBytes } from './screenshots';
import { shotListView } from './shotList';
import { changed, state, type ViewMode } from './state';

/** Called with a colour hex when the user picks a pixel; null when cancelled. */
let pickCallback: ((hex: string | null) => void) | null = null;

export function startPick(cb: (hex: string | null) => void) {
  pickCallback = cb;
  state.tab = 'compare';
  changed();
}
export function cancelPick() {
  const cb = pickCallback;
  pickCallback = null;
  cb?.(null);
  changed();
}
export const isPicking = () => !!pickCallback;

// ---------- loading design image / screenshot / alignment ----------

let loadedFor = '';
export async function syncCompareData(force = false) {
  const f = state.frame;
  const init = state.init;
  if (!f || !init) return;
  const key = `${f.id}|${state.platform}`;
  if (!force && key === loadedFor) return;
  loadedFor = key;
  if (state.shot && !state.shot.key.endsWith(`:${f.id}:${state.platform}`)) state.shot = null;
  if (force || state.design?.frameId !== f.id) {
    state.design = null;
    changed();
    const img = await call('frameImage', f.id).catch(() => null);
    if (img && state.frame?.id === f.id) {
      state.frame = img.frame;
      state.design = { frameId: f.id, bitmap: await createImageBitmap(new Blob([img.bytes as BlobPart], { type: 'image/png' })), scale: img.scale };
    }
  }
  state.shotLoading = true;
  changed();
  const [shot, align] = await Promise.all([
    loadShot(shotKey(init.storageKey, f.id, state.platform)).catch(() => null),
    loadAlign(init.storageKey, f.id, state.platform),
  ]);
  if (`${state.frame?.id}|${state.platform}` !== key) return;
  state.shot = shot;
  state.align = align;
  state.shotLoading = false;
  usage = await usedBytes();
  changed();
}

let usage = 0;

export async function acceptScreenshotFile(file: Blob) {
  const f = state.frame, init = state.init;
  if (!f || !init) {
    toast('Select a layer inside a screen first.', true);
    return;
  }
  if (!file.type.startsWith('image/')) {
    toast('That isn’t an image. Use a PNG, JPEG or WebP screenshot.', true);
    return;
  }
  // Read into memory right away: the File handle may not stay readable.
  const data = await file.arrayBuffer();
  const platform = state.platform;
  try {
    state.shotLoading = true;
    changed();
    const rec = await prepareScreenshot(data, file.type, f.width);
    await saveShot(init.storageKey, f, platform, rec, init.fileName);
    toast(`${PLATFORM_LABEL[platform]} screenshot saved (${bytesLabel(rec.bytes.length)})`);
  } catch (e) {
    state.shotLoading = false;
    changed();
    if (e instanceof StorageFullError) {
      toast(e.message, true);
      openShotManager();
    } else toast(`Couldn’t read that image: ${e instanceof Error ? e.message : e}`, true);
    return;
  }
  await syncCompareData(true);
}

export function openShotManager() {
  openSheet('Stored screenshots (oldest first)', h('div', { class: 'field' },
    h('div', { class: 'muted' }, 'Screenshots stay on this computer. Remove old ones to free space.'),
    shotListView(() => syncCompareData(true))));
}

// ---------- alignment ----------

export { fitWidth, nudge, resetAlign, toggleStatusBar, undoAlign, zoomShot } from './align';
export const NEED_SHOT = 'Add a screenshot first';
/**
 * Overlay / Difference need a build screenshot. While it's loading — or not looked up yet
 * for this screen and platform — assume it's there, so Snap doesn't grow and shrink again.
 */
const canOverlay = () => !!state.shot || state.shotLoading || (!!state.frame && loadedFor !== `${state.frame.id}|${state.platform}`);
/** The compare view actually shown: Side by side while there's no build screenshot. */
export function effectiveMode(): ViewMode {
  return canOverlay() ? state.mode : 'side';
}
/** Switch the compare view; remembered for the current placement. */
export function setMode(m: ViewMode) {
  if (m !== 'side' && !canOverlay()) {
    toast(NEED_SHOT, true);
    return;
  }
  state.mode = m;
  const placement = state.init?.window.mode ?? 'float';
  if (state.defaults.compareModes[placement] !== m) saveDefaults({ compareModes: { ...state.defaults.compareModes, [placement]: m } });
  changed();
}
/** D / O shortcuts: switch to the mode, or back to side by side if already there. */
export function toggleMode(m: Exclude<ViewMode, 'side'>) {
  setMode(effectiveMode() === m ? 'side' : m);
}

const MODE_ICON: Record<ViewMode, string> = { side: '◫', overlay: '◩', diff: 'Δ' };
const MODE_LABEL: Record<ViewMode, string> = { side: 'Side by side', overlay: 'Overlay', diff: 'Difference' };
const MODE_TIP: Record<ViewMode, string> = { side: 'Design next to build', overlay: 'Build over design (O)', diff: 'Highlights pixels that differ (D)' };

/** Side by side · Overlay · Difference. `short`: icons (the full name is the tooltip). */
export function modeControl(short = false): HTMLElement {
  const ok = canOverlay();
  const modes: ViewMode[] = ['side', 'overlay', 'diff'];
  return segmented<ViewMode>(modes.map((m) => ({
    value: m,
    label: short ? MODE_ICON[m] : MODE_LABEL[m],
    ariaLabel: MODE_LABEL[m],
    title: m !== 'side' && !ok ? NEED_SHOT : short ? `${MODE_LABEL[m]} — ${MODE_TIP[m]}` : MODE_TIP[m],
    disabled: m !== 'side' && !ok,
  })), effectiveMode(), setMode, 'View', short ? 'icons view-modes' : 'view-modes');
}

/**
 * Build screenshot opacity (Overlay). `redraw` repaints just the drawing while dragging.
 * `label: false` drops the word (narrow headers); the tooltip and aria-label stay.
 */
export function opacityControl(redraw: () => void, width = 96, label = true): HTMLElement {
  return h('label', { class: 'opacity', title: 'Build screenshot opacity' }, label ? h('span', { class: 'muted' }, 'Opacity') : null,
    h('input', {
      type: 'range', min: '0', max: '1', step: '0.05', value: String(state.opacity), 'aria-label': 'Opacity', style: `width:${width}px`,
      oninput: (e: Event) => {
        state.opacity = Number((e.target as HTMLInputElement).value);
        redraw();
      },
    }));
}

/** Readout of the build screenshot's alignment, e.g. " · x 0 · y 0 · 100%". */
export function alignReadout() {
  const a = state.align;
  return ` · x ${num(a.dx)} · y ${num(a.dy)} · ${num(a.scale * 100)}%`;
}

/** The Adjust alignment controls (Compare tab disclosure, Snap's Align popover). */
export function alignControls(): HTMLElement[] {
  const a = state.align;
  return [
    h('div', { class: 'row' },
      h('button', { class: 'icon', title: 'Shrink screenshot (−)', 'aria-label': 'Shrink screenshot', onclick: () => zoomShot(-0.005) }, '−'),
      h('button', { class: 'icon', title: 'Enlarge screenshot (+)', 'aria-label': 'Enlarge screenshot', onclick: () => zoomShot(0.005) }, '+'),
      h('button', { title: 'Fit screenshot to the screen width (F)', onclick: fitWidth }, 'Fit width'),
      h('button', { title: 'No offset, frame width (or double-click the screenshot)', onclick: resetAlign }, 'Reset'),
      h('label', { title: 'Hide the status bar area in both images (B)' },
        h('input', { type: 'checkbox', checked: a.skipStatusBar, onchange: toggleStatusBar }), 'Skip status bar')),
    h('div', { class: 'muted small' }, `In Overlay / Difference: drag to move (Shift = straight, ${MOD} = no snapping) · corners or ${MOD}+scroll to scale (Alt = from the centre) · double-click to reset · ${MOD}Z to undo.`),
    h('div', { class: 'muted small' }, 'Keys: arrows move (Shift = 10 px) · + / − scale · F fit · B status bar'),
  ];
}
export function setPlatform(p: Platform) {
  state.platform = p;
  syncCompareData();
  changed();
}

// ---------- drawing ----------

function placeBuild() {
  return buildRect(state.align, state.frame!.width, state.shot!);
}

export type Layers = 'design' | 'build' | 'overlay' | 'diff';

function draw(canvas: HTMLCanvasElement, z: number, layers: Layers, extras: DrawExtras = {}) {
  const f = state.frame!;
  drawRegion(canvas, z, layers, { x: 0, y: 0, width: f.width * z, height: f.height * z }, extras);
}

/**
 * Draws the frame at scale `z` into a canvas showing only `region` (px at scale z,
 * relative to the frame's top-left). Snap mode draws just the visible part, so a tall
 * frame at high zoom never needs a giant canvas.
 */
export function drawRegion(canvas: HTMLCanvasElement, z: number, layers: Layers, region: { x: number; y: number; width: number; height: number }, extras: DrawExtras = {}) {
  const f = state.frame!;
  const dpr = window.devicePixelRatio || 1;
  const W = f.width * z, H = f.height * z;
  canvas.style.width = `${region.width}px`;
  canvas.style.height = `${region.height}px`;
  canvas.width = Math.round(region.width * dpr);
  canvas.height = Math.round(region.height * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);
  ctx.fillStyle = getComputedStyle(document.body).getPropertyValue('--bg2') || '#f5f5f5';
  ctx.fillRect(0, 0, region.width, region.height);
  ctx.translate(-region.x, -region.y);
  ctx.fillStyle = getComputedStyle(document.body).getPropertyValue('--bg') || '#fff';
  ctx.fillRect(0, 0, W, H);
  const sb = state.align.skipStatusBar ? STATUS_BAR[state.platform] : 0;
  const drawDesign = () => {
    const d = state.design;
    if (!d) return;
    const b = f.imageBounds;
    ctx.drawImage(d.bitmap, b.x * z, b.y * z, b.width * z, b.height * z);
  };
  const drawBuild = () => {
    if (!state.shot) return;
    const p = placeBuild();
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, sb * z, W, H - sb * z);
    ctx.clip();
    ctx.drawImage(state.shot.bitmap, p.x * z, p.y * z, p.width * z, p.height * z);
    ctx.restore();
  };
  if (layers === 'design') drawDesign();
  else if (layers === 'build') drawBuild();
  else {
    drawDesign();
    ctx.save();
    if (layers === 'overlay') ctx.globalAlpha = state.opacity;
    else ctx.globalCompositeOperation = 'difference';
    drawBuild();
    ctx.restore();
  }
  if (sb) {
    ctx.fillStyle = 'rgba(128,128,128,.35)';
    ctx.fillRect(0, 0, W, sb * z);
    ctx.fillStyle = '#fff';
    ctx.font = '9px Inter, system-ui, sans-serif';
    ctx.fillText('status bar skipped', 4, Math.min(sb * z - 3, 12));
  }
  const e = state.element;
  if (e && e.nodeId !== f.id) {
    ctx.strokeStyle = getComputedStyle(document.body).getPropertyValue('--outline') || '#ff3d7f';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(e.box.x * z - 0.75, e.box.y * z - 0.75, e.box.width * z + 1.5, e.box.height * z + 1.5);
  }
  if (state.shot && (layers === 'overlay' || layers === 'diff')) drawAlignExtras(ctx, z, extras, W, H);
}

/** Drag affordances: a dashed outline with corner handles, and snapped-edge guides. */
function drawAlignExtras(ctx: CanvasRenderingContext2D, z: number, extras: DrawExtras, W: number, H: number) {
  if (extras.guides) {
    ctx.save();
    ctx.strokeStyle = '#ff2fd0';
    ctx.lineWidth = 1;
    for (const x of extras.guides.x) { ctx.beginPath(); ctx.moveTo(x * z + 0.5, 0); ctx.lineTo(x * z + 0.5, H); ctx.stroke(); }
    for (const y of extras.guides.y) { ctx.beginPath(); ctx.moveTo(0, y * z + 0.5); ctx.lineTo(W, y * z + 0.5); ctx.stroke(); }
    ctx.restore();
  }
  if (!extras.handles) return;
  // Neutral two-tone outline: readable on any screenshot, never mistaken for the pink selection.
  const r = placeBuild();
  const x = r.x * z, y = r.y * z, w = r.width * z, hh = r.height * z;
  ctx.save();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(0,0,0,.55)';
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, hh - 1);
  ctx.strokeStyle = 'rgba(255,255,255,.9)';
  ctx.setLineDash([4, 4]);
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, hh - 1);
  ctx.setLineDash([]);
  const s = 7;
  for (const [cx, cy] of [[x, y], [x + w, y], [x, y + hh], [x + w, y + hh]]) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(cx - s / 2, cy - s / 2, s, s);
    ctx.strokeStyle = 'rgba(0,0,0,.7)';
    ctx.strokeRect(cx - s / 2 + 0.5, cy - s / 2 + 0.5, s - 1, s - 1);
  }
  ctx.restore();
}

/** The Overlay / Difference canvas a drag acts on; null when dragging isn't available. */
export function dragTarget(canvas: HTMLCanvasElement | null, z: number, region: { x: number; y: number; width: number; height: number }): AlignTarget | null {
  const mode = effectiveMode();
  const f = state.frame, s = state.shot;
  if (!canvas || !canvas.isConnected || !f || !s || mode === 'side' || isPicking()) return null;
  return {
    canvas, z, ox: region.x, oy: region.y, frame: f, shot: s,
    draw: (extras) => drawRegion(canvas, z, mode, region, extras),
  };
}

/** `ox/oy`: the region's offset when the canvas shows only part of the frame (Snap). */
export function pickAt(ev: MouseEvent, z: number, ox = 0, oy = 0) {
  if (!pickCallback) return;
  const s = state.shot, f = state.frame;
  if (!s || !f) return;
  const designX = (ev.offsetX + ox) / z, designY = (ev.offsetY + oy) / z;
  const p = designToShot({ x: designX, y: designY, width: 0, height: 0 }, s.width, f.width, state.align);
  const px = Math.floor(p.x), py = Math.floor(p.y);
  if (px < 0 || py < 0 || px >= s.width || py >= s.height) {
    toast('Click inside the build screenshot.', true);
    return;
  }
  const data = s.pixels.getImageData(Math.max(0, px - 1), Math.max(0, py - 1), 3, 3).data;
  const rgb = medianColor(data);
  if (!rgb) {
    toast('That pixel is transparent.', true);
    return;
  }
  const cb = pickCallback;
  pickCallback = null;
  cb(rgbToHex(rgb));
  changed();
}

// ---------- view ----------

const root = h('div', { class: 'compare' });
const modeRow = h('div', { class: 'row between nowrap' });
const viewer = h('div', { class: 'viewer', title: `Drop or paste (${MOD}V) a build screenshot` });
const shotRow = h('div', { class: 'row' });
const extras = h('div', { class: 'field' });
root.append(modeRow, viewer, shotRow, extras);

let dragDepth = 0;
viewer.addEventListener('dragenter', (e) => {
  e.preventDefault();
  dragDepth++;
  viewer.classList.add('drag');
});
viewer.addEventListener('dragover', (e) => e.preventDefault());
viewer.addEventListener('dragleave', () => {
  if (--dragDepth <= 0) viewer.classList.remove('drag');
});
viewer.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  viewer.classList.remove('drag');
  const file = e.dataTransfer?.files?.[0];
  if (file) acceptScreenshotFile(file);
});
/** Scale of the Overlay / Difference canvas in the viewer (set on each draw). */
let viewerZ = 1;
attachAlignDrag(viewer, () => {
  const f = state.frame;
  if (!f) return null;
  return dragTarget(viewer.querySelector('canvas'), viewerZ, { x: 0, y: 0, width: f.width * viewerZ, height: f.height * viewerZ });
});
let lastViewerSize = '';
new ResizeObserver(() => {
  const sig = `${viewer.clientWidth}`;
  if (sig === lastViewerSize) return;
  lastViewerSize = sig;
  drawViewer();
}).observe(viewer);

const fileInput = h('input', {
  type: 'file',
  accept: 'image/png,image/jpeg,image/webp',
  style: 'display:none',
  onchange: () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (file) acceptScreenshotFile(file);
  },
});
root.append(fileInput);
export const chooseFile = () => fileInput.click();

function dropzone(inline: boolean) {
  return h('div', { class: inline ? 'dropzone inline' : 'dropzone' },
    h('div', {}, state.shotLoading ? 'Loading…' : `No ${PLATFORM_LABEL[state.platform]} build screenshot yet`),
    state.shotLoading ? null : h('div', { class: 'small' }, `Drop an image, paste (${MOD}V) or `,
      h('button', { class: 'link', onclick: chooseFile }, 'choose a file')));
}

let lastScrolledTo = '';
function drawViewer() {
  const f = state.frame;
  viewer.classList.toggle('pick', !!pickCallback);
  // Measure only once attached; the ResizeObserver redraws after attaching.
  if (!f || !viewer.isConnected || viewer.clientWidth === 0) return;
  const avail = Math.max(120, viewer.clientWidth - 16 - 2);
  const mode = effectiveMode();
  const side = mode === 'side';
  const z = side ? (avail - 8) / 2 / f.width : avail / f.width;
  const cols = h('div', { class: 'cols' });
  if (side) {
    const left = h('canvas', { title: 'Design' });
    draw(left, z, 'design');
    cols.append(h('div', { class: 'pane' }, h('div', { class: 'pane-label' }, 'Design'), left));
    if (state.shot) {
      const right = h('canvas', { title: pickCallback ? 'Click to pick a colour' : 'Build' });
      draw(right, z, 'build');
      right.addEventListener('click', (ev) => pickAt(ev, z));
      cols.append(h('div', { class: 'pane' }, h('div', { class: 'pane-label' }, `Build · ${PLATFORM_LABEL[state.platform]}`), right));
    } else cols.append(dropzone(true));
  } else {
    const c = h('canvas', { title: pickCallback ? 'Click to pick a colour' : '' });
    viewerZ = z;
    draw(c, z, state.shot ? (mode as 'overlay' | 'diff') : 'design', extrasFor(viewer));
    c.addEventListener('click', (ev) => pickAt(ev, z));
    cols.append(c);
    if (!state.shot) cols.append(dropzone(false));
  }
  const scrollTop = viewer.scrollTop;
  clear(viewer, cols);
  viewer.scrollTop = scrollTop;
  // Keep the selected element in view once per selection.
  const e = state.element;
  const tag = `${f.id}|${e?.nodeId}`;
  if (e && tag !== lastScrolledTo) {
    lastScrolledTo = tag;
    const top = e.box.y * z + 20, bottom = (e.box.y + e.box.height) * z + 20;
    if (top < viewer.scrollTop || bottom > viewer.scrollTop + viewer.clientHeight - 16) {
      viewer.scrollTop = Math.max(0, top - viewer.clientHeight / 3);
    }
  }
}

function renderModeRow() {
  clear(modeRow, modeControl(), effectiveMode() === 'overlay' && state.shot ? opacityControl(drawViewer) : null);
}

async function removeCurrentShot() {
  if (!state.frame || !state.init) return;
  await removeShot(shotKey(state.init.storageKey, state.frame.id, state.platform));
  toast(`${PLATFORM_LABEL[state.platform]} screenshot removed`);
  syncCompareData(true);
}

function renderShotRow() {
  const hasShot = !!state.shot;
  clear(shotRow,
    hasShot
      ? [h('button', { onclick: chooseFile, title: 'Replace the build screenshot' }, 'Replace…'),
        h('button', { class: 'ghost danger', onclick: removeCurrentShot, title: 'Remove this screenshot' }, 'Remove')]
      : h('button', { onclick: chooseFile, title: `Or drop / paste (${MOD}V) an image` }, 'Add screenshot…'),
    h('span', { class: 'grow' }),
    h('button', { class: 'ghost icon', title: 'Re-export the design image', 'aria-label': 'Refresh design image', onclick: () => syncCompareData(true) }, '↻'));
}

function renderExtras() {
  const a = state.align;
  const hasShot = !!state.shot;
  clear(extras,
    pickCallback ? h('div', { class: 'banner warn' }, h('span', { class: 'grow' }, 'Click a pixel on the build screenshot to measure its colour.'),
      h('button', { onclick: cancelPick, title: 'Cancel (Esc)' }, 'Cancel')) : null,
    hasShot ? disclosure('align', ['Adjust alignment', h('span', { class: 'readout' }, alignReadout())], ...alignControls()) : null,
    usage >= STORAGE_LIMIT * NEARLY_FULL ? h('div', { class: 'banner warn' },
      h('span', { class: 'grow' }, `Screenshot storage nearly full (${bytesLabel(usage)} of ${bytesLabel(STORAGE_LIMIT)}).`),
      h('button', { onclick: openShotManager }, 'Remove oldest')) : null);
}

export function renderCompare(): HTMLElement {
  if (!state.frame) {
    clear(root, h('div', { class: 'empty' },
      h('b', {}, 'Select a layer inside a screen'),
      h('div', {}, 'Its screen appears here with the element outlined.'),
      h('div', { class: 'small' }, 'Then drop a build screenshot to compare. Nothing is added to your Figma file.')));
    return root;
  }
  if (!root.contains(modeRow)) root.replaceChildren(modeRow, viewer, shotRow, extras, fileInput);
  renderModeRow();
  drawViewer();
  renderShotRow();
  renderExtras();
  return root;
}
