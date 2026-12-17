import { clampSize, DEFAULT_SIZE, dockRect, isInside, type Rect } from '../shared/layout';
import type { WindowState } from '../shared/messages';
import {
  afterSnapFailure, besideRect, CHROME_DEFAULT, fitSnapView, isPrecise, SNAP_MESSAGES, snapLayout, switchPlacement,
  type Geometry, type Offset, type Placement, type PlacementState, type SnapView,
} from '../shared/placement';
import { forget, keepInside, loadSizes, minSizeFor, remember, type SizeMemory } from '../shared/resize';
import { findScreen } from '../shared/tree';

const LEGACY_SIZE_KEY = 'ui-size'; // v2: Float size only
const SIZES_KEY = 'ui-sizes'; // SizeMemory: Float and Dock sizes
const POS_KEY = 'ui-pos';
/** Follow: how often the canvas view is checked, and how long it must be still before a re-snap (ms). */
const TICK_MS = 100;
const FOLLOW_DEBOUNCE_MS = 250;
const PLACEMENT_KEY = 'ui-placement'; // PlacementState: mode + saved Float geometry

type Pos = { x: number; y: number };
type Post = (state: WindowState) => void;

const canReposition = () => typeof figma.ui.reposition === 'function';
const canReadPosition = () => typeof figma.ui.getPosition === 'function';

function readPos(): { canvas: Pos; window: Pos } | undefined {
  if (!canReadPosition()) return undefined;
  try {
    const p = figma.ui.getPosition();
    return { canvas: p.canvasSpace, window: p.windowSpace };
  } catch {
    return undefined;
  }
}

function moveTo(p: Pos): boolean {
  if (!canReposition()) return false;
  try {
    figma.ui.reposition(p.x, p.y);
    return true;
  } catch {
    return false;
  }
}

/** The selected layer's screen frame, in canvas units. */
function selectedScreen(): (Rect & { id: string }) | null {
  const node = figma.currentPage.selection[0];
  if (!node) return null;
  const screen = findScreen(node);
  const b = screen && 'absoluteBoundingBox' in screen ? screen.absoluteBoundingBox : null;
  return screen && b ? { id: screen.id, x: b.x, y: b.y, width: b.width, height: b.height } : null;
}

const viewportSig = () => {
  const b = figma.viewport.bounds;
  return `${b.x.toFixed(2)},${b.y.toFixed(2)},${b.width.toFixed(2)},${b.height.toFixed(2)},${figma.viewport.zoom.toFixed(4)}`;
};

/**
 * Owns the plugin window: Float (normal, resizable), Dock right, Snap to screen.
 * All positions are canvas-space (what reposition/getPosition use).
 */
export class WindowManager {
  state: PlacementState = { mode: 'float' };
  size = { ...DEFAULT_SIZE };
  follow = true;
  offset: Offset = { dx: 0, dy: 0 };
  view?: SnapView;
  /** Sizes the user dragged Float and Dock to. Snap always sizes itself to the frame. */
  sizes: SizeMemory = {};
  /** Follow was on when the user resized the snapped window: turn it back on at the next snap. */
  private resumeFollow = false;
  /** Snap: 2 = design + build pane (Side by side), 1 = design pane only (Overlay / Difference). */
  panes: 1 | 2 = 2;
  /** Snap: Snags/Settings column open. */
  private side = false;
  private snappedFrame = '';
  /** windowSpace position right after we placed the window; a change means the user moved it. */
  private expectedWindow?: Pos;
  private lastVp = '';
  private vpChangedAt = 0;
  private pending = false;
  private lastSavedPos = '';
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(private post: Post) {}

  windowState(message?: string): WindowState {
    return { mode: this.state.mode, follow: this.follow, canReposition: canReposition(), view: this.state.mode === 'snap' ? this.view : undefined, message };
  }

  private geometry(): Geometry {
    return { ...this.size, pos: readPos()?.canvas };
  }

