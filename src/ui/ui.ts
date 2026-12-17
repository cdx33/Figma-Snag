import { layoutFor } from '../shared/layout';
import { renderActionBar } from './actionBar';
import { acceptScreenshotFile, cancelPick, fitWidth, isPicking, nudge, renderCompare, syncCompareData, toggleMode, toggleStatusBar, zoomShot } from './compare';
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
import { renderSnapView, stopTuning } from './snapView';
import { openSnagForm } from './snagForm';
import { reloadSnags, renderSnags } from './snags';
import { changed, state, subscribe } from './state';

const app = document.getElementById('app')!;
const top = h('div', { class: 'top' });
const content = h('main', { class: 'content' });
const colMain = h('div', { class: 'col col-main' });
const colSide = h('div', { class: 'col col-side' });
let bar: HTMLElement | null = null;
app.append(top, content);

const addSnag = () => openSnagForm({ kind: 'new' }, () => reloadSnags());

function render() {
  ensureChildren(top, [renderHeader(), ...(state.view === 'main' ? [renderElementBar()] : [])]);
  if (!state.init) {
    ensureChildren(content, [h('div', { class: 'empty' }, 'Loading…')]);
    return;
  }
  document.body.classList.toggle('wide', state.wide);
  const snap = state.init.window.mode === 'snap' && !!state.init.window.view;
  document.body.classList.toggle('snap', snap);
  if (snap) {
    // Snap to screen: only the slim toolbar and the two panes.
    ensureChildren(top, []);
    ensureChildren(content, [renderSnapView(addSnag)]);
    bar?.remove();
    return;
  }
  if (state.view === 'settings') {
    ensureChildren(colMain, [renderSettings()]);
    ensureChildren(content, [colMain]);
    bar?.remove();
    return;
  }
  if (state.wide) {
    ensureChildren(colMain, [renderCompare()]);
    ensureChildren(colSide, [state.tab === 'compare' ? renderSidePanel() : renderSnags()]);
    ensureChildren(content, [colMain, colSide]);
  } else {
    ensureChildren(colMain, [state.tab === 'compare' ? renderCompare() : renderSnags()]);
    ensureChildren(content, [colMain]);
  }
  bar = renderActionBar(addSnag);
  if (bar.parentNode !== app) app.append(bar);
}
subscribe(render);

// Responsive: ≥ 640 px puts the preview left and details right.
let compactHeader = window.innerWidth < 400;
new ResizeObserver(() => {
  const wide = layoutFor(window.innerWidth) === 'split';
  const compact = window.innerWidth < 400; // placement control collapses into a menu
  if (wide !== state.wide || compact !== compactHeader) {
    state.wide = wide;
    compactHeader = compact;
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
  if (isTyping(e) || sheetOpen() || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === '?') {
    e.preventDefault();
    toggleShortcuts(document.querySelector('.help-btn') as HTMLElement | undefined);
    return;
  }
  // Window placement works from any view: S = Snap ↔ Float, Shift+D = Dock ↔ Float.
  if (e.key === 'D' && e.shiftKey) {
    e.preventDefault();
    toggleDock();
    return;
  }
  if (e.key.toLowerCase() === 's' && !e.shiftKey) {
    e.preventDefault();
    toggleSnap();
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

// Resize grip, bottom-right (the window itself is resized by the main thread).
const grip = h('div', { class: 'grip', title: 'Drag to resize', 'aria-hidden': 'true' });
document.body.append(grip);
grip.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  grip.setPointerCapture(e.pointerId);
  grip.classList.add('active');
  const startX = e.clientX, startY = e.clientY, w = window.innerWidth, hgt = window.innerHeight;
  let raf = 0;
  const move = (ev: PointerEvent) => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => call('resize', w + ev.clientX - startX, hgt + ev.clientY - startY));
  };
  const up = () => {
    grip.classList.remove('active');
    grip.removeEventListener('pointermove', move);
    grip.removeEventListener('pointerup', up);
  };
  grip.addEventListener('pointermove', move);
  grip.addEventListener('pointerup', up);
});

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
  changed();
  if (openMessage) toast(openMessage, true);
}
boot();
