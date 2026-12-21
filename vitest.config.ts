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
        define: { 'import.meta.env.APP_EDITION': JSON.stringify('full') },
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
      include: ['**/src/**/*.ts'],
      exclude: ['**/test/**', '**/*.d.ts', '**/node_modules/**'],
      reporter: ['text', 'html'],
    },
  },
});
