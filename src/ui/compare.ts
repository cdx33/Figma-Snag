import { medianColor, rgbToHex } from '../shared/color';
import { bytesLabel, num } from '../shared/format';
import { designToShot, STATUS_BAR } from '../shared/geometry';
import { colorText, primaryColor, specLine, specRows } from '../shared/spec';
import { PLATFORM_LABEL, type Platform } from '../shared/types';
import { clear, copyButton, copyText, h, openSheet, segmented, toast } from './dom';
import { call } from './rpc';
import { loadAlign, loadShot, NEARLY_FULL, prepareScreenshot, removeShot, saveAlignSoon, saveShot, shotKey, STORAGE_LIMIT, StorageFullError, usedBytes } from './screenshots';
import { meter, shotListView } from './shotList';
import { changed, state, type ViewMode } from './state';

const MOD = /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl+';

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

export function nudge(dx: number, dy: number) {
  state.align.dx += dx;
  state.align.dy += dy;
  alignChanged();
}
export function zoomShot(delta: number) {
  state.align.scale = Math.max(0.2, Math.min(5, Math.round((state.align.scale + delta) * 1000) / 1000));
  alignChanged();
}
export function fitWidth() {
  state.align.scale = 1;
  state.align.dx = 0;
  alignChanged();
}
export function toggleStatusBar() {
  state.align.skipStatusBar = !state.align.skipStatusBar;
  alignChanged();
}
function alignChanged() {
  const f = state.frame, init = state.init;
  if (f && init) saveAlignSoon(init.storageKey, f.id, state.platform, state.align);
  changed();
}
export function setMode(m: ViewMode) {
  state.mode = m;
  changed();
}
export function setPlatform(p: Platform) {
  state.platform = p;
  syncCompareData();
  changed();
}

// ---------- drawing ----------

function placeBuild() {
  const f = state.frame!, s = state.shot!, a = state.align;
  const w = f.width * a.scale;
  return { x: a.dx, y: a.dy, width: w, height: (s.height * w) / s.width };
}

function draw(canvas: HTMLCanvasElement, z: number, layers: 'design' | 'build' | 'overlay' | 'diff') {
  const f = state.frame!;
  const dpr = window.devicePixelRatio || 1;
  const W = f.width * z, H = f.height * z;
  canvas.style.width = `${W}px`;
  canvas.style.height = `${H}px`;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);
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
}

