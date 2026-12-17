import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Locator, test } from '@playwright/test';
import { cellOptions, type Harness, type HarnessOptions, openHarness, snapCompareOptions } from './harness';

/**
 * Drag to align: the build screenshot is moved, scaled, snapped, reset and undone with the
 * mouse in Overlay / Difference, in Float, Dock and Snap. Alignment is read from storage
 * (`align:KEY:1:2:ios`, saved 400 ms after the last change).
 */
const SHOTS = resolve(dirname(fileURLToPath(import.meta.url)), '../../docs/ui-review');
const ALIGN_KEY = 'align:KEY:1:2:ios';
interface A { dx: number; dy: number; scale: number; skipStatusBar: boolean }

function floatIn(mode: 'overlay' | 'diff' | 'side', width = 480, extra: Record<string, unknown> = {}): HarnessOptions {
  const o = cellOptions('float', width);
  const defaults = { ...(o.seed!.defaults as object), compareModes: { float: mode, dock: mode, snap: 'side' } };
  return { ...o, seed: { ...o.seed, defaults, ...extra } };
}

async function stored(h: Harness): Promise<A> {
  return (await h.storage<A>(ALIGN_KEY)) ?? { dx: 0, dy: 0, scale: 1, skipStatusBar: false };
}
/** Waits until the saved alignment matches. */
async function expectStored(h: Harness, want: Partial<A>, tol = 0.6, msg = '') {
  await expect.poll(async () => {
    const a = await stored(h);
    return Object.entries(want).every(([k, v]) => Math.abs((a as any)[k] - (v as number)) <= tol) ? 'ok' : JSON.stringify(a);
  }, { message: `stored alignment ${JSON.stringify(want)} ${msg}`, timeout: 4000 }).toBe('ok');
}

/** Page px of the overlay canvas, and its scale (CSS px per design px). */
async function canvasInfo(c: Locator) {
  const box = (await c.boundingBox())!;
  return { box, z: box.width / 375 };
}

/** A visible point well inside the canvas (the viewer may be scrolled). */
async function midPoint(h: Harness, c: Locator, host: string) {
  const { box } = await canvasInfo(c);
  const v = (await h.ui.locator(host).boundingBox())!;
  const top = Math.max(box.y, v.y), bottom = Math.min(box.y + box.height, v.y + v.height);
  return { x: box.x + box.width / 2, y: (top + bottom) / 2 };
}

async function drag(h: Harness, from: { x: number; y: number }, path: { x: number; y: number }[], opts: { hold?: string; during?: () => Promise<void> } = {}) {
  const m = h.page.mouse;
  await m.move(from.x, from.y);
  if (opts.hold) await h.page.keyboard.down(opts.hold);
  await m.down();
  for (const d of path) {
    const steps = 6;
    await m.move(from.x + d.x, from.y + d.y, { steps });
    await h.page.waitForTimeout(16);
  }
  if (opts.during) await opts.during();
  await m.up();
  if (opts.hold) await h.page.keyboard.up(opts.hold);
  await h.page.waitForTimeout(50);
}

