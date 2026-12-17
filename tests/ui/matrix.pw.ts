import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { cellOptions, dragHandle, type Harness, hitTest, insideWindow, openHarness, type Placement, snapCompareOptions, type ViewMode } from './harness';

const SHOTS = resolve(dirname(fileURLToPath(import.meta.url)), '../../docs/ui-review');
mkdirSync(SHOTS, { recursive: true });

const WIDTHS = [320, 360, 400, 480, 640, 900];
const PLACEMENTS: Placement[] = ['float', 'dock', 'snap'];
const DIRS = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as const;

const SNAG = {
  id: 'SNAG-1', screen: { name: 'Login', nodeId: '1:2' },
  element: { path: 'Login › Content › Sign in button', type: 'FRAME', nodeId: '1:4' },
  text: 'Button colour is lighter than the design', severity: 'P2', platform: 'ios',
  box: { x: 30, y: 568, width: 315, height: 56 }, author: 'Sam', status: 'open',
  createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z',
};

async function headerSelectors(h: Harness, placement: Placement) {
  const has = async (sel: string) => (await h.ui.locator(sel).count()) > 0;
  const full = await has('.hdr .placement [data-mode]');
  return [
    '.hdr .tab:nth-child(1)', '.hdr .tab:nth-child(2)',
    ...(full ? ['float', 'dock', 'snap'].map((m) => `.hdr .placement [data-mode="${m}"]`) : ['.hdr .placement-btn']),
    '.hdr [aria-label="Settings"]',
    ...(await has('.hdr .platform-toggle') ? ['.hdr .platform-toggle']
      : ['.hdr [aria-label="Screenshot platform"] button:nth-child(1)', '.hdr [aria-label="Screenshot platform"] button:nth-child(2)']),
    '.hdr .help-btn', '.hdr .add',
    ...(placement === 'snap' ? [
      '.hdr .snap-follow .switch',
      ...['side', 'overlay', 'diff'].map((m) => `.hdr .view-modes [data-value="${m}"]`),
      ...(await has('.hdr .snap-more') ? ['.hdr .snap-more'] : ['.hdr [aria-label="Re-snap"]', '.hdr [aria-label="Fine-tune"]', '.hdr [aria-label="Align"]']),
    ] : []),
  ];
}

async function choose(h: Harness, mode: Placement, shot?: string) {
  const full = h.ui.locator(`.hdr .placement [data-mode="${mode}"]`);
  if (await full.count()) await full.click();
  else {
    await h.ui.locator('.hdr .placement-btn').click();
    const menu = h.ui.locator('.pop.menu');
    await expect(menu).toBeVisible();
    expect((await insideWindow(h.ui, '.pop.menu')).ok, 'placement menu inside the window').toBe(true);
    if (shot) await h.page.locator('#win').screenshot({ path: shot });
    await menu.locator('.menu-item', { hasText: { float: 'Float', dock: 'Dock right', snap: 'Snap to screen' }[mode] }).click();
  }
  await expect.poll(async () => (await h.storage<{ mode: Placement }>('ui-placement'))?.mode ?? 'float', { message: `placement → ${mode}` }).toBe(mode);
  await h.page.waitForTimeout(250);
}

/** Where the design pane shows the blue button's top/left edge, vs where the frame has it on the canvas. */
async function snapAlignment(h: Harness) {
  const frame = await h.framePx();
  const win = await h.win();
  const got = await h.ui.evaluate(() => {
    const c = document.querySelector('.snap-pane.design canvas') as HTMLCanvasElement | null;
    if (!c) return null;
    const r = c.getBoundingClientRect();
    const ctx = c.getContext('2d')!;
    const img = ctx.getImageData(0, 0, c.width, c.height).data;
    const blue = (x: number, y: number) => { const i = (y * c.width + x) * 4; return img[i] < 60 && img[i + 1] > 120 && img[i + 2] > 220; };
    const sx = r.width / c.width, sy = r.height / c.height;
    let top: number | null = null, left: number | null = null;
    const col = Math.floor(c.width * 0.5);
    for (let y = 0; y < c.height; y++) if (blue(col, y)) { top = y; break; }
    if (top !== null) {
      const row = Math.min(c.height - 1, top + 3);
      for (let x = 0; x < c.width; x++) if (blue(x, row)) { left = x; break; }
    }
    return { top: top === null || top === 0 ? null : r.top + top * sy, left: left === null || left === 0 ? null : r.left + left * sx };
  });
  if (!got) return null;
  const z = frame.width / 375;
  return {
    dy: got.top === null ? 0 : win.y + got.top - (frame.y + 812 * 0.7 * z),
    dx: got.left === null ? 0 : win.x + got.left - (frame.x + 375 * 0.08 * z),
    seen: got.top !== null,
  };
}

