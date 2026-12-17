import type { ElementInfo, FrameImage, FrameInfo, InitData, MainEvent, Rpc, RpcReply, RpcRequest } from '../shared/messages';
import { resolveOpenPlacement } from '../shared/placement';
import { DEFAULTS_KEY, normalizeDefaults } from '../shared/settings';
import { extractSpec, type NameResolver, type SpecNode } from '../shared/spec';
import { FileBackend, LocalBackend, SnagStore, fileHasSnags, migrateSnags, resolveStorageMode, type SnagBackend } from '../shared/store';
import { findScreen, pathFrom } from '../shared/tree';
import type { StorageMode } from '../shared/types';
import { WindowManager } from './placement';

const LEGACY_DOCK_KEY = 'ui-dock'; // v2: { docked, float }

const fileKey: string | undefined = figma.fileKey || undefined;
const storageKey = fileKey ?? `local:${figma.root.name}`;
const settingsKey = `settings:${storageKey}`;

const resolver: NameResolver = {
  async styleName(id) {
    try {
      return (await figma.getStyleByIdAsync(id))?.name;
    } catch {
      return undefined;
    }
  },
  async variableName(id) {
    try {
      return (await figma.variables.getVariableByIdAsync(id))?.name;
    } catch {
      return undefined;
    }
  },
};

function post(msg: MainEvent) {
  figma.ui.postMessage(msg);
}

// ---------- snag storage ----------

function backendFor(mode: StorageMode): SnagBackend {
  return mode === 'file' ? new FileBackend(figma.root) : new LocalBackend(figma.clientStorage, storageKey);
}

let store: SnagStore;

async function loadStorageMode(): Promise<StorageMode> {
  const saved = (await figma.clientStorage.getAsync(settingsKey)) as { storage?: StorageMode } | undefined;
  return resolveStorageMode(saved?.storage, fileHasSnags(figma.root));
}

// ---------- selection ----------

function bounds(n: SceneNode): Rect | null {
  return n.absoluteBoundingBox ?? null;
}

function frameInfo(screen: SceneNode, fb: Rect): FrameInfo {
  const rb = ('absoluteRenderBounds' in screen && screen.absoluteRenderBounds) || fb;
  return {
    id: screen.id,
    name: screen.name,
    width: fb.width,
    height: fb.height,
    imageBounds: { x: rb.x - fb.x, y: rb.y - fb.y, width: rb.width, height: rb.height },
  };
}

async function describeSelection(): Promise<MainEvent> {
  const sel = figma.currentPage.selection;
  if (sel.length === 0) return { type: 'selection', frame: null, element: null };
  const node = sel[0];
  const screen = findScreen(node);
  if (!screen) return { type: 'selection', frame: null, element: null, hint: 'Select a layer inside a screen (a top-level frame).' };
  const fb = bounds(screen);
  const nb = bounds(node);
  if (!fb || !nb) return { type: 'selection', frame: null, element: null, hint: 'This layer has no visible bounds.' };
  const frame = frameInfo(screen, fb);
  const element: ElementInfo = {
    path: pathFrom(screen, node),
    type: node.type,
    nodeId: node.id,
    box: { x: nb.x - fb.x, y: nb.y - fb.y, width: nb.width, height: nb.height },
    spec: await extractSpec(node as unknown as SpecNode, resolver),
  };
  return {
    type: 'selection',
    frame,
    element,
    hint: sel.length > 1 ? `${sel.length} layers selected — showing the first.` : undefined,
  };
}

let selectionSeq = 0;
async function sendSelection() {
  const seq = ++selectionSeq;
  try {
    const msg = await describeSelection();
    if (seq === selectionSeq) post(msg);
  } catch (e) {
    if (seq === selectionSeq) post({ type: 'selection', frame: null, element: null, hint: `Couldn’t read this layer: ${String(e)}` });
  }
}

// ---------- frame images (cached per frame, never written to the document) ----------

const imageCache = new Map<string, FrameImage>();

async function frameImage(frameId: string): Promise<FrameImage | null> {
  const hit = imageCache.get(frameId);
  if (hit) return hit;
  const node = await figma.getNodeByIdAsync(frameId);
  if (!node || !('exportAsync' in node)) return null;
  const n = node as SceneNode;
  const fb = bounds(n);
  if (!fb) return null;
  const frame = frameInfo(n, fb);
  const scale = Math.min(2, 8000 / Math.max(frame.imageBounds.width, frame.imageBounds.height, 1));
  const bytes = await n.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value: scale } });
  const entry: FrameImage = { frame, bytes, scale };
  imageCache.set(frameId, entry);
  return entry;
}

let changeTimer: ReturnType<typeof setTimeout> | undefined;
function onNodeChange(e: NodeChangeEvent) {
  // Edits invalidate cached screen images. Find the screens touched and tell the UI.
  const screens = new Set<string>();
  for (const c of e.nodeChanges) {
    if (c.type === 'DELETE' || c.node.removed) {
      imageCache.clear();
      continue;
    }
    const s = findScreen(c.node as SceneNode);
    if (s) screens.add(s.id);
  }
  for (const id of screens) {
    imageCache.delete(id);
    post({ type: 'frame-changed', frameId: id });
  }
  clearTimeout(changeTimer);
  changeTimer = setTimeout(sendSelection, 250);
}