test.describe('drag to align (Float, Overlay)', () => {
  test('drag moves the screenshot; a click does not; Shift locks; snapping; HUD; cursor', async ({ page }) => {
    const h = await openHarness(page, floatIn('overlay'));
    const canvas = h.ui.locator('.viewer canvas');
    await expect(canvas).toHaveCount(1);
    const { z } = await canvasInfo(canvas);
    const p = await midPoint(h, canvas, '.viewer');

    await test.step('hover shows a move hand', async () => {
      await page.mouse.move(p.x, p.y);
      await expect.poll(() => canvas.evaluate((el) => getComputedStyle(el).cursor)).toBe('grab');
    });

    await test.step('a click (under 4 px of movement) does not move it', async () => {
      await drag(h, p, [{ x: 2, y: 1 }]);
      await page.waitForTimeout(600);
      expect(await h.storage(ALIGN_KEY)).toBeUndefined();
    });

    await test.step('drag moves by Δ / zoom, with a live x / y / scale readout', async () => {
      let hud = '';
      await drag(h, p, [{ x: 60, y: 40 }], {
        during: async () => {
          await expect(h.ui.locator('.align-hud')).toBeVisible();
          await page.locator('#win').screenshot({ path: `${SHOTS}/align-drag-float.png` });
          hud = (await h.ui.locator('.align-hud').textContent()) ?? '';
        },
      });
      expect(hud).toMatch(/^x [\d.]+ · y [\d.]+ · 100%$/);
      await expectStored(h, { dx: 60 / z, dy: 40 / z, scale: 1 });
      await expect(h.ui.locator('.align-hud')).toBeHidden({ timeout: 2000 });
    });

    await test.step('Shift locks to one axis', async () => {
      const before = await stored(h);
      await drag(h, p, [{ x: 50, y: 12 }], { hold: 'Shift' });
      await expectStored(h, { dx: before.dx + 50 / z, dy: before.dy });
    });

    await test.step('edges snap within 4 px; Ctrl turns snapping off', async () => {
      const a = await stored(h);
      // Bring the left and top edges to 2 screen px from the design's edges: they snap to 0.
      await drag(h, p, [{ x: -a.dx * z + 2, y: -a.dy * z + 2 }]);
      await expectStored(h, { dx: 0, dy: 0 }, 0.01, 'snapped');
      // Out 8 px and back to 3 px (past the drag threshold): snaps to 0 again …
      await drag(h, p, [{ x: 8, y: 0 }, { x: 3, y: 0 }]);
      await page.waitForTimeout(600);
      expect((await stored(h)).dx).toBe(0);
      // … but not with Ctrl held.
      await drag(h, p, [{ x: 8, y: 0 }, { x: 3, y: 0 }], { hold: 'Control' });
      await expectStored(h, { dx: 3 / z }, 0.6, 'Ctrl: no snapping');
    });

    await test.step('Ctrl+Z undoes the last change', async () => {
      await page.keyboard.press('Control+z');
      await expectStored(h, { dx: 0, dy: 0 }, 0.01, 'after undo');
      await expect(h.ui.locator('.toast')).toContainText('Alignment undone');
    });

    await test.step('double-click resets', async () => {
      await drag(h, p, [{ x: 40, y: 30 }]);
      await expectStored(h, { dx: 40 / z });
      await page.mouse.dblclick(p.x, p.y);
      await expectStored(h, { dx: 0, dy: 0, scale: 1 }, 0.01, 'after double-click');
    });
  });

  test('corner handles and Ctrl+scroll scale; Reset in Adjust alignment', async ({ page }) => {
    const h = await openHarness(page, floatIn('overlay'));
    const canvas = h.ui.locator('.viewer canvas');
    await h.ui.evaluate(() => { (document.querySelector('.viewer') as HTMLElement).scrollTop = 0; });
    const { box, z } = await canvasInfo(canvas);

    await test.step('dragging the top-left handle inward shrinks it; the bottom-right corner stays', async () => {
      await page.mouse.move(box.x + 2, box.y + 2);
      await expect.poll(() => canvas.evaluate((el) => getComputedStyle(el).cursor)).toBe('nwse-resize');
      await drag(h, { x: box.x + 2, y: box.y + 2 }, [{ x: 37.5 * z, y: 10 }]);
      await expectStored(h, { scale: 0.9 }, 0.006);
      const a = await stored(h);
      expect(Math.abs(a.dx + 375 * a.scale - 375), `right edge fixed ${JSON.stringify(a)}`).toBeLessThan(0.6);
      expect(Math.abs(a.dy + 812 * a.scale - 812), `bottom edge fixed ${JSON.stringify(a)}`).toBeLessThan(0.6);
    });

    await test.step('Ctrl + scroll scales up', async () => {
      const before = await stored(h);
      const p = await midPoint(h, canvas, '.viewer');
      await page.mouse.move(p.x, p.y);
      await page.keyboard.down('Control');
      await page.mouse.wheel(0, -100);
      await page.keyboard.up('Control');
      await expect.poll(async () => (await stored(h)).scale).toBeGreaterThan(before.scale + 0.02);
    });

    await test.step('Reset in Adjust alignment', async () => {
      await h.ui.locator('summary', { hasText: 'Adjust alignment' }).click();
      await h.ui.locator('.disclosure button', { hasText: /^Reset$/ }).click();
      await expectStored(h, { dx: 0, dy: 0, scale: 1 }, 0.001);
    });
  });

  test('a click still picks a colour on the build (Pick on build…)', async ({ page }) => {
    const h = await openHarness(page, floatIn('overlay'));
    await h.ui.locator('.viewer canvas').click({ position: { x: 5, y: 5 } }); // focus the plugin
    await page.keyboard.press('n');
    await expect(h.ui.locator('.sheet')).toBeVisible();
    await h.ui.locator('summary', { hasText: 'Details' }).click();
    await h.ui.locator('button', { hasText: 'Pick on build…' }).click();
    const canvas = h.ui.locator('.viewer canvas');
    await expect(canvas).toHaveCSS('cursor', 'crosshair');
    const p = await midPoint(h, canvas, '.viewer');
    await drag(h, p, [{ x: 2, y: 1 }]); // a click with a little jitter
    await expect(h.ui.locator('.sheet .swatch')).toBeVisible();
    await page.waitForTimeout(500);
    expect(await h.storage(ALIGN_KEY), 'picking never moves the screenshot').toBeUndefined();
  });

  test('alignment persists after reload, and Side by side shows the same shift', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 1100 }, deviceScaleFactor: 1 });
    const page1 = await ctx.newPage();
    const h1 = await openHarness(page1, floatIn('overlay'));
    const c1 = h1.ui.locator('.viewer canvas');
    const { z } = await canvasInfo(c1);
    await drag(h1, await midPoint(h1, c1, '.viewer'), [{ x: 45, y: -25 }]);
    await expectStored(h1, { dx: 45 / z, dy: -25 / z });
    const saved = await stored(h1);
    await page1.mouse.move(5, 5); // no hover handles in the snapshot
    await page1.waitForTimeout(100);
    const before = await c1.evaluate((el: HTMLCanvasElement) => el.toDataURL());
    await page1.close();

    // "Reload": a fresh plugin with the same clientStorage.
    const page2 = await ctx.newPage();
    const h2 = await openHarness(page2, floatIn('overlay', 480, { [ALIGN_KEY]: saved }));
    const c2 = h2.ui.locator('.viewer canvas');
    await expect(h2.ui.locator('summary', { hasText: 'Adjust alignment' })).toContainText(`x ${saved.dx} · y ${saved.dy} · 100%`);
    await expect.poll(() => c2.evaluate((el: HTMLCanvasElement) => el.toDataURL()), { message: 'same drawing after reload' }).toBe(before);
    await page2.close();

    // Side by side: the build pane is drawn with the same shift, so pins line up.
    const page3 = await ctx.newPage();
    const h3 = await openHarness(page3, floatIn('side', 640, { [ALIGN_KEY]: { dx: 20, dy: 0, scale: 1, skipStatusBar: false } }));
    const edges = await h3.ui.evaluate(() => [...document.querySelectorAll('.viewer canvas')].map((c) => {
      const cv = c as HTMLCanvasElement;
      const ctx2 = cv.getContext('2d')!;
      const sx = cv.width / cv.getBoundingClientRect().width;
      const y = Math.round(cv.height * 0.735);
      const row = ctx2.getImageData(0, y, cv.width, 1).data;
      for (let x = 0; x < cv.width; x++) if (row[x * 4] < 90 && row[x * 4 + 1] > 120 && row[x * 4 + 2] > 220) return { x: x / sx, z: cv.getBoundingClientRect().width / 375 };
      return null;
    }));
    expect(edges.length).toBe(2);
    const [design, build] = edges as { x: number; z: number }[];
    expect(Math.abs(build.x - design.x - 20 * design.z), `build pane shifted by 20 design px: ${JSON.stringify(edges)}`).toBeLessThanOrEqual(1.5);
    await ctx.close();
  });
});

