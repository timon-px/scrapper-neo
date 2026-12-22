import { beforeEach, describe, expect, it, vi } from 'vitest';

// A minimal Electron stand-in: packaging state, the default session and shell.
const electron = vi.hoisted(() => ({
  app: { isPackaged: false },
  headersListener: undefined as
    | undefined
    | ((
        d: { responseHeaders?: Record<string, string[]> },
        cb: (r: { responseHeaders: Record<string, string[]> }) => void,
      ) => void),
  openExternal: vi.fn(() => Promise.resolve()),
}));
vi.mock('electron', () => ({
  app: electron.app,
  session: {
    defaultSession: {
      webRequest: {
        onHeadersReceived: (l: typeof electron.headersListener) => {
          electron.headersListener = l;
        },
      },
    },
  },
  shell: { openExternal: electron.openExternal },
}));

const security = await import('../../src/main/security');

function cspFor(): string {
  security.installContentSecurityPolicy();
  let csp = '';
  electron.headersListener!({ responseHeaders: { 'X-Other': ['1'] } }, (r) => {
    expect(r.responseHeaders['X-Other']).toEqual(['1']);
    csp = r.responseHeaders['Content-Security-Policy']![0]!;
  });
  return csp;
}

beforeEach(() => {
  electron.app.isPackaged = false;
  vi.unstubAllEnvs();
  vi.stubEnv('ELECTRON_RENDERER_URL', '');
  electron.openExternal.mockClear();
});

describe('renderer origin checks (ARCH-4)', () => {
  it('accepts only the matching bundle entry from file://', () => {
    const app =
      'file:///C:/Program%20Files/Scrapper/resources/app.asar/out/renderer/app/index.html';
    expect(security.isAppUrl(app)).toBe(true);
    expect(security.isCaptureToolbarUrl(app)).toBe(false);
    expect(security.isCaptureToolbarUrl(app.replace('/app/', '/capture/'))).toBe(true);
    expect(security.isPreviewToolbarUrl(app.replace('/app/', '/preview/'))).toBe(true);
    expect(security.isAppUrl('https://evil.test/renderer/app/index.html')).toBe(false);
    expect(security.isAppUrl('http://localhost:5173/app/index.html')).toBe(false);
  });

  it('accepts the dev server only in development builds', () => {
    vi.stubEnv('ELECTRON_RENDERER_URL', 'http://localhost:5173');
    expect(security.rendererDevUrl()).toBe('http://localhost:5173');
    expect(security.isAppUrl('http://localhost:5173/app/index.html')).toBe(true);
    electron.app.isPackaged = true;
    expect(security.rendererDevUrl()).toBeUndefined();
    expect(security.isAppUrl('http://localhost:5173/app/index.html')).toBe(false);
  });
});

describe('content security policy (SEC-3)', () => {
  it('packaged builds get the production CSP without unsafe-eval or inline scripts', () => {
    vi.stubEnv('ELECTRON_RENDERER_URL', 'http://localhost:5173');
    electron.app.isPackaged = true;
    const csp = cspFor();
    expect(csp).toContain("script-src 'self';");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).not.toContain('ws:');
  });

  it('development adds only what HMR needs', () => {
    vi.stubEnv('ELECTRON_RENDERER_URL', 'http://localhost:5173');
    const csp = cspFor();
    expect(csp).toContain("script-src 'self' 'unsafe-inline'");
    expect(csp).not.toContain('unsafe-eval');
  });
});

describe('navigation guards (security model §3)', () => {
  function contents() {
    const handlers: Record<string, (e: { preventDefault: () => void }, url: string) => void> = {};
    let openHandler: ((d: { url: string }) => { action: string }) | undefined;
    const wc = {
      on: (name: string, fn: (typeof handlers)[string]) => {
        handlers[name] = fn;
      },
      setWindowOpenHandler: (fn: typeof openHandler) => {
        openHandler = fn;
      },
    };
    return { wc, handlers, open: (url: string) => openHandler!({ url }) };
  }

  it('blocks navigation away from the bundle and denies new windows', () => {
    const c = contents();
    security.hardenAppWebContents(c.wc as never);
    const prevent = vi.fn();
    c.handlers['will-navigate']!({ preventDefault: prevent }, 'https://evil.test/');
    expect(prevent).toHaveBeenCalledTimes(1);
    c.handlers['will-navigate']!(
      { preventDefault: prevent },
      'file:///x/out/renderer/app/index.html#/history',
    );
    expect(prevent).toHaveBeenCalledTimes(1);

    expect(c.open('https://docs.test/help')).toEqual({ action: 'deny' });
    expect(electron.openExternal).toHaveBeenCalledWith('https://docs.test/help');
    expect(c.open('file:///C:/secret.txt')).toEqual({ action: 'deny' });
    expect(c.open('javascript:alert(1)')).toEqual({ action: 'deny' });
    expect(electron.openExternal).toHaveBeenCalledTimes(1);
  });

  it('uses a custom origin check for toolbars', () => {
    const c = contents();
    security.hardenAppWebContents(c.wc as never, security.isCaptureToolbarUrl);
    const prevent = vi.fn();
    c.handlers['will-navigate']!(
      { preventDefault: prevent },
      'file:///x/out/renderer/app/index.html',
    );
    expect(prevent).toHaveBeenCalled();
  });
});