let watchedPage: PageNode | null = null;
function watchPage() {
  watchedPage?.off('nodechange', onNodeChange);
  watchedPage = figma.currentPage;
  watchedPage.on('nodechange', onNodeChange);
}

// ---------- window ----------

const win = new WindowManager((w) => post({ type: 'placement', ...w }));

// ---------- rpc ----------

const rpc: { [K in keyof Rpc]: (...args: Parameters<Rpc[K]>) => Promise<ReturnType<Rpc[K]>> | ReturnType<Rpc[K]> } = {
  async hello() {
    setTimeout(sendSelection, 0);
    // The placement message from opening (e.g. "Select a screen first") is shown once.
    const data = { ...initData, window: { ...win.windowState(), message: initData.window.message } };
    initData.window.message = undefined;
    return data;
  },
  kvGet: (key) => figma.clientStorage.getAsync(key),
  kvSet: (key, value) => figma.clientStorage.setAsync(key, value),
  kvDelete: (key) => figma.clientStorage.deleteAsync(key),
  frameImage,
  listSnags: () => store.list(),
  createSnag: (input) => store.create(input, figma.currentUser?.name ?? 'Unknown'),
  updateSnag: (id, patch) => store.update(id, patch),
  deleteSnag: (id) => store.remove(id),
  async selectNode(nodeId) {
    const node = await figma.getNodeByIdAsync(nodeId);
    if (!node || node.type === 'DOCUMENT' || node.type === 'PAGE') throw new Error('That element no longer exists in this file.');
    let page: BaseNode | null = node;
    while (page && page.type !== 'PAGE') page = page.parent;
    if (page && page !== figma.currentPage) await figma.setCurrentPageAsync(page as PageNode);
    figma.currentPage.selection = [node as SceneNode];
    figma.viewport.scrollAndZoomIntoView([node as SceneNode]);
  },
  countSnags: async (mode) => (await backendFor(mode).list()).length,
  async setStorageMode(mode, move) {
    let moved = 0;
    if (mode !== store.backend.mode && move) {
      moved = (await migrateSnags(store.backend, backendFor(mode))).length;
    }
    store = new SnagStore(backendFor(mode));
    await figma.clientStorage.setAsync(settingsKey, { storage: mode });
    initData.storageMode = mode;
    return { moved };
  },
  resize: (width, height, shift) => win.resize(width, height, shift),
  resizeStart: () => win.resizeStart(),
  resizeEnd: () => win.resizeEnd(),
  resetSize: () => win.resetSize(),
  setSnapSide: (open) => win.setSnapSide(open),
  setSnapPanes: (single) => win.setSnapPanes(single),
  setPlacement: (mode) => win.setPlacement(mode),
  setFollow: (on) => win.setFollow(on),
  resnap: () => win.snap(),
  setSnapOffset: (o) => win.setOffset(o),
  openExternal(url) {
    if (!/^https:\/\/(www\.)?figma\.com\//.test(url)) throw new Error('Only figma.com links can be opened.');
    figma.openExternal(url);
  },
  notify: (message, error) => {
    figma.notify(message, { error: !!error });
  },
};

figma.ui.onmessage = async (msg: RpcRequest) => {
  if (!msg || msg.type !== 'rpc') return;
  let reply: RpcReply;
  try {
    const fn = rpc[msg.method] as (...a: unknown[]) => unknown;
    reply = { type: 'rpc-reply', id: msg.id, ok: true, value: await fn(...msg.args) };
  } catch (e) {
    reply = { type: 'rpc-reply', id: msg.id, ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  figma.ui.postMessage(reply);
};

// ---------- start ----------

let initData: InitData;

async function start() {
  const mode = await loadStorageMode();
  store = new SnagStore(backendFor(mode));
  // Defaults decide the placement on open. Migrate v2's Dock button state once.
  const [rawDefaults, legacyDock] = await Promise.all([figma.clientStorage.getAsync(DEFAULTS_KEY), figma.clientStorage.getAsync(LEGACY_DOCK_KEY)]);
  const docked = (legacyDock as { docked?: boolean } | undefined)?.docked;
  const defaults = normalizeDefaults(rawDefaults, { docked });
  if (legacyDock !== undefined) {
    if (rawDefaults && typeof rawDefaults === 'object') await figma.clientStorage.setAsync(DEFAULTS_KEY, defaults);
    const legacyFloat = (legacyDock as { float?: unknown } | undefined)?.float;
    if (docked && legacyFloat) await figma.clientStorage.setAsync('ui-placement', { mode: 'dock', float: legacyFloat });
    await figma.clientStorage.deleteAsync(LEGACY_DOCK_KEY);
  }
  win.offset = defaults.snapOffset;
  // Snap's compare view decides the panes; the UI corrects it if there's no build screenshot.
  win.panes = defaults.compareModes.snap === 'side' ? 2 : 1;
  const ui = await win.load();
  figma.showUI(__html__, { ...ui, themeColors: true, title: 'Figma Snag' });
  const windowState = win.open(resolveOpenPlacement(defaults.placementOnOpen, defaults.lastPlacement));
  initData = {
    fileKey, storageKey, fileName: figma.root.name, userName: figma.currentUser?.name ?? 'Unknown', storageMode: mode,
    window: windowState,
  };
  watchPage();
  figma.on('currentpagechange', () => {
    watchPage();
    sendSelection();
  });
  figma.on('selectionchange', () => {
    sendSelection();
    win.onSelection();
  });
}

start();
