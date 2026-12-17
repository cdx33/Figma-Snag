import { layoutFor, regionsFor } from '../shared/layout';
import { acceptScreenshotFile, cancelPick, effectiveMode, fitWidth, isPicking, nudge, renderCompare, syncCompareData, toggleMode, toggleStatusBar, undoAlign, zoomShot } from './compare';
import { getToken } from './comments';
import { ensureChildren, h, isTyping, sheetOpen, toast } from './dom';
import { renderElementBar } from './elementBar';
import { openSettings, renderHeader } from './header';
import { loadDefaults } from './prefs';
import { call, onMainEvent } from './rpc';
import { renderSettings } from './settings';
import { closeShortcuts, toggleShortcuts } from './shortcuts';
import { applyWindowState, toggleDock, toggleSnap } from './placementUi';
import { renderSidePanel } from './sidePanel';
import { installResizeHandles } from './resize';
import { afterRenderSnap, renderSnapView, stopTuning } from './snapView';
import { placePopovers } from './layer';
import { openSnagForm } from './snagForm';
import { reloadSnags, renderSnags } from './snags';
import { changed, state, subscribe } from './state';

const app = document.getElementById('app')!;
const top = h('div', { class: 'top' });
const content = h('main', { class: 'content' });
const colMain = h('div', { class: 'col col-main' });
const colSide = h('div', { class: 'col col-side' });
app.append(top, content);

const addSnag = () => openSnagForm({ kind: 'new' }, () => reloadSnags());

/** Tells the main thread whether the Snap column is wanted (so Snap can widen the window). */
let sideSent = false;
function syncSnapSide() {
  const want = state.view === 'settings' || state.tab === 'snags';
  if (want === sideSent || !state.init) return;
  sideSent = want;
  call('setSnapSide', want).then(applyWindowState).catch(() => {});
}

/** Tells the main thread whether Snap needs the build pane (Side by side) or not (Overlay / Difference). */
let panesSent: boolean | undefined;
let defaultsLoaded = false;
function syncSnapPanes() {
  if (!state.init || !defaultsLoaded) return;
  const mode = state.init.window.mode === 'snap' ? effectiveMode() : state.defaults.compareModes.snap;
  const single = mode !== 'side';
  if (single === panesSent) return;
  panesSent = single;
  call('setSnapPanes', single).then(applyWindowState).catch(() => {});
}

function render() {
  renderInner();
  afterRenderSnap();
  placePopovers();
}

function renderInner() {
  const header = renderHeader(addSnag);
  if (!state.init) {
    ensureChildren(top, [header]);
    ensureChildren(content, [h('div', { class: 'empty' }, 'Loading…')]);
    return;
  }
  syncSnapSide();
  syncSnapPanes();
  const w = state.init.window;
  const snap = w.mode === 'snap' && !!w.view;
  const r = regionsFor({ mode: snap ? 'snap' : w.mode === 'snap' ? 'float' : w.mode, tab: state.tab, view: state.view, wide: state.wide });
  document.body.classList.toggle('wide', state.wide && !snap);
  document.body.classList.toggle('snap', snap);
  ensureChildren(top, r.elementBar && !snap ? [header, renderElementBar()] : [header]);

  if (r.main === 'snap-panes') {
    const sideContent = r.side === 'none' ? null
      : [renderElementBar(), r.side === 'settings' ? renderSettings() : renderSnags()];
    ensureChildren(content, [renderSnapView(sideContent)]);
    return;
  }
  const main = r.main === 'settings' ? renderSettings() : r.main === 'snags' ? renderSnags() : renderCompare();
  ensureChildren(colMain, [main]);
  if (r.side === 'none') {
    ensureChildren(content, [colMain]);
  } else {
    ensureChildren(colSide, [r.side === 'spec' ? renderSidePanel() : renderSnags()]);
    ensureChildren(content, [colMain, colSide]);
  }
}
subscribe(render);

