import { clampSize, DEFAULT_SIZE, dockRect, isInside, type Rect } from '../shared/layout';
import type { WindowState } from '../shared/messages';
import {
  afterSnapFailure, besideRect, CHROME_DEFAULT, clampSnapShift, isPrecise, resizeSnapView, SNAP_MESSAGES, snapLayout, switchPlacement,
  type Geometry, type Offset, type Placement, type PlacementState, type Size, type SnapView,
} from '../shared/placement';
import { forget, keepInside, loadSizes, minSizeFor, remember, type SizeMemory } from '../shared/resize';
import { findScreen } from '../shared/tree';

const LEGACY_SIZE_KEY = 'ui-size'; // v2: Float size only
const SIZES_KEY = 'ui-sizes'; // SizeMemory: one size per placement
const POS_KEY = 'ui-pos';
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
  /** Sizes the user dragged each placement to (Snap's is a cap). */
  sizes: SizeMemory = {};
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
   * Resize from the handles, remembered per placement. `shift` = how far the left/top edge
   * moved since resizeStart (px): the window is resized and moved in the same tick.
   *
   * Figma keeps plugin windows inside the canvas. A window against the right (or bottom)
   * edge therefore can't grow that way: the growth is capped or hidden under the side
   * panel. So Float and Dock windows are shifted left/up to stay inside the canvas.
   */
  resize(width: number, height: number, shift: { x: number; y: number } = { x: 0, y: 0 }): WindowState & { origin?: Pos } {
    const mode = this.state.mode;
    const min = minSizeFor(mode);
    const c = (v: number, lo: number) => Math.round(Math.min(4000, Math.max(lo, Number.isFinite(v) ? v : lo)));
    let s = { width: c(width, min.width), height: c(height, min.height) };
    let sh = { x: Number.isFinite(shift.x) ? shift.x : 0, y: Number.isFinite(shift.y) ? shift.y : 0 };
    const z = figma.viewport.zoom > 0 ? figma.viewport.zoom : 1;
    const vp = figma.viewport.bounds;
    const base = this.drag?.pos ?? readPos()?.canvas;
    const baseView = this.drag?.view ?? this.view;
    let message: string | undefined;

    if (mode === 'snap' && baseView) {
      // Left/top drags scroll the panes by the same amount: the design stays over the frame.
      const cl = clampSnapShift(baseView, s, sh);
      s = { width: Math.max(min.width, cl.size.width), height: Math.max(min.height, cl.size.height) };
      sh = cl.shift;
      if (base) {
        // Snap can't shift sideways to make room: cap the size to the canvas instead.
        const x = base.x + sh.x / z, y = base.y + sh.y / z;
        const roomW = Math.floor((vp.x + vp.width - x) * z - 2 * CHROME_DEFAULT.border);
        const roomH = Math.floor((vp.y + vp.height - y) * z - CHROME_DEFAULT.titleBar - CHROME_DEFAULT.border);
        s = { width: Math.max(min.width, Math.min(s.width, roomW)), height: Math.max(min.height, Math.min(s.height, roomH)) };
      }
    }

    let origin: Pos | undefined;
    if (base) {
      let pos = { x: base.x + sh.x / z, y: base.y + sh.y / z };
      if (mode !== 'snap') pos = keepInside(pos, s, vp, z, CHROME_DEFAULT);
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
      // Keep the scale; panes clip and scroll. The remembered size caps later snaps (panes only).
      this.view = resizeSnapView(baseView, s, sh);
      const sideW = this.view.side === 'beside' ? this.view.sideW : 0;
      this.sizes = remember(this.sizes, 'snap', { width: s.width - sideW, height: s.height });
      if (this.follow) {
        this.follow = false;
        this.pending = false;
        message = 'Follow off — window resized';
      }
    } else {
      this.sizes = remember(this.sizes, mode, s);
    }
    this.saveSizes();
    if (mode !== 'float') this.expectedWindow = readPos()?.window;
    return { ...this.windowState(message), origin };
  }

  /** Double-click on the grip: back to the default size for this placement. */
  resetSize(): WindowState {
    const mode = this.state.mode;
    this.sizes = forget(this.sizes, mode);
    this.saveSizes();
    if (mode === 'snap') return this.snap();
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
      cap: this.sizes.snap as Size | undefined,
    });
    if (!layout.ok) {
      if (this.state.mode === 'snap' && !entering) return this.windowState(SNAP_MESSAGES[layout.reason]); // keep the last snap while following
      return this.fail(layout.reason);
    }
    if (this.state.mode !== 'snap') this.state = switchPlacement(this.state, 'snap', this.geometry()).state;
    figma.ui.resize(layout.window.width, layout.window.height);
    this.size = { width: layout.window.width, height: layout.window.height };
    moveTo(layout.window);
    this.view = layout.view;
    this.snappedFrame = frame.id;
    this.frameRect = frame;
    this.expectedWindow = undefined; // set once the position is verified
    this.lastVp = viewportSig();
    this.pending = false;
    // getPosition() may lag behind reposition(), so check a moment later. If the window
    // didn't land where asked (e.g. Figma kept it inside the app window), fall back.
    const seq = ++this.verifySeq;
    setTimeout(() => this.verify(seq, layout.window, frame), 150);
    this.persist();
    return this.windowState();
  }

  private verifySeq = 0;
  private verify(seq: number, requested: Rect, frame: Rect) {
    if (seq !== this.verifySeq || this.state.mode !== 'snap') return;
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
   * - Snap + Follow: re-snap once the canvas view has been still for ≥ 300 ms
   *   (checked every 250 ms); stop following if the user drags the window.
   */
  private startPolling() {
    if (this.timer || !canReadPosition()) return;
    this.timer = setInterval(() => this.tick(), 250);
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
    if (this.pending && now - this.vpChangedAt >= 300) {
      this.pending = false;
      this.post(this.snap());
    }
  }
}
