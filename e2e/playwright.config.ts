import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? 'github' : 'list',
  // Baselines are created on first run and compared afterwards (see docs/DECISIONS.md).
  updateSnapshots: 'missing',
  snapshotPathTemplate: '{testDir}/__screenshots__/{platform}/{arg}{ext}',
});
