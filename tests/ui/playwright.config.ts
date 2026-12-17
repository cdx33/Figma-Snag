import { defineConfig } from '@playwright/test';

// UI harness: the real dist/ui.html + dist/code.js in a fake Figma page (see harness.ts).
// Run with `npm run test:ui` (builds first). Locally, once: `npx playwright install chromium`.
export default defineConfig({
  testDir: '.',
  testMatch: '**/*.pw.ts',
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  timeout: 60_000,
  reporter: [['list']],
  use: {
    browserName: 'chromium',
    viewport: { width: 1600, height: 1100 },
    deviceScaleFactor: 2,
    trace: 'off',
  },
});
