import { app, session, shell, type WebContents } from 'electron';

const PROD_CSP =
  "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; " +
  "script-src 'self'; connect-src 'self'; font-src 'self'";

// The Vite dev server needs an inline React-refresh preamble and a websocket for HMR.
const DEV_CSP =
  "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; " +
  "script-src 'self' 'unsafe-inline'; connect-src 'self' ws: http://localhost:*; font-src 'self'";

export function isAppUrl(url: string): boolean {
  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (devUrl && url.startsWith(devUrl)) return true;
  return url.startsWith('file://') && url.includes('/renderer/');
}

/** Applies the renderer CSP to the default session (app windows only). */
export function installContentSecurityPolicy(): void {
  const csp = app.isPackaged || !process.env.ELECTRON_RENDERER_URL ? PROD_CSP : DEV_CSP;
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [csp] },
    });
  });
}

/** Navigation guards for app-owned windows (security model §3). */
export function hardenAppWebContents(contents: WebContents): void {
  contents.on('will-navigate', (event, url) => {
    if (!isAppUrl(url)) event.preventDefault();
  });
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
}
