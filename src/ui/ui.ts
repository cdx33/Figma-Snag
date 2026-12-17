import { cancelPick, fitWidth, isPicking, nudge, renderCompare, setMode, syncCompareData, toggleStatusBar, zoomShot, acceptScreenshotFile } from './compare';
import { clear, h, isTyping, sheetOpen } from './dom';
import { call, onMainEvent } from './rpc';
import { renderSettings } from './settings';
import { openSnagForm } from './snagForm';
import { reloadSnags, renderSnags } from './snags';
import { changed, state, subscribe, type Tab } from './state';

const app = document.getElementById('app')!;
const tabsEl = h('div', { class: 'tabs', role: 'tablist' });
const body = h('div', { style: 'flex:1;display:flex;flex-direction:column;min-height:0' });
app.append(tabsEl, body);

const addSnag = () => openSnagForm({ kind: 'new' }, () => reloadSnags());

function render() {
  const open = state.snags.filter((s) => s.status === 'open').length;
  const tabs: [Tab, string, string | null][] = [
    ['compare', 'Compare', null],
    ['snags', 'Snags', open ? String(open) : null],
    ['settings', 'Settings', null],
  ];
  clear(tabsEl, tabs.map(([t, label, count]) => h('button', {
    class: state.tab === t ? 'tab on' : 'tab', role: 'tab', 'aria-selected': String(state.tab === t),
    onclick: () => { state.tab = t; changed(); },
  }, label, count ? h('span', { class: 'count', title: 'Open snags' }, count) : null)));
  if (!state.init) {
    clear(body, h('div', { class: 'empty' }, 'Loading…'));
    return;
  }
  const panel = state.tab === 'compare' ? renderCompare(addSnag) : state.tab === 'snags' ? renderSnags() : renderSettings();
  if (body.firstChild !== panel) clear(body, panel);
}
subscribe(render);

onMainEvent((e) => {
  if (e.type === 'selection') {
    state.frame = e.frame;
    state.element = e.element;
    state.hint = e.hint;
    if (!e.frame) {
      state.shot = null;
    }
    syncCompareData();
    changed();
  } else if (e.type === 'frame-changed' && state.frame?.id === e.frameId) {
    syncCompareData(true);
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && isPicking()) {
    cancelPick();
    return;
  }
  if (state.tab !== 'compare' || isTyping(e) || sheetOpen() || e.metaKey || e.ctrlKey || e.altKey) return;
  const step = e.shiftKey ? 10 : 1;
  const keys: Record<string, () => void> = {
    ArrowLeft: () => nudge(-step, 0),
    ArrowRight: () => nudge(step, 0),
    ArrowUp: () => nudge(0, -step),
    ArrowDown: () => nudge(0, step),
    '+': () => zoomShot(0.005),
    '=': () => zoomShot(0.005),
    '-': () => zoomShot(-0.005),
    f: fitWidth,
    s: toggleStatusBar,
    '1': () => setMode('side'),
    '2': () => setMode('overlay'),
    '3': () => setMode('diff'),
    n: () => state.element && addSnag(),
  };
  const fn = keys[e.key] ?? keys[e.key.toLowerCase()];
  if (!fn) return;
  const needsShot = e.key.startsWith('Arrow') || ['+', '=', '-', 'f', 's'].includes(e.key.toLowerCase());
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
  acceptScreenshotFile(file);
});

// Resize grip (the plugin window is resized by the main thread).
const grip = h('div', { class: 'grip', title: 'Drag to resize' });
document.body.append(grip);
grip.addEventListener('pointerdown', (e) => {
  grip.setPointerCapture(e.pointerId);
  const startX = e.clientX, startY = e.clientY, w = window.innerWidth, hgt = window.innerHeight;
  let raf = 0;
  const move = (ev: PointerEvent) => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => call('resize', w + ev.clientX - startX, hgt + ev.clientY - startY));
  };
  const up = () => {
    grip.removeEventListener('pointermove', move);
    grip.removeEventListener('pointerup', up);
  };
  grip.addEventListener('pointermove', move);
  grip.addEventListener('pointerup', up);
});

async function boot() {
  render();
  state.init = await call('hello');
  const [token, snags] = await Promise.all([call('kvGet', 'token'), call('listSnags')]);
  state.hasToken = !!token;
  state.snags = snags;
  changed();
}
boot();
