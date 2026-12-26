import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

const outDir = (part: string) => resolve(__dirname, 'out', part);
const workspacePackages = ['@scrapper/contracts', '@scrapper/engine', '@scrapper/i18n'];
const bundledMainDeps = ['zod', 'drizzle-orm', 'ulid', 'i18next'];

export default defineConfig({
  main: {
    build: {
      outDir: outDir('main'),
      // PART 10 §6 start-up: bundling these pure-JS dependencies replaces hundreds of small file
      // reads at launch with one chunk (zod and drizzle took ~200 ms to load from node_modules).
      externalizeDeps: { exclude: [...workspacePackages, ...bundledMainDeps] },
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/main/index.ts'),
          // utilityProcess entry (ARCH-2).
          'engine-host': resolve(__dirname, 'src/engine-host/index.ts'),
        },
      },
    },
  },
  preload: {
    build: {
      outDir: outDir('preload'),
      externalizeDeps: { exclude: workspacePackages },
      rollupOptions: {
        input: {
          app: resolve(__dirname, 'src/preload/app.ts'),
          capture: resolve(__dirname, 'src/preload/capture.ts'),
          preview: resolve(__dirname, 'src/preload/preview.ts'),
        },
        // Sandboxed preloads must be CommonJS.
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    plugins: [react(), tailwindcss()],
    build: {
      outDir: outDir('renderer'),
      // PART 10 §6 start-up: the renderer parses ~40 % less JavaScript when minified.
      minify: true,
      rollupOptions: {
        input: {
          app: resolve(__dirname, 'src/renderer/app/index.html'),
          // ARCH-4: the capture window's toolbar view.
          capture: resolve(__dirname, 'src/renderer/capture/index.html'),
          // PRV: the preview window's top strip.
          preview: resolve(__dirname, 'src/renderer/preview/index.html'),
        },
      },
    },
  },
});
