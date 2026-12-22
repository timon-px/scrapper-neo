// PART 10 §7 security checklist, verified in the running app: web preferences of every window,
// the renderer CSP, no Node access, and the capture and preview partitions.
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { startSites, type SiteServers } from '../../packages/engine/test/helpers/sites';
import { captureStatic, launch, type Launched } from './support/app';

let sites: SiteServers;
let l: Launched;

test.beforeAll(async () => {
  sites = await startSites();
});
test.afterAll(() => sites.close());
test.beforeEach(async () => {
  l = await launch();
});
test.afterEach(() => l.close());

interface ContentsInfo {
  url: string;
  sandbox: boolean | undefined;
  contextIsolation: boolean | undefined;
  nodeIntegration: boolean | undefined;
  webSecurity: boolean | undefined;
  persistent: boolean;
  downloadGuards: number;
}

/** Every webContents of the app with its effective preferences and session. */
function allContents(app: ElectronApplication): Promise<ContentsInfo[]> {
  return app.evaluate(({ webContents }) =>
    webContents
      .getAllWebContents()
      .filter((wc) => !wc.getURL().startsWith('devtools:'))
      .map((wc) => {
        // Typed locally: Playwright's bundled Electron typings do not include it.
        const p =
          (
            wc as unknown as {
              getLastWebPreferences(): Record<string, boolean | undefined> | null;
            }
          ).getLastWebPreferences() ?? {};
        return {
          url: wc.getURL(),
          sandbox: p.sandbox,
          contextIsolation: p.contextIsolation,
          nodeIntegration: p.nodeIntegration,
          webSecurity: p.webSecurity,
          persistent: wc.session.isPersistent(),
          downloadGuards: wc.session.listenerCount('will-download'),
        };
      }),
  );
}

/** Permission states as the page sees them (the session's permission check handler decides). */
function permissions(page: Page) {
  return page.evaluate(async () => {
    const out: Record<string, string> = {};
    for (const name of ['geolocation', 'notifications', 'camera', 'clipboard-read']) {
      const nav = (
        globalThis as unknown as {
          navigator: { permissions: { query(d: { name: string }): Promise<{ state: string }> } };
        }
      ).navigator;
      out[name] = (await nav.permissions.query({ name })).state;
    }
    return out;
  });
}
const ALL_DENIED = {
  geolocation: 'denied',
  notifications: 'denied',
  camera: 'denied',
  'clipboard-read': 'denied',
};

/**
 * What a page can reach: Node globals and the preload bridges; and whether the CSP blocks inline
 * scripts and code from strings. Playwright's own evaluation is exempt from the CSP, so the
 * probes run as page code: an injected inline script and a string timer, which fire later.
 */
function pageReach(page: Page) {
  return page.evaluate(async () => {
    // The E2E project has no DOM typings: describe the few page globals used here.
    interface El {
      textContent: string | null;
      append(child: El): void;
    }
    const g = globalThis as unknown as Record<string, unknown> & {
      document: { createElement(tag: string): El; head: El };
      addEventListener(type: string, fn: (e: { originalPolicy: string }) => void): void;
    };
    let policy = '';
    g.addEventListener('securitypolicyviolation', (e) => {
      policy = e.originalPolicy;
    });
    const s = g.document.createElement('script');
    s.textContent = 'globalThis.__inlineRan = true';
    g.document.head.append(s);
    (setTimeout as unknown as (code: string, ms: number) => void)(
      'globalThis.__stringCodeRan = true',
      0,
    );
    await new Promise((r) => setTimeout(r, 100));
    return {
      require: typeof g.require,
      process: typeof g.process,
      ipcRenderer: typeof g.ipcRenderer,
      apiKeys: g.api ? Object.keys(g.api as object).sort() : [],
      bridges: ['api', 'captureApi', 'previewApi'].filter((k) => k in g),
      inlineScriptBlocked: g.__inlineRan !== true,
      stringCodeBlocked: g.__stringCodeRan !== true,
      policy,
    };
  });
}

