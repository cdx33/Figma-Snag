import type { ElementInfo, FrameInfo, InitData } from '../shared/messages';
import { DEFAULT_ALIGN, type Align, type Platform, type Snag } from '../shared/types';

export type Tab = 'compare' | 'snags' | 'settings';
export type ViewMode = 'side' | 'overlay' | 'diff';

export interface Shot {
  key: string;
  bitmap: ImageBitmap;
  /** Full-resolution pixels for colour picking. */
  pixels: CanvasRenderingContext2D;
  width: number;
  height: number;
}

export interface SnagFilters {
  status: 'open' | 'resolved' | 'all';
  platform: 'all' | Platform;
  severity: 'all' | 'P1' | 'P2' | 'P3';
  screen: string; // 'all' or screen node id
}

export const state = {
  init: null as InitData | null,
  tab: 'compare' as Tab,
  frame: null as FrameInfo | null,
  element: null as ElementInfo | null,
  hint: undefined as string | undefined,
  design: null as { frameId: string; bitmap: ImageBitmap; scale: number } | null,
  platform: 'ios' as Platform,
  mode: 'side' as ViewMode,
  opacity: 0.5,
  align: { ...DEFAULT_ALIGN } as Align,
  shot: null as Shot | null,
  shotLoading: false,
  snags: [] as Snag[],
  filters: { status: 'open', platform: 'all', severity: 'all', screen: 'all' } as SnagFilters,
  includeImages: false,
  hasToken: false,
};

type Listener = () => void;
const listeners = new Set<Listener>();
export function subscribe(fn: Listener) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
let queued = false;
/** Re-render on the next frame (batches several updates). */
export function changed() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    for (const l of listeners) l();
  });
}
