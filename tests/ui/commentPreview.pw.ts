import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { openHarness } from './harness';

const SHOTS = resolve(dirname(fileURLToPath(import.meta.url)), '../../docs/ui-review');

test('Add snag shows a live preview of the exact Figma comment', async ({ page }) => {
  const h = await openHarness(page, { seed: { defaults: { v: 2, placementOnOpen: 'float', commentDetail: 'full' } } });
  const ui = h.ui;
  await ui.locator('.hdr .add').click();
  const sheet = ui.locator('.sheet');
  await expect(sheet).toBeVisible();
  await sheet.locator('summary', { hasText: 'Comment preview' }).click();
  const pre = sheet.locator('pre.comment-preview');
  await sheet.locator('textarea').fill('Button is lighter than the design');
  await expect(pre).toContainText('Button is lighter than the design\n\n──────────\nOff-design · ');
  const text = (await pre.textContent())!;
  const lines = text.split('\n');
  expect(lines.at(-1)).toBe('SNAG-?');
  expect(lines).toContain('Design:');
  expect(lines.some((l) => l.startsWith('Size: '))).toBe(true);
  // Severity and Expected update it live.
  await sheet.locator('[aria-label="Severity"] button', { hasText: 'Broken' }).click();
  await expect(pre).toContainText('\nBroken · ');
  await sheet.locator('summary', { hasText: /^Details/ }).click();
  await sheet.locator('.chip', { hasText: /^\+ / }).click();
  await expect(pre).not.toContainText('Design:');
  await expect(sheet).toContainText('Details: Full (change in Settings)');
  await sheet.locator('.sheet-body, .field').first().evaluate((el) => el.closest('.sheet')?.querySelector('pre')?.scrollIntoView());
  await page.locator('#win').screenshot({ path: `${SHOTS}/comment-preview.png` });
});
