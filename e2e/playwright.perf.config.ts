import { defineConfig } from '@playwright/test';

// PART 10 §6 app-level performance checks (`pnpm perf:e2e`); timings depend on the machine.
export default defineConfig({
  testDir: './perf',
  timeout: 180_000,
  workers: 1,
  // One retry: under the big job's download load the dev machine occasionally shows a long task
  // with no script over 5 ms behind it (CPU contention). A real regression is attributed in the
  // "long animation frames" line and fails both attempts (see docs/DECISIONS.md).
  retries: 1,
  reporter: 'list',
});
