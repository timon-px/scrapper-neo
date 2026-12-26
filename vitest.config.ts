import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'contracts',
          root: './packages/contracts',
          include: ['test/**/*.test.ts'],
        },
      },
      {
        test: {
          name: 'i18n',
          root: './packages/i18n',
          include: ['test/**/*.test.ts'],
        },
      },
      {
        test: {
          name: 'engine',
          root: './packages/engine',
          include: ['test/**/*.test.ts'],
          testTimeout: 30_000,
          hookTimeout: 30_000,
        },
      },
      {
        test: {
          name: 'desktop-main',
          root: './apps/desktop',
          include: ['test/main/**/*.test.ts'],
          passWithNoTests: true,
        },
      },
      {
        plugins: [react()],
        test: {
          name: 'desktop-renderer',
          root: './apps/desktop',
          include: ['test/renderer/**/*.test.{ts,tsx}'],
          environment: 'jsdom',
          setupFiles: ['./test/renderer/setup.ts'],
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['**/src/**/*.{ts,tsx}'],
      exclude: [
        '**/test/**',
        '**/*.d.ts',
        '**/node_modules/**',
        // Runs only inside a real Electron process; covered by the E2E journeys instead.
        'apps/desktop/src/main/index.ts',
        'apps/desktop/src/main/bootstrap.ts',
        'apps/desktop/src/main/windows.ts',
        'apps/desktop/src/main/logger.ts',
        'apps/desktop/src/main/capture/window.ts',
        'apps/desktop/src/main/preview/window.ts',
        'apps/desktop/src/main/jobs/utility-host.ts',
        'apps/desktop/src/engine-host/index.ts',
        'apps/desktop/src/preload/**',
        'apps/desktop/src/renderer/*/main.tsx',
        // Declarations only (types and the Drizzle table definitions).
        '**/types.ts',
        'apps/desktop/src/main/db/schema.ts',
      ],
      reporter: ['text-summary', 'html', 'json-summary'],
      // PART 10 §1: engine modules ≥ 90 % lines and branches; ≥ 85 % lines overall.
      thresholds: {
        lines: 85,
        'packages/engine/src/{url,assets,css,html,uniqueize}/**': { lines: 90, branches: 90 },
        'packages/engine/src/fs/names.ts': { lines: 90, branches: 90 },
      },
    },
  },
});
