import { app, session, shell, type WebContents } from 'electron';

const PROD_CSP =
  "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; " +
  "script-src 'self'; connect-src 'self'; font-src 'self'";

// The Vite dev server needs an inline React-refresh preamble and a websocket for HMR.
const DEV_CSP =
  "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; " +
  "script-src 'self' 'unsafe-inline'; connect-src 'self' ws: http://localhost:*; font-src 'self'";

/**
 * The electron-vite dev server URL. Packaged builds ignore the variable: otherwise anyone who can
 * set an environment variable could load a remote page with the app's IPC privileges.
 */
export function rendererDevUrl(): string | undefined {
  return app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL || undefined;
}

/** True for a page of the local renderer bundle `entry` (`app`, `capture` or `preview`). */
function isBundleUrl(url: string, entry: 'app' | 'capture' | 'preview'): boolean {
  const devUrl = rendererDevUrl();
  if (devUrl && url.startsWith(`${devUrl}/${entry}/`)) return true;
  return url.startsWith('file://') && url.includes(`/renderer/${entry}/`);
}

/** The main window's renderer (app channels and events). */
export function isAppUrl(url: string): boolean {
  return isBundleUrl(url, 'app');
}

/** The capture window's toolbar (ARCH-4). */
export function isCaptureToolbarUrl(url: string): boolean {
  return isBundleUrl(url, 'capture');
}

export function isPreviewToolbarUrl(url: string): boolean {
  return isBundleUrl(url, 'preview');
}

/** Applies the renderer CSP to the default session (app windows only). */
export function installContentSecurityPolicy(): void {
  const csp = rendererDevUrl() ? DEV_CSP : PROD_CSP;
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [csp] },
    });
  });
}

/** Navigation guards for app-owned windows (security model §3). */
export function hardenAppWebContents(
  contents: WebContents,
  isOwnUrl: (url: string) => boolean = isAppUrl,
): void {
  contents.on('will-navigate', (event, url) => {
    if (!isOwnUrl(url)) event.preventDefault();
  });
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
}
