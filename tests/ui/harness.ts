import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Frame, type Page } from '@playwright/test';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const read = (p: string) => readFileSync(resolve(root, p), 'utf8');

export type Placement = 'float' | 'dock' | 'snap';

export interface HarnessOptions {
  zoom?: number;
  /** Where the frame's top-left sits on screen (page px); sets the canvas scroll. */
  framePx?: { x: number; y: number };
  /** clientStorage before the plugin starts (e.g. sizes, defaults). */
  seed?: Record<string, unknown>;
  /** Selected node id at start ('' = nothing). */
  select?: string;
  canvasEdge?: 'clip' | 'cap';
  /** Snags already in the file's local storage. */
  snags?: unknown[];
  /** Seed an iOS build screenshot for the frame. */
  withShot?: boolean;
  /** The Login frame's size (design px); default 375×812. */
  frameSize?: { w: number; h: number };
}

const PAGE = (cfg: object) => `<!doctype html><html><head><meta charset="utf-8"><style>
  html, body { margin: 0; height: 100%; overflow: hidden; font: 12px system-ui, sans-serif; background: #e5e5e5; }
  #canvas { position: absolute; left: 0; top: 0; right: 240px; bottom: 0; overflow: hidden; background: #e5e5e5; }
  #frame { position: absolute; box-shadow: 0 0 0 1px rgba(0,0,0,.1); }
  #panel { position: absolute; right: 0; top: 0; bottom: 0; width: 240px; background: #fff; border-left: 1px solid #ddd; z-index: 5; }
  #panel b { display: block; padding: 12px; color: #999; }
  #win { position: absolute; display: none; border: 1px solid #c8c8c8; border-radius: 6px; background: #fff; box-shadow: 0 8px 30px rgba(0,0,0,.2); z-index: 3; overflow: hidden; }
  #title { height: 39px; box-sizing: border-box; padding: 0 12px; display: flex; align-items: center; font-weight: 600; border-bottom: 1px solid #eee; }
  #plugin { display: block; border: 0; }
</style></head><body>
  <div id="canvas"></div>
  <div id="win"><div id="title">Figma Snag</div><iframe id="plugin" title="Figma Snag"></iframe></div>
  <div id="panel"><b>Properties</b></div>
  <script>window.__HARNESS = ${JSON.stringify(cfg)};</script>
  <script src="/fake-figma.js"></script>
  <script src="/code.js"></script>
</body></html>`;

export interface Harness {
  page: Page;
  ui: Frame;
  win(): Promise<{ x: number; y: number; width: number; height: number; canvas: { x: number; y: number } }>;
  storage<T = unknown>(key: string): Promise<T>;
  select(id: string | null): Promise<void>;
  framePx(): Promise<{ x: number; y: number; width: number; height: number }>;
  placement(): Promise<Placement>;
}

export async function openHarness(page: Page, opts: HarnessOptions = {}): Promise<Harness> {
  const seed = { ...(opts.seed ?? {}) };
  if (opts.snags) seed['snags:KEY'] = { v: 1, counter: opts.snags.length, snags: opts.snags };
  const cfg = { withShot: opts.withShot ?? true, zoom: opts.zoom ?? 1, framePx: opts.framePx ?? { x: 120, y: 160 }, frame: { x: 100, y: 120 }, seed, select: opts.select ?? '1:4', canvasEdge: opts.canvasEdge ?? 'clip', frameSize: opts.frameSize ?? null };
  await page.route('http://figma.test/**', (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path === '/') return r.fulfill({ contentType: 'text/html', body: PAGE(cfg) });
    if (path === '/fake-figma.js') return r.fulfill({ contentType: 'text/javascript', body: read('tests/ui/fake-figma.js') });
    if (path === '/code.js') return r.fulfill({ contentType: 'text/javascript', body: read('dist/code.js') });
    return r.fulfill({ status: 404 });
  });
  await page.route('http://plugin.test/**', (r) => r.fulfill({ contentType: 'text/html', body: read('dist/ui.html') }));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://figma.test/');
  const handle = await page.waitForSelector('#plugin[src]');
  const ui = (await handle.contentFrame())!;
  await ui.waitForSelector('.hdr .tabs');
  // Boot finished: the header shows the placement control once hello() answered.
  await ui.waitForSelector('.hdr .placement');
  await page.waitForTimeout(250);
  expect(errors, 'page errors').toEqual([]);
  const h: Harness = {
    page,
    ui,
    win: () => page.evaluate(() => (window as any).__fig.win()),
    storage: (key) => page.evaluate((k) => (window as any).__fig.get(k), key),
    select: (id) => page.evaluate((i) => (window as any).__fig.select(i), id),
    framePx: () => page.evaluate(() => (window as any).__fig.framePx()),
    placement: async () => {
      const pressed = ui.locator('.hdr .placement [aria-pressed=true]');
      if (await pressed.count()) return (await pressed.getAttribute('data-mode')) as Placement;
      const label = (await ui.locator('.hdr .placement-btn').getAttribute('aria-label')) ?? '';
      return label.includes('Snap') ? 'snap' : label.includes('Dock') ? 'dock' : 'float';
    },
  };
  return h;
}

