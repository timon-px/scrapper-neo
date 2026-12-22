import { defineConfig } from 'vitest/config';

// PART 10 §6: engine performance checks, kept out of `pnpm test` (timings depend on the machine).
export default defineConfig({
  test: {
    root: './packages/engine',
    include: ['test/perf/**/*.perf.ts'],
    testTimeout: 60_000,
    fileParallelism: false,
    reporters: ['default'],
  },
});
