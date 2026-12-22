import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

const edition = process.env.APP_EDITION === 'uniqueizer' ? 'uniqueizer' : 'full';
const full = edition === 'full';
/** Each edition builds into its own folder so both can be packaged and tested side by side. */
export const outRoot = full ? 'out' : 'out-uniqueizer';
const outDir = (part: string) => resolve(__dirname, outRoot, part);
const workspacePackages = ['@scrapper/contracts', '@scrapper/engine'];
const bundledMainDeps = ['zod', 'drizzle-orm', 'ulid'];

const define = {
  'import.meta.env.APP_EDITION': JSON.stringify(edition),
};

export default defineConfig({
  main: {
    define,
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
    define,
    build: {
      outDir: outDir('preload'),
      externalizeDeps: { exclude: workspacePackages },
      rollupOptions: {
        input: {
          app: resolve(__dirname, 'src/preload/app.ts'),
          // ED-1: the capture and preview windows exist in the Full edition only.
          ...(full
            ? {
                capture: resolve(__dirname, 'src/preload/capture.ts'),
                preview: resolve(__dirname, 'src/preload/preview.ts'),
              }
            : {}),
        },
        // Sandboxed preloads must be CommonJS.
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    define,
    plugins: [react(), tailwindcss()],
    build: {
      outDir: outDir('renderer'),
      // PART 10 §6 start-up: the renderer parses ~40 % less JavaScript when minified.
      minify: true,
      rollupOptions: {
        input: {
          app: resolve(__dirname, 'src/renderer/app/index.html'),
          ...(full
            ? {
                // ARCH-4: the capture window's toolbar view.
                capture: resolve(__dirname, 'src/renderer/capture/index.html'),
                // PRV: the preview window's top strip.
                preview: resolve(__dirname, 'src/renderer/preview/index.html'),
              }
            : {}),
        },
      },
    },
  },
});