function pickAt(ev: MouseEvent, z: number) {
  if (!pickCallback) return;
  const s = state.shot, f = state.frame;
  if (!s || !f) return;
  const designX = ev.offsetX / z, designY = ev.offsetY / z;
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

const root = h('div', { class: 'panel' });
const toolbar = h('div', { class: 'field' });
const viewer = h('div', { class: 'viewer', title: `Drop or paste (${MOD}V) a build screenshot` });
const below = h('div', { class: 'field' });
const inspector = h('div', {});
root.append(toolbar, viewer, below, inspector);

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
new ResizeObserver(() => drawViewer()).observe(viewer);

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
const chooseFile = () => fileInput.click();

function dropzone(inline: boolean) {
  return h('div', { class: inline ? 'dropzone inline' : 'dropzone' },
    h('div', {}, state.shotLoading ? 'Loading…' : `No ${PLATFORM_LABEL[state.platform]} build screenshot yet`),
    state.shotLoading ? null : h('div', { class: 'small' }, `Drop an image here, paste (${MOD}V) or `,
      h('button', { class: 'ghost', style: 'padding:0 2px;text-decoration:underline', onclick: chooseFile }, 'choose a file')));
}

let lastScrolledTo = '';
function drawViewer() {
  const f = state.frame;
  viewer.classList.toggle('pick', !!pickCallback);
  // Measure only once attached; the ResizeObserver redraws after attaching.
  if (!f || !viewer.isConnected || viewer.clientWidth === 0) return;
  const avail = Math.max(120, viewer.clientWidth - 16 - 2);
  const side = state.mode === 'side';
  const z = side ? (avail - 8) / 2 / f.width : avail / f.width;
  const cols = h('div', { class: 'cols' });
  if (side) {
    const left = h('canvas', { title: 'Design' });
    draw(left, z, 'design');
    cols.append(left);
    if (state.shot) {
      const right = h('canvas', { title: pickCallback ? 'Click to pick a colour' : 'Build' });
      draw(right, z, 'build');
      right.addEventListener('click', (ev) => pickAt(ev, z));
      cols.append(right);
    } else cols.append(dropzone(true));
  } else {
    const c = h('canvas', { title: pickCallback ? 'Click to pick a colour' : '' });
    draw(c, z, state.shot ? (state.mode as 'overlay' | 'diff') : 'design');
    c.addEventListener('click', (ev) => pickAt(ev, z));
    cols.append(c);
  }
  const scrollTop = viewer.scrollTop;
  clear(viewer, cols);
  viewer.scrollTop = scrollTop;
  // Keep the selected element in view once per selection.
  const e = state.element;
  const tag = `${f.id}|${e?.nodeId}`;
  if (e && tag !== lastScrolledTo) {
    lastScrolledTo = tag;
    const top = e.box.y * z, bottom = (e.box.y + e.box.height) * z;
    if (top < viewer.scrollTop || bottom > viewer.scrollTop + viewer.clientHeight - 16) {
      viewer.scrollTop = Math.max(0, top - viewer.clientHeight / 3);
    }
  }
}

function renderToolbar() {
  const hasShot = !!state.shot;
  clear(toolbar,
    h('div', { class: 'row between' },
      segmented<Platform>([
        { value: 'ios', label: 'iOS', title: 'Build screenshot for iOS' },
        { value: 'android', label: 'Android', title: 'Build screenshot for Android' },
      ], state.platform, setPlatform),
      segmented<ViewMode>([
        { value: 'side', label: 'Side by side', title: 'Side by side (1)' },
        { value: 'overlay', label: 'Overlay', title: 'Overlay (2)' },
        { value: 'diff', label: 'Difference', title: 'Difference (3)' },
      ], state.mode, setMode)),
    state.mode === 'overlay' && hasShot ? h('label', { title: 'Build screenshot opacity' }, 'Opacity',
      h('input', {
        type: 'range', min: '0', max: '1', step: '0.05', value: String(state.opacity), class: 'grow',
        oninput: (e: Event) => {
          state.opacity = Number((e.target as HTMLInputElement).value);
          drawViewer();
        },
      })) : null,
    state.hint ? h('div', { class: 'muted small' }, state.hint) : null,
    pickCallback ? h('div', { class: 'row warn' }, 'Click a pixel on the build screenshot to measure its colour.',
      h('button', { onclick: cancelPick, title: 'Cancel (Esc)' }, 'Cancel')) : null,
  );
}

function renderBelow() {
  const a = state.align;
  const hasShot = !!state.shot;
  clear(below,
    hasShot ? h('div', { class: 'row' },
      h('span', { class: 'readout', title: 'Screenshot offset and scale' }, `x ${num(a.dx)} · y ${num(a.dy)} · ${num(a.scale * 100)}%`),
      h('span', { class: 'grow' }),
      h('button', { class: 'icon', title: 'Shrink screenshot (−)', onclick: () => zoomShot(-0.005) }, '−'),
      h('button', { class: 'icon', title: 'Enlarge screenshot (+)', onclick: () => zoomShot(0.005) }, '+'),
      h('button', { title: 'Fit screenshot to the screen width (F)', onclick: fitWidth }, 'Fit width'),
      h('label', { title: 'Hide the status bar area in both images (S)' },
        h('input', { type: 'checkbox', checked: a.skipStatusBar, onchange: toggleStatusBar }), 'Skip status bar'),
    ) : null,
    hasShot ? h('div', { class: 'row muted small' }, 'Move: arrow keys (Shift = 10 px) · Scale: + / −') : null,
    h('div', { class: 'row' },
      hasShot ? h('button', { onclick: chooseFile, title: 'Replace the build screenshot' }, 'Replace…') : h('button', { onclick: chooseFile }, 'Choose screenshot…'),
      hasShot ? h('button', {
        class: 'danger',
        onclick: async () => {
          if (!state.frame || !state.init) return;
          await removeShot(shotKey(state.init.storageKey, state.frame.id, state.platform));
          toast('Screenshot removed');
          syncCompareData(true);
        },
      }, 'Remove screenshot') : null,
      h('span', { class: 'grow' }),
      h('button', { class: 'ghost', title: 'Re-export the design image', onclick: () => syncCompareData(true) }, '↻'),
    ),
    h('div', { class: 'row small muted' },
      h('span', {}, `Screenshots on this computer: ${bytesLabel(usage)} of ${bytesLabel(STORAGE_LIMIT)}`),
      h('span', { class: 'grow' }, meter(usage)),
    ),
    usage >= STORAGE_LIMIT * NEARLY_FULL ? h('div', { class: 'row warn' }, 'Storage is nearly full.',
      h('button', { onclick: openShotManager }, 'Remove oldest screenshots')) : null,
  );
}

let lastInspector = '';
function renderInspector(onAddSnag: () => void) {
  const e = state.element;
  const sig = JSON.stringify(e);
  if (sig === lastInspector) return;
  lastInspector = sig;
  if (!e) {
    clear(inspector);
    return;
  }
  const color = primaryColor(e.spec);
  const rows = specRows(e.spec);
  clear(inspector, h('div', { class: 'card' },
    h('div', { class: 'row between' },
      h('div', { class: 'path grow' }, e.path),
      copyButton(() => e.path, 'Copy path')),
    h('div', { class: 'row' },
      h('span', { class: 'chip static', title: 'Node type' }, e.type),
      h('span', { class: 'chip static', title: 'Node id' }, e.nodeId, copyButton(() => e.nodeId, 'Copy node id')),
      h('span', { class: 'chip static', title: 'Spec category' }, e.spec.kind)),
    h('div', { class: 'kv' }, rows.flatMap(([k, v]) => {
      const isColor = /^#[0-9A-F]{6}/.test(v);
      return [
        h('div', { class: 'k' }, k),
        h('div', { class: 'v' }, isColor ? h('span', { class: 'swatch', style: `background:${v.slice(0, 7)}` }) : null, v),
        copyButton(() => v, `Copy ${k.toLowerCase()}`),
      ];
    })),
    h('div', { class: 'row' },
      h('button', { title: 'Copy all values as one line', onclick: () => toast(copyText(specLine(e.spec)) ? 'Copied' : 'Copy failed') }, 'Copy spec'),
      color ? h('span', { class: 'muted small' }, `Colour for ΔE: ${colorText(color)}`) : null,
      h('span', { class: 'grow' }),
      h('button', { class: 'primary', title: 'Add a snag for this element (N)', onclick: onAddSnag }, 'Add snag')),
  ));
}

export function renderCompare(onAddSnag: () => void): HTMLElement {
  if (!state.frame) {
    clear(root, h('div', { class: 'empty' },
      h('b', {}, 'Select a layer inside a screen'),
      h('div', {}, state.hint ?? 'Click any element on a top-level frame in Figma. Its screen appears here, with the element outlined and its spec below.'),
      h('div', { class: 'small' }, 'Then drop a build screenshot to compare. Nothing is added to your Figma file.')));
    lastInspector = '';
    return root;
  }
  if (!root.contains(toolbar)) root.replaceChildren(toolbar, viewer, below, inspector, fileInput);
  renderToolbar();
  drawViewer();
  renderBelow();
  renderInspector(onAddSnag);
  return root;
}