/**
 * Resized Snap: both panes show the whole frame zoomed to fit, centred, the same width.
 * Returns where the design pane draws the blue button vs where the fit puts it (pane px).
 */
async function snapFit(h: Harness) {
  return h.ui.evaluate(() => {
    const pane = document.querySelector('.snap-pane.design') as HTMLElement | null;
    const build = document.querySelector('.snap-pane.build') as HTMLElement | null;
    const c = pane?.querySelector('canvas') as HTMLCanvasElement | null;
    if (!pane || !build || !c) return null;
    const designW = pane.getBoundingClientRect().width, buildW = build.getBoundingClientRect().width;
    const paneH = (document.querySelector('.snap-panes') as HTMLElement).getBoundingClientRect().height;
    const scale = Math.min(designW / 375, paneH / 812);
    const r = c.getBoundingClientRect();
    const img = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    const blue = (x: number, y: number) => { const i = (y * c.width + x) * 4; return img[i] < 60 && img[i + 1] > 120 && img[i + 2] > 220; };
    const sx = r.width / c.width, sy = r.height / c.height;
    let top: number | null = null, left: number | null = null;
    const col = Math.floor(c.width * 0.5);
    for (let y = 0; y < c.height; y++) if (blue(col, y)) { top = y; break; }
    if (top !== null) {
      const row = Math.min(c.height - 1, top + 3);
      for (let x = 0; x < c.width; x++) if (blue(x, row)) { left = x; break; }
    }
    const offset = Math.round((designW - 375 * scale) / 2);
    return {
      designW, buildW, scale,
      dy: top === null ? null : top * sy - 812 * 0.7 * scale,
      dx: left === null ? null : left * sx - (offset + 375 * 0.08 * scale),
      hint: !!document.querySelector('.resized-hint'),
    };
  });
}

async function expectFitted(h: Harness, label: string) {
  const f = await snapFit(h);
  expect(f, `fit ${label}`).not.toBeNull();
  expect(f!.hint, `Resized hint ${label}`).toBe(true);
  expect(Math.abs(f!.designW - f!.buildW), `design/build widths ${label}: ${JSON.stringify(f)}`).toBeLessThanOrEqual(1);
  expect(f!.dy, `button seen ${label}`).not.toBeNull();
  expect(Math.abs(f!.dy!), `fitted y ${label}: ${JSON.stringify(f)}`).toBeLessThanOrEqual(2);
  expect(Math.abs(f!.dx!), `fitted x (centred) ${label}: ${JSON.stringify(f)}`).toBeLessThanOrEqual(2);
}

async function expectAligned(h: Harness, label: string) {
  await expect.poll(async () => {
    const al = await snapAlignment(h);
    return al && al.seen ? Math.max(Math.abs(al.dx), Math.abs(al.dy)) : 99;
  }, { message: `aligned ${label}`, timeout: 3000 }).toBeLessThanOrEqual(1.5);
}