  /** Reads saved size/position/placement; returns showUI options. */
  async load(): Promise<{ width: number; height: number; position?: Pos }> {
    const [sizes, legacy, pos, placement] = await Promise.all([
      figma.clientStorage.getAsync(SIZES_KEY),
      figma.clientStorage.getAsync(LEGACY_SIZE_KEY),
      figma.clientStorage.getAsync(POS_KEY) as Promise<Pos | undefined>,
      figma.clientStorage.getAsync(PLACEMENT_KEY) as Promise<PlacementState | undefined>,
    ]);
    this.sizes = loadSizes(sizes, legacy);
    if (legacy !== undefined) {
      await figma.clientStorage.setAsync(SIZES_KEY, this.sizes);
      await figma.clientStorage.deleteAsync(LEGACY_SIZE_KEY);
    }
    const size = this.sizes.float;
    // The window always opens in Float geometry; open() applies Dock/Snap afterwards.
    const f = placement?.mode !== 'float' && placement?.float ? placement.float : undefined;
    this.size = clampSize(f?.width ?? size?.width ?? DEFAULT_SIZE.width, f?.height ?? size?.height ?? DEFAULT_SIZE.height);
    const p = f?.pos ?? pos;
    return { ...this.size, position: p && isInside(p, figma.viewport.bounds) ? p : undefined };
  }

  /** Applies the placement chosen for "on open"; Snap without a selection stays Float. */
  open(mode: Placement): WindowState {
    const r = mode === 'float' ? this.windowState() : this.setPlacement(mode);
    this.startPolling();
    return r;
  }

  private async persist() {
    await figma.clientStorage.setAsync(PLACEMENT_KEY, this.state);
  }

  private saveSizes() {
    figma.clientStorage.setAsync(SIZES_KEY, this.sizes);
  }

  /** Where the window was when the current drag started (canvas), and the Snap panes then. */
  private drag?: { pos?: Pos; view?: SnapView };

  resizeStart() {
    this.drag = { pos: readPos()?.canvas, view: this.view ? { ...this.view } : undefined };
  }

  resizeEnd() {
    this.drag = undefined;
  }

  /**
   * Resize from the handles. `shift` = how far the left/top edge moved since resizeStart
   * (px): the window is resized and moved in the same tick.
   *
   * Figma keeps plugin windows inside the canvas. A window against the right (or bottom)
   * edge therefore can't grow that way: the growth is capped or hidden under the side
   * panel. So the window is shifted left/up to stay inside the canvas.
   *
   * Float / Dock: the size is remembered. Snap: both panes are zoomed to fit the new size
   * ("Resized") and Follow turns off; the next snap sizes the window to the frame again.
   */
  resize(width: number, height: number, shift: { x: number; y: number } = { x: 0, y: 0 }): WindowState & { origin?: Pos } {
    const mode = this.state.mode;
    const min = minSizeFor(mode);
    const c = (v: number, lo: number) => Math.round(Math.min(4000, Math.max(lo, Number.isFinite(v) ? v : lo)));
    const s = { width: c(width, min.width), height: c(height, min.height) };
    const sh = { x: Number.isFinite(shift.x) ? shift.x : 0, y: Number.isFinite(shift.y) ? shift.y : 0 };
    const z = figma.viewport.zoom > 0 ? figma.viewport.zoom : 1;
    const vp = figma.viewport.bounds;
    const base = this.drag?.pos ?? readPos()?.canvas;
    const baseView = this.drag?.view ?? this.view;

    let origin: Pos | undefined;
    if (base) {
      const pos = keepInside({ x: base.x + sh.x / z, y: base.y + sh.y / z }, s, vp, z, CHROME_DEFAULT);
      const cur = readPos()?.canvas ?? base;
      const moved = Math.abs(cur.x - pos.x) * z > 0.5 || Math.abs(cur.y - pos.y) * z > 0.5;
      // Growing towards the top-left: move first, so Figma never sees the window poke out
      // of the canvas (it would cap the size). Shrinking: resize first, then move.
      const growsLeftUp = pos.x < cur.x || pos.y < cur.y;
      if (moved && growsLeftUp) moveTo(pos);
      figma.ui.resize(s.width, s.height);
      if (moved && !growsLeftUp) moveTo(pos);
      origin = { x: Math.round((pos.x - base.x) * z), y: Math.round((pos.y - base.y) * z) };
    } else {
      figma.ui.resize(s.width, s.height);
    }
    this.size = s;

    if (mode === 'snap' && baseView) {
      if (!this.view?.resized) this.resumeFollow = this.follow; // first resize call since the snap
      this.view = fitSnapView(baseView, s);
      this.follow = false;
      this.pending = false;
    } else {
      this.sizes = remember(this.sizes, mode, s);
      this.saveSizes();
    }
    if (mode !== 'float') this.expectedWindow = readPos()?.window;
    return { ...this.windowState(), origin };
  }