/** App windows (bundle pages) and page views (captured or previewed sites). */
function checkContents(infos: ContentsInfo[]) {
  for (const c of infos) {
    expect(c, c.url).toMatchObject({
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    });
  }
  const pageViews = infos.filter((c) => !c.url.includes('/renderer/'));
  expect(pageViews.length).toBeGreaterThanOrEqual(1);
  for (const c of pageViews) {
    // In-memory partition with downloads cancelled.
    expect(c.persistent, c.url).toBe(false);
    expect(c.downloadGuards, c.url).toBeGreaterThan(0);
  }
}

const appPage = {
  require: 'undefined',
  process: 'undefined',
  ipcRenderer: 'undefined',
  inlineScriptBlocked: true,
  stringCodeBlocked: true,
};

test('SEC: hardened windows, CSP, no Node, isolated partitions (security checklist)', async () => {
  const { app, page } = l;

  // Main window: only window.api; the CSP refuses inline and string code, without unsafe-eval.
  const main = await pageReach(page);
  expect(main).toMatchObject({
    ...appPage,
    bridges: ['api'],
    apiKeys: ['invoke', 'on', 'pathForFile', 'platform'],
  });
  expect(main.policy).toContain("script-src 'self'");
  expect(main.policy).not.toContain('unsafe-eval');

  // Capture window: toolbar view and page view.
  await page.getByRole('radio', { name: 'Interactive' }).click();
  const spa = `${sites.main.origin}/spa/index.html`;
  await page.getByLabel('Page address').fill(spa);
  const toolbarEvent = app.waitForEvent('window', (p) => p.url().includes('/renderer/capture/'));
  await page.getByRole('button', { name: /Open capture browser/ }).click();
  const toolbar = await toolbarEvent;
  await expect.poll(() => app.windows().some((p) => p.url().startsWith(spa))).toBe(true);
  const view = app.windows().find((p) => p.url().startsWith(spa))!;
  await expect(view.locator('#state')).toHaveText('state-home');

  // Each toolbar gets only its own bridge; the captured page gets none (so it cannot call any
  // channel; the router also rejects its sender, see ipc.test.ts).
  expect(await pageReach(toolbar)).toMatchObject({ ...appPage, bridges: ['captureApi'] });
  expect(await pageReach(view)).toMatchObject({
    require: 'undefined',
    process: 'undefined',
    bridges: [],
  });
  expect(await permissions(view)).toEqual(ALL_DENIED);
  checkContents(await allContents(app));

  // A popup from the captured page loads in place: no new window (CAP-1, security checklist).
  const windowsBefore = app.windows().length;
  const target = `${sites.main.origin}/recover/index.html`;
  // Deferred: the navigation would otherwise destroy the context before evaluate returns.
  await view.evaluate((url) => {
    const g = globalThis as unknown as {
      open(u: string): unknown;
      setTimeout(fn: () => void, ms: number): unknown;
    };
    g.setTimeout(() => g.open(url), 0);
  }, target);
  await expect.poll(() => view.url()).toBe(target);
  expect(app.windows().length).toBe(windowsBefore);

  // No snapshots yet: Discard on the job detail closes the capture window without a prompt.
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByText('Cancelled', { exact: true }).first()).toBeVisible();

  // Preview window of a finished capture.
  await page.keyboard.press('ControlOrMeta+1');
  await page.getByRole('radio', { name: 'Static' }).click();
  await captureStatic(page, `${sites.main.origin}/recover/index.html`, /^Partial$/);
  const previewEvent = app.waitForEvent('window', (p) => p.url().includes('/renderer/preview/'));
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  const previewToolbar = await previewEvent;
  await expect(
    previewToolbar.getByRole('button', { name: /Remote requests blocked/ }),
  ).toBeVisible();
  expect(await pageReach(previewToolbar)).toMatchObject({ ...appPage, bridges: ['previewApi'] });
  const previewPage = app
    .windows()
    .find((p) => p.url().startsWith('file:') && !p.url().includes('/renderer/'))!;
  expect(await permissions(previewPage)).toEqual(ALL_DENIED);
  checkContents(await allContents(app));
});