for (const placement of PLACEMENTS) {
  for (const width of WIDTHS) {
    test(`${placement} @ ${width}px`, async ({ page }) => {
      const h = await openHarness(page, { ...cellOptions(placement, width), snags: [SNAG] });
      const ui = h.ui;

      await test.step('opens in the placement at the width', async () => {
        expect(await h.placement()).toBe(placement);
        const w = await h.win();
        expect(Math.abs(w.width - width), `width ${w.width}`).toBeLessThanOrEqual(placement === 'snap' ? 2 : 0);
        if (placement === 'dock') expect(w.y + w.height + 1, 'dock fits the canvas height').toBeLessThanOrEqual(1100 + 0.5);
        await page.locator('#win').screenshot({ path: `${SHOTS}/${placement}-${width}.png` });
      });

      await test.step('every header control is visible and clickable', async () => {
        for (const sel of await headerSelectors(h, placement)) {
          const r = await hitTest(ui, sel);
          expect(r.ok, `${sel} hit ${r.hit} at ${JSON.stringify(r.rect)}`).toBe(true);
          await ui.locator(sel).first().click({ trial: true, timeout: 2000 });
        }
        const hdr = await ui.evaluate(() => { const r = document.querySelector('.hdr')!; return { sw: r.scrollWidth, cw: r.clientWidth, rows: [...r.querySelectorAll('.hdr-row')].map((x) => [x.scrollWidth, x.clientWidth]) }; });
        for (const [sw, cw] of hdr.rows) expect(sw, 'header row overflows').toBeLessThanOrEqual(cw + 1);
      });

      await test.step('"?" popover is fully visible and readable', async () => {
        await ui.click('.hdr .help-btn');
        const pop = ui.locator('.pop.shortcuts-pop');
        await expect(pop).toBeVisible();
        const inside = await insideWindow(ui, '.pop.shortcuts-pop');
        expect(inside.ok, `popover ${JSON.stringify(inside)}`).toBe(true);
        const font = await pop.locator('kbd').first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
        expect(font).toBeGreaterThanOrEqual(10);
        const firstRow = await hitTest(ui, '.pop.shortcuts-pop .shortcuts > div:first-child');
        expect(firstRow.ok, `first row ${firstRow.hit}`).toBe(true);
        if (width === 320) await page.locator('#win').screenshot({ path: `${SHOTS}/popover-help-${placement}-320.png` });
        await page.keyboard.press('Escape');
        await expect(pop).toHaveCount(0);
        expect(await ui.locator('.panel.settings').count()).toBe(0);
      });

      await test.step('placement switch reaches all three modes', async () => {
        let first = true;
        for (const m of [...PLACEMENTS.filter((p) => p !== placement), placement]) {
          await choose(h, m, first && width === 320 ? `${SHOTS}/menu-placement-${placement}-320.png` : undefined);
          first = false;
        }
        expect(await h.placement()).toBe(placement);
      });

      await test.step('tabs switch', async () => {
        await ui.click('.hdr .tab:nth-child(2)');
        await expect(ui.locator('.hdr .tab:nth-child(2)')).toHaveClass(/on/);
        await expect(ui.locator('.snags-panel')).toBeVisible();
        await ui.click('.hdr .tab:nth-child(1)');
        await expect(ui.locator('.hdr .tab:nth-child(1)')).toHaveClass(/on/);
      });

      await test.step('Settings opens and closes (⚙ and Esc)', async () => {
        await ui.click('.hdr [aria-label="Settings"]');
        await expect(ui.locator('.panel.settings')).toBeVisible();
        await ui.click('.hdr [aria-label="Settings"]');
        await expect(ui.locator('.panel.settings')).toHaveCount(0);
        await ui.click('.hdr [aria-label="Settings"]');
        await expect(ui.locator('.panel.settings')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(ui.locator('.panel.settings')).toHaveCount(0);
      });

      await test.step('snag ⋯ menu is not clipped; Delete asks first', async () => {
        await ui.click('.hdr .tab:nth-child(2)');
        await ui.click('.more-btn[data-snag="SNAG-1"]');
        const menu = ui.locator('.pop.menu');
        await expect(menu).toBeVisible();
        const inside = await insideWindow(ui, '.pop.menu');
        expect(inside.ok, `menu ${JSON.stringify(inside)}`).toBe(true);
        if (width === 320) await page.locator('#win').screenshot({ path: `${SHOTS}/menu-snag-${placement}-320.png` });
        for (const label of ['Edit', 'Resolve', 'Delete…']) {
          const item = menu.locator('.menu-item', { hasText: label });
          await item.click({ trial: true, timeout: 2000 });
        }
        await menu.locator('.menu-item', { hasText: 'Delete…' }).click();
        await expect(menu.locator('.menu-note')).toContainText('Delete SNAG-1?');
        await menu.locator('button', { hasText: 'Keep' }).click();
        await expect(menu.locator('.menu-item', { hasText: 'Edit' })).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(menu).toHaveCount(0);
      });

      await test.step('Export dialog opens', async () => {
        await ui.locator('button', { hasText: 'Export for Claude' }).click();
        const dlg = ui.locator('.modal');
        await expect(dlg).toBeVisible();
        expect((await insideWindow(ui, '.modal')).ok).toBe(true);
        await page.keyboard.press('Escape');
        await expect(dlg).toHaveCount(0);
        await ui.click('.hdr .tab:nth-child(1)');
      });

      await test.step('Add snag: opens, saves, closes', async () => {
        await ui.click('.hdr .add');
        const sheet = ui.locator('.sheet');
        await expect(sheet).toBeVisible();
        expect((await insideWindow(ui, '.sheet')).ok, 'sheet inside the window').toBe(true);
        await sheet.locator('textarea').fill('Label is 1 px too low');
        await sheet.locator('button.primary', { hasText: 'Save' }).click();
        await expect(sheet).toHaveCount(0);
        await expect.poll(async () => ((await h.storage<{ snags: unknown[] }>('snags:KEY'))?.snags.length)).toBe(2);
        await expect(ui.locator('.hdr .tab:nth-child(2) .count')).toHaveText('2');
      });

      if (placement !== 'snap') {
        await test.step('Compare modes switch; Adjust alignment expands', async () => {
          for (const label of ['Overlay', 'Difference', 'Side by side']) {
            const b = ui.locator('.seg button', { hasText: label });
            await b.click();
            await expect(b).toHaveAttribute('aria-pressed', 'true');
          }
          const d = ui.locator('details.disclosure', { hasText: 'Adjust alignment' });
          await d.locator('summary').click();
          await expect(d).toHaveAttribute('open', '');
          await d.locator('summary').click();
        });
      }

      await test.step('resize handles in all 8 directions', async () => {
        const minH = placement === 'snap' ? 188 : 480;
        const snapped = await h.win();
        for (const dir of DIRS) {
          const a = await h.win();
          // Shrink when there's room, otherwise grow (at 320 px the window can only grow wider).
          const hx = dir.includes('e') ? 1 : dir.includes('w') ? -1 : 0;
          const vy = dir.includes('s') ? 1 : dir.includes('n') ? -1 : 0;
          const growX = a.width - 40 < 320;
          const growY = a.height - 40 < minH;
          const dx = hx * (growX ? 40 : -40), dy = vy * (growY ? 40 : -40);
          await dragHandle(h, dir, dx, dy);
          const b = await h.win();
          const msg = `${dir} drag (${dx},${dy}): ${JSON.stringify(a)} → ${JSON.stringify(b)}`;
          if (hx) {
            expect(Math.abs(b.width - a.width), msg).toBeGreaterThanOrEqual(38);
            if (hx < 0) expect(Math.abs(b.x + b.width - (a.x + a.width)), `right edge fixed: ${msg}`).toBeLessThanOrEqual(1);
          } else expect(b.width, msg).toBe(a.width);
          if (vy) {
            expect(Math.abs(b.height - a.height), msg).toBeGreaterThanOrEqual(38);
            if (vy < 0) expect(Math.abs(b.y + b.height - (a.y + a.height)), `bottom edge fixed: ${msg}`).toBeLessThanOrEqual(1);
          } else expect(b.height, msg).toBe(a.height);
          // Snap: the panes zoom to fit the new size (no longer aligned with the canvas).
          if (placement === 'snap') await expectFitted(h, `after ${dir}`);
        }
        if (placement === 'snap') {
          await expect(ui.locator('.hdr .snap-follow input')).not.toBeChecked();
          await expect(ui.locator('.resized-hint')).toContainText('Resized');
          // Double-click the grip = re-snap: sized to the frame again, aligned, Follow back on.
          await ui.locator('.resize-handle.grip').dblclick();
          await expect(ui.locator('.resized-hint')).toHaveCount(0);
          await expectAligned(h, 'after grip double-click');
          const c = await h.win();
          expect(Math.abs(c.width - snapped.width), `re-snap width ${JSON.stringify(c)} vs ${JSON.stringify(snapped)}`).toBeLessThanOrEqual(2);
          expect(Math.abs(c.height - snapped.height), 're-snap height').toBeLessThanOrEqual(2);
          await expect(ui.locator('.hdr .snap-follow input')).toBeChecked();
        }
      });
    });
  }
}

test.describe('right edge against the canvas edge (Figma keeps windows on the canvas)', () => {
  for (const canvasEdge of ['clip', 'cap'] as const) {
    test(`float grows from the right edge (${canvasEdge})`, async ({ page }) => {
      const h = await openHarness(page, { canvasEdge, seed: { defaults: { v: 2, placementOnOpen: 'float' } } });
      const a = await h.win();
      await dragHandle(h, 'e', 80, 0);
      const b = await h.win();
      expect(b.width - a.width, `${JSON.stringify(a)} → ${JSON.stringify(b)}`).toBeGreaterThanOrEqual(78);
      expect(b.x + b.width + 1, 'stays on the canvas').toBeLessThanOrEqual(1360 + 0.5);
      await dragHandle(h, 'se', 60, 60);
      const c = await h.win();
      expect(c.width - b.width).toBeGreaterThanOrEqual(58);
      expect(c.height - b.height).toBeGreaterThanOrEqual(58);
    });
  }
});

test('snap alignment over the canvas (screenshot)', async ({ page }) => {
  const h = await openHarness(page, { ...cellOptions('snap', 640), snags: [SNAG] });
  const al = await snapAlignment(h);
  expect(al?.seen).toBe(true);
  expect(Math.abs(al!.dx)).toBeLessThanOrEqual(1.5);
  expect(Math.abs(al!.dy)).toBeLessThanOrEqual(1.5);
  // Red outline = the frame on the canvas; through the half-transparent window it must
  // coincide with the design pane's frame edges (a misalignment would show a double edge).
  await page.evaluate(() => {
    (document.getElementById('win') as HTMLElement).style.opacity = '0.55';
    const f = document.getElementById('frame') as HTMLElement;
    f.style.outline = '2px solid #ff2d55';
    f.style.zIndex = '4';
    f.style.background = 'transparent';
    f.style.pointerEvents = 'none';
    (f as HTMLCanvasElement).getContext('2d')!.clearRect(0, 0, 99999, 99999);
  });
  await page.screenshot({ path: `${SHOTS}/snap-alignment.png`, clip: { x: 0, y: 0, width: 1360, height: 900 } });
});

test.describe('Snap sizing', () => {
  test('Follow re-snaps after zoom: zooming in grows the window, zooming out shrinks it', async ({ page }) => {
    const h = await openHarness(page, { zoom: 0.4, framePx: { x: 160, y: 140 }, seed: { defaults: { v: 2, placementOnOpen: 'snap' } } });
    await expect(h.ui.locator('.hdr .snap-follow input')).toBeChecked();
    await expectAligned(h, 'at 40%');
    const w40 = await h.win();
    expect(Math.abs(w40.width - Math.max(320, 2 * Math.round(375 * 0.4)))).toBeLessThanOrEqual(2);
    expect(Math.abs(w40.height - (Math.round(812 * 0.4) + 68))).toBeLessThanOrEqual(2);
    for (const z of [0.6, 0.35, 0.8]) {
      const t0 = Date.now();
      await page.evaluate((zz) => (window as any).__fig.setZoom(zz), z);
      const want = Math.max(320, 2 * Math.round(375 * z));
      await expect.poll(async () => Math.abs((await h.win()).width - want), { message: `width at ${z * 100}% → ${want}`, timeout: 3000 }).toBeLessThanOrEqual(2);
      await expectAligned(h, `at ${z * 100}%`);
      const w = await h.win();
      expect(Math.abs(w.height - (Math.round(812 * z) + 68)), `height at ${z * 100}%: ${JSON.stringify(w)}`).toBeLessThanOrEqual(2);
      expect(Date.now() - t0, 'prompt re-snap').toBeLessThan(2000);
    }
  });

  test('zooming right after a re-snap does not drop out of Snap', async ({ page }) => {
    const h = await openHarness(page, { zoom: 0.5, framePx: { x: 160, y: 140 }, seed: { defaults: { v: 2, placementOnOpen: 'snap' } } });
    await expectAligned(h, 'at 50%');
    // Zoom twice in quick succession: the second lands while the first re-snap is being checked.
    await page.evaluate(() => (window as any).__fig.setZoom(0.7));
    await expect.poll(async () => Math.abs((await h.win()).width - 2 * Math.round(375 * 0.7)), { timeout: 3000 }).toBeLessThanOrEqual(2);
    await page.evaluate(() => (window as any).__fig.setZoom(0.45));
    await expect.poll(async () => Math.abs((await h.win()).width - 2 * Math.round(375 * 0.45)), { timeout: 3000 }).toBeLessThanOrEqual(2);
    await expectAligned(h, 'at 45%');
    await page.waitForTimeout(400);
    expect(await h.placement()).toBe('snap');
    await expect(h.ui.locator('.toast')).toHaveCount(0);
  });

  test('400%: sized to the visible canvas, panes scroll at canvas scale', async ({ page }) => {
    // The frame's top-left is off the canvas (up and left), so the window starts at the canvas
    // corner and the panes scroll; the blue button (70% down) is on screen for the probe.
    const h = await openHarness(page, { zoom: 4, framePx: { x: -200, y: -1900 }, seed: { defaults: { v: 2, placementOnOpen: 'snap' } } });
    const w = await h.win();
    // The window fills the canvas (1360 × 1100 px with its chrome).
    expect(w.x - 1).toBeLessThanOrEqual(0.5);
    expect(w.x + w.width + 1).toBeLessThanOrEqual(1360 + 0.5);
    expect(w.x + w.width + 1).toBeGreaterThan(1360 - 3);
    expect(w.y + w.height + 1).toBeGreaterThan(1100 - 3);
    await expectAligned(h, 'at 400%');
  });

  test('resize → Resized hint; S re-snaps; ↻ re-snaps (screenshot)', async ({ page }) => {
    const h = await openHarness(page, { ...cellOptions('snap', 640), snags: [SNAG] });
    const snapped = await h.win();
    await dragHandle(h, 'se', -160, -140);
    await expectFitted(h, 'after a corner drag');
    await expect(h.ui.locator('.hdr .snap-follow input')).not.toBeChecked();
    await page.screenshot({ path: `${SHOTS}/snap-resized.png`, clip: { x: 0, y: 0, width: 1360, height: 900 } });
    await h.ui.locator('.snap-pane.design').click(); // focus the plugin
    await page.keyboard.press('s');
    await expect(h.ui.locator('.resized-hint')).toHaveCount(0);
    await expectAligned(h, 'after S');
    expect(await h.placement()).toBe('snap');
    expect(Math.abs((await h.win()).width - snapped.width)).toBeLessThanOrEqual(2);
    // Again with ↻.
    await dragHandle(h, 'e', 120, 0);
    await expectFitted(h, 'after a right-edge drag');
    await h.ui.locator('.hdr [aria-label="Re-snap"]').click();
    await expect(h.ui.locator('.resized-hint')).toHaveCount(0);
    await expectAligned(h, 'after ↻');
    // S when not resized still leaves Snap.
    await h.ui.locator('.snap-pane.design').click();
    await page.keyboard.press('s');
    await expect.poll(() => h.placement()).toBe('float');
  });
});

// ---------- compare modes in Snap ----------

/** Design canvas: where it sits vs the frame on screen, plus pixel samples (frame fractions). */
async function designProbe(h: Harness, samples: Record<string, [number, number]>) {
  const frame = await h.framePx();
  const win = await h.win();
  const got = await h.ui.evaluate(({ samples, fw, fh }) => {
    const c = document.querySelector('.snap-pane.design canvas') as HTMLCanvasElement | null;
    if (!c) return null;
    const r = c.getBoundingClientRect();
    const ctx = c.getContext('2d')!;
    const sx = c.width / r.width;
    const px: Record<string, number[]> = {};
    for (const [k, [fx, fy]] of Object.entries(samples)) px[k] = [...ctx.getImageData(Math.round(fx * fw * sx), Math.round(fy * fh * sx), 1, 1).data];
    // Selection outline (pink) around the selected button.
    const img = ctx.getImageData(0, 0, c.width, c.height).data;
    let pink = 0;
    for (let i = 0; i < img.length; i += 4) if (img[i] > 200 && img[i + 1] < 120 && img[i + 2] > 80 && img[i + 2] < 200) pink++;
    return { left: r.left, top: r.top, px, pink };
  }, { samples, fw: frame.width, fh: frame.height });
  if (!got) return null;
  return { dx: win.x + got.left - frame.x, dy: win.y + got.top - frame.y, px: got.px, pink: got.pink };
}

const expectedWidth = (mode: ViewMode, W: number) => (mode === 'side' ? W : Math.max(320, W / 2));

async function expectSnapWidth(h: Harness, want: number, label: string) {
  await expect.poll(async () => Math.abs((await h.win()).width - want), { message: `${label}: width → ${want}`, timeout: 3000 }).toBeLessThanOrEqual(2);
}

/** The design pane lies exactly over the frame (Difference too: checked by position). */
async function expectOverFrame(h: Harness, mode: ViewMode, label: string) {
  if (mode !== 'diff') await expectAligned(h, label);
  const p = await designProbe(h, {});
  expect(p, label).not.toBeNull();
  expect(Math.abs(p!.dx), `${label}: design x over the frame`).toBeLessThanOrEqual(1.5);
  expect(Math.abs(p!.dy), `${label}: design y over the frame`).toBeLessThanOrEqual(1.5);
}

async function pressInPlugin(h: Harness, key: string, times = 1) {
  await h.ui.locator('.snap-pane.design').click({ position: { x: 40, y: 40 } });
  for (let i = 0; i < times; i++) await h.page.keyboard.press(key);
}

async function openAlign(h: Harness) {
  if (await h.ui.locator('.hdr .snap-more').count()) {
    await h.ui.locator('.hdr .snap-more').click();
    await h.ui.locator('.pop.menu .menu-item', { hasText: 'Adjust alignment' }).click();
  } else await h.ui.locator('.hdr [aria-label="Align"]').click();
  const pop = h.ui.locator('.pop.align-pop');
  await expect(pop).toBeVisible();
  return pop;
}

test.describe('Snap compare modes', () => {
  for (const mode of ['side', 'overlay', 'diff'] as ViewMode[]) {
    for (const W of [360, 640, 900]) {
      for (const zoom of [1, 2]) {
        test(`snap ${mode} @ ${W}px, zoom ${zoom * 100}%`, async ({ page }) => {
          const h = await openHarness(page, snapCompareOptions(mode, W, zoom));
          const ui = h.ui;
          const key = mode === 'diff' ? 'd' : 'o';

          await test.step('sized to the frame (one pane in Overlay / Difference), design over the frame', async () => {
            await expectSnapWidth(h, expectedWidth(mode, W), 'open');
            await expect(ui.locator(`.hdr .view-modes [data-value="${mode}"]`)).toHaveAttribute('aria-pressed', 'true');
            await expect(ui.locator('.snap-pane.build')).toBeVisible({ visible: mode === 'side' });
            await expectOverFrame(h, mode, 'open');
            await page.locator('#win').screenshot({ path: `${SHOTS}/snap-${mode}-${W}-z${zoom}.png` });
          });

          await test.step('header row 2 fits; every control is clickable', async () => {
            for (const sel of await headerSelectors(h, 'snap')) {
              const r = await hitTest(ui, sel);
              expect(r.ok, `${sel} hit ${r.hit} at ${JSON.stringify(r.rect)}`).toBe(true);
            }
            const rows = await ui.evaluate(() => [...document.querySelectorAll('.hdr-row')].map((x) => [x.scrollWidth, x.clientWidth]));
            for (const [sw, cw] of rows) expect(sw, 'header row overflows').toBeLessThanOrEqual(cw + 1);
            await expect(ui.locator('.hdr .opacity input')).toHaveCount(mode === 'overlay' ? 1 : 0);
          });

          await test.step('drawing: blend, opacity, selection outline', async () => {
            const p = (await designProbe(h, { white: [0.5, 0.9], button: [0.15, 0.72] }))!;
            expect(p.pink, 'selection outline drawn').toBeGreaterThan(20);
            const [r, g, b] = p.px.white;
            if (mode === 'diff') expect(Math.max(r, g, b), `difference of two white areas is black: ${p.px.white}`).toBeLessThan(25);
            else expect(Math.min(r, g, b), `white stays white: ${p.px.white}`).toBeGreaterThan(230);
            if (mode === 'overlay') {
              const slider = ui.locator('.hdr .opacity input');
              await slider.fill('1');
              await expect.poll(async () => (await designProbe(h, { button: [0.15, 0.72] }))!.px.button[0], { message: 'opacity 1 = build colour' }).toBeGreaterThan(55);
              await slider.fill('0');
              await expect.poll(async () => (await designProbe(h, { button: [0.15, 0.72] }))!.px.button[0], { message: 'opacity 0 = design colour' }).toBeLessThan(25);
              await slider.fill('0.5');
            }
          });

          await test.step('switching modes resizes and re-snaps the window', async () => {
            if (mode === 'side') {
              await pressInPlugin(h, 'o');
              await expectSnapWidth(h, expectedWidth('overlay', W), 'O → Overlay');
              await expectOverFrame(h, 'overlay', 'O → Overlay');
              await ui.locator('.hdr .view-modes [data-value="side"]').click();
            } else {
              await ui.locator('.hdr .view-modes [data-value="side"]').click();
              await expectSnapWidth(h, W, 'back to Side by side');
              await expectOverFrame(h, 'side', 'Side by side');
              await pressInPlugin(h, key);
            }
            await expectSnapWidth(h, expectedWidth(mode, W), `back to ${mode}`);
            await expectOverFrame(h, mode, `back to ${mode}`);
          });

          await test.step('arrow keys move the build screenshot; the Align popover shows it', async () => {
            const before = mode === 'side' ? await buildEdge(h) : null;
            await pressInPlugin(h, 'ArrowRight', 5);
            if (mode === 'side') {
              await expect.poll(async () => Math.abs((await buildEdge(h))! - before! - 5 * zoom), { message: 'build pane moved by 5 design px' }).toBeLessThanOrEqual(1);
            }
            const pop = await openAlign(h);
            await expect(pop.locator('.align-readout')).toContainText('x 5');
            await page.keyboard.press('Escape');
            await expect(pop).toHaveCount(0);
            await pressInPlugin(h, 'ArrowLeft', 5);
            await expectOverFrame(h, mode, 'after moving back');
          });
        });
      }
    }
  }

  test('without a build screenshot Overlay / Difference are disabled', async ({ page }) => {
    const h = await openHarness(page, { ...snapCompareOptions('overlay', 640, 1), withShot: false });
    for (const m of ['overlay', 'diff']) {
      const b = h.ui.locator(`.hdr .view-modes [data-value="${m}"]`);
      await expect(b).toBeDisabled();
      await expect(b).toHaveAttribute('title', 'Add a screenshot first');
    }
    await expect(h.ui.locator('.hdr .view-modes [data-value="side"]')).toHaveAttribute('aria-pressed', 'true');
    await expectSnapWidth(h, 640, 'two panes');
    await pressInPlugin(h, 'o');
    await page.waitForTimeout(400);
    await expectSnapWidth(h, 640, 'O does nothing');
    await expect(h.ui.locator('.hdr [aria-label="Align"]')).toBeDisabled();
  });

  test('the compare view is remembered per placement', async ({ page }) => {
    const h = await openHarness(page, snapCompareOptions('side', 640, 1));
    await h.ui.locator('.hdr .view-modes [data-value="overlay"]').click();
    await expectSnapWidth(h, 320, 'Overlay in Snap');
    await choose(h, 'float');
    await expect(h.ui.locator('.compare .seg [data-value="side"], .view-modes [data-value="side"]').first()).toHaveAttribute('aria-pressed', 'true');
    await choose(h, 'snap');
    await expect(h.ui.locator('.hdr .view-modes [data-value="overlay"]')).toHaveAttribute('aria-pressed', 'true');
    await expectSnapWidth(h, 320, 'Overlay again in Snap');
    await expectOverFrame(h, 'overlay', 'Overlay again');
    expect((await h.storage<{ compareModes: Record<string, string> }>('defaults')).compareModes).toMatchObject({ snap: 'overlay', float: 'side' });
  });
});

/** Build pane: x of the blue button's left edge (CSS px), or null. */
async function buildEdge(h: Harness) {
  return h.ui.evaluate(() => {
    const c = document.querySelector('.snap-pane.build canvas') as HTMLCanvasElement | null;
    if (!c) return null;
    const ctx = c.getContext('2d')!;
    const sx = c.width / c.getBoundingClientRect().width;
    const img = ctx.getImageData(0, 0, c.width, c.height).data;
    const blue = (x: number, y: number) => { const i = (y * c.width + x) * 4; return img[i] < 90 && img[i + 1] > 120 && img[i + 2] > 220; };
    for (let y = Math.floor(c.height * 0.5); y < c.height; y++) {
      for (let x = 0; x < c.width; x++) if (blue(x, y)) return x / sx;
    }
    return null;
  });
}