  /** Double-click on the grip: Snap re-snaps; Float / Dock go back to their default size. */
  resetSize(): WindowState {
    const mode = this.state.mode;
    if (mode === 'snap') return this.snap();
    this.sizes = forget(this.sizes, mode);
    this.saveSizes();
    if (mode === 'dock') return this.dock();
    const s = clampSize(DEFAULT_SIZE.width, DEFAULT_SIZE.height);
    figma.ui.resize(s.width, s.height);
    this.size = s;
    return this.windowState();
  }

  setSnapSide(open: boolean): WindowState {
    if (this.side === open) return this.windowState();
    this.side = open;
    if (this.state.mode !== 'snap' || !this.frameRect) return this.windowState();
    if (this.view?.resized) {
      // Keep the user's size: just re-fit the panes around the column.
      this.view = fitSnapView({ ...this.view, side: open ? 'beside' : 'none' }, this.size);
      return this.windowState();
    }
    return this.snap(false, this.frameRect);
  }

  setSnapPanes(single: boolean): WindowState {
    const panes = single ? 1 : 2;
    if (this.panes === panes) return this.windowState();
    this.panes = panes;
    if (this.state.mode !== 'snap' || !this.frameRect) return this.windowState();
    if (this.view?.resized) {
      // Keep the user's size: re-fit one pane / two panes into it.
      this.view = fitSnapView({ ...this.view, panes }, this.size);
      return this.windowState();
    }
    return this.snap(false, this.frameRect);
  }

  /** Dock right: remembered width (and height, when set and it fits), full height otherwise. */
  private dock(): WindowState {
    const mem = this.sizes.dock;
    const r = dockRect(figma.viewport.bounds, figma.viewport.zoom, mem?.width);
    const h = mem ? Math.min(mem.height, r.height) : r.height;
    const s = clampSize(r.width, h);
    figma.ui.resize(s.width, s.height);
    this.size = s;
    const message = moveTo(r) ? undefined : 'Resized to full height. This Figma version can’t move plugin windows — drag it to the right edge.';
    return this.windowState(message);
  }

  setPlacement(mode: Placement): WindowState {
    if (mode === 'snap') return this.snap(true);
    this.verifySeq++;
    const { state, restore } = switchPlacement(this.state, mode, this.geometry());
    this.state = state;
    this.view = undefined;
    let result = this.windowState();
    if (mode === 'float') {
      // The saved Float geometry wins; a size dragged in Float since then is in sizes.float.
      if (restore) this.applyGeometry({ ...restore, ...(this.sizes.float ?? {}) });
    } else {
      result = this.dock();
    }
    this.persist();
    return result;
  }

  private applyGeometry(g: Geometry) {
    const s = clampSize(g.width, g.height);
    figma.ui.resize(s.width, s.height);
    this.size = s;
    if (g.pos) moveTo(g.pos);
  }

  private fail(reason: keyof typeof SNAP_MESSAGES, frame?: Rect): WindowState {
    const { state, restore } = afterSnapFailure(this.state, this.geometry());
    this.state = state;
    this.view = undefined;
    if (restore) this.applyGeometry(restore);
    if (frame && reason === 'imprecise') {
      moveTo(besideRect(frame, figma.viewport.bounds, figma.viewport.zoom, this.size));
    }
    this.persist();
    return this.windowState(SNAP_MESSAGES[reason]);
  }

