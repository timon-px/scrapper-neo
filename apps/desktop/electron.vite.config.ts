import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

const edition = process.env.APP_EDITION === 'uniqueizer' ? 'uniqueizer' : 'full';
const workspacePackages = ['@scrapper/contracts', '@scrapper/engine'];

const define = {
  'import.meta.env.APP_EDITION': JSON.stringify(edition),
};

export default defineConfig({
  main: {
    define,
    build: {
      externalizeDeps: { exclude: workspacePackages },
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
    define,
    plugins: [react(), tailwindcss()],
    build: {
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