test.describe('drag to align in Dock and Snap', () => {
  test('Dock, Difference: drag moves the screenshot', async ({ page }) => {
    const o = cellOptions('dock', 400);
    const h = await openHarness(page, { ...o, seed: { ...o.seed, defaults: { ...(o.seed!.defaults as object), compareModes: { float: 'side', dock: 'diff', snap: 'side' } } } });
    const canvas = h.ui.locator('.viewer canvas');
    await expect(canvas).toHaveCount(1);
    const { z } = await canvasInfo(canvas);
    await drag(h, await midPoint(h, canvas, '.viewer'), [{ x: -30, y: 24 }]);
    await expectStored(h, { dx: -30 / z, dy: 24 / z });
  });

  test('Snap, Overlay: drag in the design pane; scroll still scrolls; Ctrl+scroll scales', async ({ page }) => {
    const h = await openHarness(page, snapCompareOptions('overlay', 640, 1));
    const canvas = h.ui.locator('.snap-pane.design canvas');
    await expect(canvas).toHaveCount(1);
    const z = 1; // Snap draws at the canvas zoom
    const p = await midPoint(h, canvas, '.snap-pane.design');
    await page.mouse.move(p.x, p.y);
    await expect.poll(() => canvas.evaluate((el) => getComputedStyle(el).cursor)).toBe('grab');
    await drag(h, p, [{ x: 26, y: -18 }]);
    await expectStored(h, { dx: 26 / z, dy: -18 / z });
    // A plain wheel scrolls the panes as before; it never scales.
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(500);
    expect((await stored(h)).scale).toBe(1);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -100);
    await page.keyboard.up('Control');
    await expect.poll(async () => (await stored(h)).scale).toBeGreaterThan(1.02);
    await page.keyboard.press('Control+z');
    await expectStored(h, { scale: 1, dx: 26, dy: -18 }, 0.01, 'undo the wheel');
  });
});
