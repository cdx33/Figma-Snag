import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { cellOptions, dragHandle, type Harness, hitTest, insideWindow, openHarness, type Placement } from './harness';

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
  const full = (await h.ui.locator('.hdr .placement [data-mode]').count()) > 0;
  return [
    '.hdr .tab:nth-child(1)', '.hdr .tab:nth-child(2)',
    ...(full ? ['float', 'dock', 'snap'].map((m) => `.hdr .placement [data-mode="${m}"]`) : ['.hdr .placement-btn']),
    '.hdr [aria-label="Settings"]',
    '.hdr [aria-label="Screenshot platform"] button:nth-child(1)', '.hdr [aria-label="Screenshot platform"] button:nth-child(2)',
    '.hdr .help-btn', '.hdr .add',
    ...(placement === 'snap' ? ['.hdr .snap-follow .switch', '.hdr [aria-label="Re-snap"]', '.hdr [aria-label="Fine-tune"]'] : []),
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
        for (const dir of DIRS) {
          const a = await h.win();
          // Shrink when there's room, otherwise grow (at 320 px the window can only grow wider).
          const hx = dir.includes('e') ? 1 : dir.includes('w') ? -1 : 0;
          const vy = dir.includes('s') ? 1 : dir.includes('n') ? -1 : 0;
          const growX = a.width - 40 < 320;
          const growY = a.height - 40 < minH || (placement === 'dock' && vy === 1 ? false : false);
          const dx = hx * (growX ? 40 : -40), dy = vy * (growY ? 40 : -40);
          await dragHandle(h, dir, dx, dy);
          const b = await h.win();
          const msg = `${dir} drag (${dx},${dy}): ${JSON.stringify(a)} → ${JSON.stringify(b)}`;
          const snapLeftClamp = placement === 'snap' && hx < 0 && growX; // can't grow past the frame's left edge
          const snapTopClamp = placement === 'snap' && vy < 0 && growY;
          if (hx) {
            if (!snapLeftClamp) expect(Math.abs(b.width - a.width), msg).toBeGreaterThanOrEqual(38);
            if (hx < 0) expect(Math.abs(b.x + b.width - (a.x + a.width)), `right edge fixed: ${msg}`).toBeLessThanOrEqual(1);
          } else expect(b.width, msg).toBe(a.width);
          if (vy) {
            if (!snapTopClamp) expect(Math.abs(b.height - a.height), msg).toBeGreaterThanOrEqual(38);
            if (vy < 0) expect(Math.abs(b.y + b.height - (a.y + a.height)), `bottom edge fixed: ${msg}`).toBeLessThanOrEqual(1);
          } else expect(b.height, msg).toBe(a.height);
          if (placement === 'snap') {
            const al = await snapAlignment(h);
            expect(al, 'design pane').not.toBeNull();
            expect(Math.abs(al!.dx), `design x aligned after ${dir}`).toBeLessThanOrEqual(1.5);
            expect(Math.abs(al!.dy), `design y aligned after ${dir}`).toBeLessThanOrEqual(1.5);
          }
        }
        if (placement === 'snap') await expect(ui.locator('.hdr .snap-follow input')).not.toBeChecked();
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