/** Seeds that open the plugin in a placement at a width. Snap's width comes from the zoom. */
export function cellOptions(placement: Placement, width: number): HarnessOptions {
  if (placement === 'snap') {
    return { zoom: width / 750, framePx: { x: 160, y: 180 }, seed: { defaults: { v: 2, placementOnOpen: 'snap' } } };
  }
  return {
    seed: {
      defaults: { v: 2, placementOnOpen: placement },
      'ui-sizes': placement === 'float' ? { float: { width, height: 640 } } : { dock: { width, height: 4000 } },
    },
  };
}

export type ViewMode = 'side' | 'overlay' | 'diff';
/**
 * Snap in a compare view, sized so Side by side is exactly `width` px at `zoom`: the frame
 * (phone aspect ratio, 375:812) is width / 2 / zoom design px wide.
 */
export function snapCompareOptions(mode: ViewMode, width: number, zoom: number): HarnessOptions {
  const w = width / 2 / zoom;
  return {
    zoom, framePx: { x: 160, y: 120 }, frameSize: { w, h: (w * 812) / 375 },
    seed: { defaults: { v: 2, placementOnOpen: 'snap', compareModes: { float: 'side', dock: 'side', snap: mode } } },
  };
}

/** Is the element's centre actually hit-testable (not covered, not clipped)? */
export async function hitTest(ui: Frame, selector: string): Promise<{ ok: boolean; hit: string; rect: DOMRect | null }> {
  return ui.evaluate((sel) => {
    const el = document.querySelector(sel) as HTMLElement | null;
    if (!el) return { ok: false, hit: 'missing', rect: null };
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const inside = r.width > 0 && r.height > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5;
    const hit = document.elementFromPoint(x, y) as HTMLElement | null;
    const ok = inside && !!hit && (hit === el || el.contains(hit));
    return { ok, hit: hit ? `${hit.tagName}.${hit.className}` : 'none', rect: r.toJSON() as DOMRect };
  }, selector);
}

/** Fully inside the plugin window? */
export async function insideWindow(ui: Frame, selector: string) {
  return ui.evaluate(async (sel) => {
    await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null)));
    const el = document.querySelector(sel);
    if (!el) return { ok: false, rect: null, vw: innerWidth, vh: innerHeight };
    const r = el.getBoundingClientRect();
    return { ok: r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5 && r.width > 0 && r.height > 0, rect: r.toJSON(), vw: innerWidth, vh: innerHeight };
  }, selector);
}

/** Drag a resize handle by (dx, dy) page px with real mouse events, in small steps. */
export async function dragHandle(h: Harness, dir: string, dx: number, dy: number) {
  const box = await h.ui.locator(`.resize-handle[data-dir="${dir}"]`).boundingBox();
  if (!box) throw new Error(`no handle ${dir}`);
  // Grab near the outer edge of the handle.
  const gx = dir.includes('e') ? box.x + box.width - 3 : dir.includes('w') ? box.x + 3 : box.x + box.width / 2;
  const gy = dir.includes('s') ? box.y + box.height - 3 : dir.includes('n') ? box.y + 3 : box.y + box.height / 2;
  await h.page.mouse.move(gx, gy);
  await h.page.mouse.down();
  const steps = 8;
  for (let i = 1; i <= steps; i++) {
    await h.page.mouse.move(gx + (dx * i) / steps, gy + (dy * i) / steps);
    await h.page.waitForTimeout(16);
  }
  await h.page.mouse.up();
  await h.page.waitForTimeout(150);
}