  /** Snap the window over the selected screen. `entering` = switching into Snap now. */
  snap(entering = false, only?: Rect & { id: string }): WindowState {
    const frame = only ?? selectedScreen() ?? (this.snappedFrame && !entering ? this.lastFrame() : null);
    if (!frame) return entering || this.state.mode !== 'snap' ? this.fail('no-selection') : this.windowState(SNAP_MESSAGES['no-selection']);
    if (!canReposition()) return this.fail('no-reposition');
    const layout = snapLayout({ frame, viewport: figma.viewport.bounds, zoom: figma.viewport.zoom, offset: this.offset,
      side: this.side,
      panes: this.panes,
    });
    if (!layout.ok) {
      if (this.state.mode === 'snap' && !entering) return this.windowState(SNAP_MESSAGES[layout.reason]); // keep the last snap while following
      return this.fail(layout.reason);
    }
    if (this.state.mode !== 'snap') this.state = switchPlacement(this.state, 'snap', this.geometry()).state;
    figma.ui.resize(layout.window.width, layout.window.height);
    this.size = { width: layout.window.width, height: layout.window.height };
    moveTo(layout.window);
    if (this.view?.resized && this.resumeFollow) this.follow = true; // aligned again: Follow as before the resize
    this.resumeFollow = false;
    this.view = layout.view;
    this.snappedFrame = frame.id;
    this.frameRect = frame;
    this.expectedWindow = undefined; // set once the position is verified
    this.lastVp = viewportSig();
    this.pending = false;
    // getPosition() may lag behind reposition(), so check a moment later. If the window
    // didn't land where asked (e.g. Figma kept it inside the app window), fall back.
    const seq = ++this.verifySeq;
    const vpAtSnap = this.lastVp;
    setTimeout(() => this.verify(seq, layout.window, frame, vpAtSnap), 150);
    this.persist();
    return this.windowState();
  }

  private verifySeq = 0;
  private verify(seq: number, requested: Rect, frame: Rect, vpAtSnap: string) {
    if (seq !== this.verifySeq || this.state.mode !== 'snap') return;
    // Panned or zoomed since: the window kept its screen spot, so its canvas position moved
    // and can't be compared. Follow re-snaps (and checks that snap) once the view is still.
    if (viewportSig() !== vpAtSnap) return;
    const actual = readPos();
    if (!actual) return; // can't read positions: trust reposition
    if (!isPrecise(requested, actual.canvas, figma.viewport.zoom)) {
      this.post(this.fail('imprecise', frame));
      return;
    }
    this.expectedWindow = actual.window;
  }

  private frameRect?: Rect & { id: string };
  private lastFrame() {
    return this.frameRect ?? null;
  }

  setFollow(on: boolean): WindowState {
    this.follow = on;
    this.resumeFollow = false;
    if (on && this.state.mode === 'snap') return this.snap();
    return this.windowState();
  }

  setOffset(o: Offset): WindowState {
    this.offset = { dx: o.dx, dy: o.dy };
    return this.state.mode === 'snap' ? this.snap() : this.windowState();
  }

  /** Selection changed: follow the newly selected screen. */
  onSelection() {
    if (this.state.mode !== 'snap' || !this.follow) return;
    const f = selectedScreen();
    if (f && f.id !== this.snappedFrame) this.post(this.snap());
  }

  /**
   * One timer for everything there is no event for:
   * - Float: remember the position after the user drags the window.
   * - Snap + Follow: re-snap once the canvas view (pan or zoom) has been still for
   *   ≥ 250 ms (checked every 100 ms), so zooming in grows the window and zooming out
   *   shrinks it; stop following if the user drags the window.
   */
  private startPolling() {
    if (this.timer || !canReadPosition()) return;
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  private tick() {
    const pos = readPos();
    if (this.state.mode === 'float') {
      if (!pos) return;
      const sig = `${Math.round(pos.canvas.x)},${Math.round(pos.canvas.y)}`;
      if (sig !== this.lastSavedPos) {
        this.lastSavedPos = sig;
        figma.clientStorage.setAsync(POS_KEY, pos.canvas);
      }
      return;
    }
    if (this.state.mode !== 'snap' || !this.follow) return;
    const vp = viewportSig();
    const now = Date.now();
    if (vp !== this.lastVp) {
      this.lastVp = vp;
      this.vpChangedAt = now;
      this.pending = true;
      return;
    }
    // The view is still. Panning/zooming doesn't change windowSpace, so a change there is a manual move.
    if (pos && this.expectedWindow && (Math.abs(pos.window.x - this.expectedWindow.x) > 2 || Math.abs(pos.window.y - this.expectedWindow.y) > 2)) {
      this.follow = false;
      this.pending = false;
      this.post(this.windowState('Follow paused — you moved the window. Turn Follow on or Re-snap to align again.'));
      return;
    }
    if (this.pending && now - this.vpChangedAt >= FOLLOW_DEBOUNCE_MS) {
      this.pending = false;
      this.post(this.snap());
    }
  }
}