// Responsive: ≥ 640 px puts the preview left and details right.
// Any width change re-renders: the header checks whether the full placement control fits.
let lastWidth = window.innerWidth;
new ResizeObserver(() => {
  const wide = layoutFor(window.innerWidth) === 'split';
  if (wide !== state.wide || window.innerWidth !== lastWidth) {
    state.wide = wide;
    lastWidth = window.innerWidth;
    changed();
  }
}).observe(document.body);

onMainEvent((e) => {
  if (e.type === 'selection') {
    state.frame = e.frame;
    state.element = e.element;
    state.hint = e.hint;
    if (!e.frame) state.shot = null;
    syncCompareData();
    changed();
  } else if (e.type === 'frame-changed' && state.frame?.id === e.frameId) {
    syncCompareData(true);
  } else if (e.type === 'placement') {
    const { type: _t, ...w } = e;
    applyWindowState(w);
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (isPicking()) return cancelPick();
    if (closeShortcuts()) return;
    if (stopTuning()) return;
    if (!sheetOpen() && state.view === 'settings') return openSettings(false);
    return;
  }
  // ⌘Z / Ctrl+Z: undo the last alignment change (text fields keep their own undo).
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z') {
    if (isTyping(e)) return;
    e.preventDefault();
    if (undoAlign()) toast('Alignment undone');
    else toast('Nothing to undo');
    return;
  }
  if (isTyping(e) || sheetOpen() || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === '?') {
    e.preventDefault();
    toggleShortcuts(document.querySelector('.help-btn') as HTMLElement | undefined);
    return;
  }
  // Window placement works from any view: S = Snap ↔ Float (or re-snap after a resize), Shift+D = Dock ↔ Float.
  if (e.key === 'D' && e.shiftKey) {
    e.preventDefault();
    toggleDock();
    return;
  }
  if (e.key.toLowerCase() === 's' && !e.shiftKey) {
    e.preventDefault();
    const w = state.init?.window;
    if (w?.mode === 'snap' && w.view?.resized) call('resnap').then(applyWindowState);
    else toggleSnap();
    return;
  }
  if (state.view !== 'main') return;
  const step = e.shiftKey ? 10 : 1;
  const snapMode = state.init?.window.mode === 'snap';
  const compareVisible = state.wide || state.tab === 'compare' || snapMode;
  const keys: Record<string, () => void> = {
    n: () => state.element && addSnag(),
    d: () => toggleMode('diff'),
    o: () => toggleMode('overlay'),
    ArrowLeft: () => nudge(-step, 0),
    ArrowRight: () => nudge(step, 0),
    ArrowUp: () => nudge(0, -step),
    ArrowDown: () => nudge(0, step),
    '+': () => zoomShot(0.005),
    '=': () => zoomShot(0.005),
    '-': () => zoomShot(-0.005),
    f: fitWidth,
    b: toggleStatusBar,
  };
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const fn = keys[k];
  if (!fn) return;
  if (k !== 'n' && !compareVisible) return;
  const needsShot = k.startsWith('Arrow') || ['+', '=', '-', 'f', 'b'].includes(k);
  if (needsShot && !state.shot) return;
  e.preventDefault();
  fn();
});

document.addEventListener('paste', (e) => {
  if (isTyping(e) || sheetOpen()) return;
  const item = [...(e.clipboardData?.items ?? [])].find((i) => i.kind === 'file' && i.type.startsWith('image/'));
  const file = item?.getAsFile();
  if (!file) return;
  e.preventDefault();
  state.tab = 'compare';
  state.view = 'main';
  acceptScreenshotFile(file);
});

installResizeHandles();

async function boot() {
  state.wide = layoutFor(window.innerWidth) === 'split';
  render();
  state.init = await call('hello');
  const openMessage = state.init.window.message;
  state.init.window.message = undefined;
  const [token, snags, defaults] = await Promise.all([getToken(), call('listSnags'), loadDefaults()]);
  state.hasToken = !!token;
  state.snags = snags;
  state.defaults = defaults;
  state.mode = defaults.compareModes[state.init.window.mode];
  defaultsLoaded = true;
  changed();
  if (openMessage) toast(openMessage, true);
}
boot();
