import { clampSize, DEFAULT_SIZE, dockRect, isInside } from '../shared/layout';
import type { ElementInfo, FrameImage, FrameInfo, InitData, MainEvent, Rpc, RpcReply, RpcRequest } from '../shared/messages';
import { extractSpec, type NameResolver, type SpecNode } from '../shared/spec';
import { FileBackend, LocalBackend, SnagStore, fileHasSnags, migrateSnags, resolveStorageMode, type SnagBackend } from '../shared/store';
import { findScreen, pathFrom } from '../shared/tree';
import type { StorageMode } from '../shared/types';

const SIZE_KEY = 'ui-size';
const POS_KEY = 'ui-pos';
const DOCK_KEY = 'ui-dock'; // { docked: true, float: { width, height, pos? } } while docked

type Size = { width: number; height: number };
type Pos = { x: number; y: number };
interface DockState {
  docked: boolean;
  float?: Size & { pos?: Pos };
}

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

// ---------- window: size, position, dock ----------

let currentSize: Size = DEFAULT_SIZE;
let dockState: DockState = { docked: false };

const canReposition = () => typeof figma.ui.reposition === 'function';

function readPos(): Pos | undefined {
  try {
    return typeof figma.ui.getPosition === 'function' ? figma.ui.getPosition().canvasSpace : undefined;
  } catch {
    return undefined;
  }
}

/** Tall window at the right edge of the visible canvas. Returns false if it couldn't move. */
function applyDock(): boolean {
  const r = dockRect(figma.viewport.bounds, figma.viewport.zoom);
  figma.ui.resize(r.width, r.height);
  currentSize = { width: r.width, height: r.height };
  if (!canReposition()) return false;
  try {
    figma.ui.reposition(r.x, r.y);
    return true;
  } catch {
    return false;
  }
}

/** There is no "window moved" event, so check the position every few seconds. */
let lastPos = '';
function watchPosition() {
  if (typeof figma.ui.getPosition !== 'function') return;
  setInterval(() => {
    const p = readPos();
    if (!p || dockState.docked) return;
    const sig = `${Math.round(p.x)},${Math.round(p.y)}`;
    if (sig === lastPos) return;
    lastPos = sig;
    figma.clientStorage.setAsync(POS_KEY, { x: p.x, y: p.y });
  }, 3000);
}

// ---------- rpc ----------

const rpc: { [K in keyof Rpc]: (...args: Parameters<Rpc[K]>) => Promise<ReturnType<Rpc[K]>> | ReturnType<Rpc[K]> } = {
  async hello() {
    setTimeout(sendSelection, 0);
    return initData;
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
  resize(width, height) {
    const size = clampSize(width, height);
    figma.ui.resize(size.width, size.height);
    currentSize = size;
    figma.clientStorage.setAsync(SIZE_KEY, size);
  },
  async dock() {
    if (!dockState.docked) {
      dockState = { docked: true, float: { ...currentSize, pos: readPos() } };
    }
    const repositioned = applyDock();
    await figma.clientStorage.setAsync(DOCK_KEY, dockState);
    initData.window.docked = true;
    return { repositioned };
  },
  async float() {
    const f = dockState.float;
    dockState = { docked: false };
    const size = clampSize(f?.width ?? DEFAULT_SIZE.width, f?.height ?? DEFAULT_SIZE.height);
    figma.ui.resize(size.width, size.height);
    currentSize = size;
    if (f?.pos && canReposition()) figma.ui.reposition(f.pos.x, f.pos.y);
    initData.window.docked = false;
    await figma.clientStorage.setAsync(DOCK_KEY, dockState);
    await figma.clientStorage.setAsync(SIZE_KEY, size);
  },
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
  const [savedSize, savedPos, savedDock] = await Promise.all([
    figma.clientStorage.getAsync(SIZE_KEY) as Promise<Size | undefined>,
    figma.clientStorage.getAsync(POS_KEY) as Promise<Pos | undefined>,
    figma.clientStorage.getAsync(DOCK_KEY) as Promise<DockState | undefined>,
  ]);
  dockState = savedDock?.docked ? savedDock : { docked: false };
  currentSize = clampSize(savedSize?.width ?? DEFAULT_SIZE.width, savedSize?.height ?? DEFAULT_SIZE.height);
  initData = {
    fileKey, storageKey, fileName: figma.root.name, userName: figma.currentUser?.name ?? 'Unknown', storageMode: mode,
    window: { docked: dockState.docked, canReposition: canReposition() },
  };
  const position = savedPos && isInside(savedPos, figma.viewport.bounds) ? savedPos : undefined;
  figma.showUI(__html__, { width: currentSize.width, height: currentSize.height, position, themeColors: true, title: 'Figma Snag' });
  if (dockState.docked) applyDock();
  watchPosition();
  watchPage();
  figma.on('currentpagechange', () => {
    watchPage();
    sendSelection();
  });
  figma.on('selectionchange', sendSelection);
}

start();
