/// <reference types="vite/client" />
import type { PreloadApi } from '../preload/types';

declare global {
  interface Window {
    api: PreloadApi;
    /** Capture toolbar only. */
    captureApi: PreloadApi;
  }
  interface ImportMetaEnv {
    readonly APP_EDITION: 'full' | 'uniqueizer';
  }
}
export {};
