import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Locator,
  type Page,
} from '@playwright/test';
import { startHttpProxy, type ProxyFixture } from '../../packages/engine/test/helpers/proxy';
import { startSites, type SiteServers } from '../../packages/engine/test/helpers/sites';

const appDir = resolve(import.meta.dirname, '../../apps/desktop');

interface ApiResult<T> {
  ok: boolean;
  data: T;
  error?: { code: string; message: string };
}

function invoke<T = unknown>(page: Page, channel: string, input?: unknown): Promise<ApiResult<T>> {
  return page.evaluate(
    ([c, i]) =>
      (
        globalThis as unknown as {
          api: { invoke: (c: string, i?: unknown) => Promise<ApiResult<T>> };
        }
      ).api.invoke(c as string, i),
    [channel, input] as const,
  );
}

let sites: SiteServers;
let profile: string;
let work: string;
let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  sites = await startSites();
});
test.afterAll(async () => {
  await sites.close();
});

test.beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), 'scrapper-e2e-interactive-'));
  work = await mkdtemp(join(tmpdir(), 'scrapper-e2e-out-'));
  app = await electron.launch({
    args: [
      appDir,
      `--user-data-dir=${profile}`,
      // Linux CI has no desktop session, so Chromium would not pick the keyring the workflow
      // starts; CAP-1 stores the proxy password with safeStorage.
      ...(process.platform === 'linux' ? ['--password-store=gnome-libsecret'] : []),
    ],
  });
  page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  await invoke(page, 'settings.update', {
    section: 'general',
    patch: { confirmResponsibleUse: true, defaultOutputDir: work },
  });
  await page.reload();
  await expect(page.getByLabel('Save to')).toHaveValue(work);
});
test.afterEach(async () => {
  await app.close();
  await rm(profile, { recursive: true, force: true });
  await rm(work, { recursive: true, force: true });
});

const spaUrl = () => `${sites.main.origin}/spa/index.html`;

/** Starts an interactive capture from the Capture screen; returns the toolbar and page views. */
async function openCaptureWindow(url: string, opts: { computedStyles?: boolean } = {}) {
  await page.getByRole('radio', { name: 'Interactive' }).click();
  if (opts.computedStyles) await page.getByLabel('Capture computed styles').click();
  await page.getByLabel('Page address').fill(url);
  const toolbarEvent = app.waitForEvent('window', (p) => p.url().includes('/renderer/capture/'));
  await page.getByRole('button', { name: /Open capture browser/ }).click();
  const toolbar = await toolbarEvent;
  await expect(page).toHaveURL(/#\/jobs\/[0-9A-Z]{26}$/);
  await expect(
    page.getByText('Waiting for you to capture pages in the capture window'),
  ).toBeVisible();
  await expect.poll(() => app.windows().some((p) => p.url().startsWith(url))).toBe(true);
  const view = app.windows().find((p) => p.url().startsWith(url))!;
  try {
    await expect(view.locator('#state')).toHaveText('state-home');
  } catch (e) {
    // Show what the view loaded instead (an error page, a proxy response…).
    const html = await view.content().catch((err: Error) => `(no content: ${err.message})`);
    const status = await toolbar
      .getByRole('status')
      .textContent()
      .catch(() => '?');
    throw new Error(
      `${(e as Error).message}
view: ${view.url()}
toolbar status: ${status}
html: ${html.slice(0, 2000)}`,
    );
  }
  await expect(toolbar.getByRole('status')).toHaveText('Ready');
  return { toolbar, view };
}

/**
 * Clicks a toolbar control that closes the capture window. The window (and the toolbar page with
 * it) can close before Playwright's click returns; that is the expected outcome, not a failure.
 */
async function clickClosingToolbar(toolbar: Page, target: Locator) {
  const closed = toolbar.waitForEvent('close');
  await target.click().catch((e: unknown) => {
    if (!toolbar.isClosed()) throw e;
  });
  await closed;
}

/**
 * Sends a key to a view as native input. Playwright's CDP key events skip Electron's
 * `before-input-event` (where Ctrl/Cmd+B is handled) and need a natively focused view; this does not.
 */
async function sendKey(urlPrefix: string, keyCode: string, mod = false) {
  await app.evaluate(
    ({ webContents }, [prefix, key, withMod]) => {
      const wc = webContents.getAllWebContents().find((w) => w.getURL().startsWith(prefix));
      if (!wc) throw new Error(`No view at ${prefix}`);
      wc.focus();
      const modifiers = withMod
        ? ([process.platform === 'darwin' ? 'meta' : 'control'] as Array<'meta' | 'control'>)
        : [];
      wc.sendInputEvent({ type: 'keyDown', keyCode: key, modifiers });
      wc.sendInputEvent({ type: 'keyUp', keyCode: key, modifiers });
    },
    [urlPrefix, keyCode, mod] as const,
  );
}

const pressSnapshotShortcut = (urlPrefix: string) => sendKey(urlPrefix, 'B', true);

/** Closes the capture window like the OS close button does (the close event is cancellable). */
async function closeCaptureWindowFromOs() {
  await app.evaluate(({ BaseWindow, BrowserWindow }) => {
    const main = new Set(BrowserWindow.getAllWindows().map((w) => w.id));
    for (const w of BaseWindow.getAllWindows()) if (!main.has(w.id)) w.close();
  });
}

async function jobFolder(): Promise<string> {
  const folders = await readdir(work);
  expect(folders).toHaveLength(1);
  return join(work, folders[0]!);
}

test('journey 4: three states, one duplicate press, Finish → three pages', async () => {
  const { toolbar, view } = await openCaptureWindow(spaUrl());
  await expect(toolbar.getByRole('button', { name: 'Snapshots 0' })).toBeVisible();

  // State 1 (home) with the shortcut in the page view, then again: a duplicate.
  await pressSnapshotShortcut(spaUrl());
  await expect(toolbar.getByRole('status')).toHaveText('Snapshot 1 captured');
  await pressSnapshotShortcut(spaUrl());
  await expect(toolbar.getByRole('status')).toHaveText('Identical to snapshot 1 — not added');
  await expect(toolbar.getByRole('button', { name: 'Snapshots 1' })).toBeVisible();

  // State 2 (hash route) with the Capture button.
  await view.locator('#to-pricing').click();
  await expect(view.locator('#state')).toHaveText('state-pricing');
  await expect(toolbar.getByRole('status')).toHaveText('Page changed since last capture');
  await toolbar.getByRole('button', { name: /^Capture/ }).click();
  await expect(toolbar.getByRole('status')).toHaveText('Snapshot 2 captured');

  // State 3 (history API) with the shortcut in the toolbar.
  await view.locator('#to-step').click();
  await expect(view.locator('#state')).toHaveText('state-step');
  await pressSnapshotShortcut(toolbar.url());
  await expect(toolbar.getByRole('status')).toHaveText('Snapshot 3 captured');

  // The job detail mirrors the thumbnails live.
  await expect(page.getByText('3 snapshots captured')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Snapshots' }).getByRole('listitem')).toHaveCount(3);

  const axe = await new AxeBuilder({ page: toolbar }).setLegacyMode(true).analyze();
  expect(axe.violations).toEqual([]);

  // The Snapshots popover lists them; the toolbar view stretches over the page while it is open.
  await toolbar.getByRole('button', { name: 'Snapshots 3' }).click();
  const list = toolbar.getByRole('list', { name: 'Snapshots' });
  await expect(list.getByRole('listitem')).toHaveCount(3);
  await expect(list).toContainText('SPA · Step');
  await expect
    .poll(() =>
      toolbar.evaluate(() => (globalThis as unknown as { innerHeight: number }).innerHeight),
    )
    .toBeGreaterThan(48);
  // The popover is portalled to <body>, outside the main landmark (best-practice rule only).
  const open = await new AxeBuilder({ page: toolbar })
    .setLegacyMode(true)
    .disableRules(['region'])
    .analyze();
  expect(open.violations).toEqual([]);
  // Focus starts on the first delete button, whose tooltip is the top layer: Escape twice.
  // Focus starts on the first delete button, whose tooltip is the top layer: Escape twice.
  await sendKey(toolbar.url(), 'Escape');
  await expect(toolbar.getByRole('tooltip')).toBeHidden();
  await sendKey(toolbar.url(), 'Escape');
  await expect(list).toBeHidden();
  await expect
    .poll(() =>
      toolbar.evaluate(() => (globalThis as unknown as { innerHeight: number }).innerHeight),
    )
    .toBe(48);

  await clickClosingToolbar(toolbar, toolbar.getByRole('button', { name: 'Finish & process' }));
  await expect(page.getByText(/Succeeded|Partial/).first()).toBeVisible({ timeout: 30_000 });
  await expect
    .poll(() => app.windows().some((p) => p.url().includes('/renderer/capture/')))
    .toBe(false);

  const dir = await jobFolder();
  const files = await readdir(dir);
  expect(files).toEqual(expect.arrayContaining(['index.html', 'index_1.html', 'index_2.html']));
  expect(await readFile(join(dir, 'index.html'), 'utf8')).toContain('state-home');
  expect(await readFile(join(dir, 'index_1.html'), 'utf8')).toContain('state-pricing');
  const third = await readFile(join(dir, 'index_2.html'), 'utf8');
  expect(third).toContain('state-step');
  // CAP-5 / I-11: each page resolves against its own URL (fixture bytes name the request path);
  // the logo shared by all three pages is stored once.
  const assets = await readdir(join(dir, 'assets'));
  expect(assets.filter((f) => f.startsWith('logo'))).toEqual(['logo.png']);
  expect(await readFile(join(dir, 'assets', 'step.png'), 'utf8')).toBe(
    'FAKE:/spa/step/img/step.png',
  );
  expect(await readFile(join(dir, 'assets', 'home.png'), 'utf8')).toBe('FAKE:/spa/img/home.png');
  expect(third).toContain('src="./assets/step.png"');
  for (const f of ['index.html', 'index_1.html', 'index_2.html']) {
    expect(await readFile(join(dir, f), 'utf8')).toContain('src="./assets/logo.png"');
  }
  // The temp snapshot folder is gone.
  const info = await invoke<{ userDataDir: string }>(page, 'app.getInfo');
  await expect
    .poll(async () => (await readdir(join(info.data.userDataDir, 'tmp')).catch(() => [])).length)
    .toBe(0);
});

test('journey 4: closing with 0 snapshots → Capture & process → one page', async () => {
  const { toolbar, view } = await openCaptureWindow(spaUrl());
  await view.locator('#to-pricing').click();
  await expect(view.locator('#state')).toHaveText('state-pricing');

  await closeCaptureWindowFromOs();
  const dialog = toolbar.getByRole('dialog', { name: 'No snapshots yet.' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Capture the current page and process it?');
  await expect(dialog.getByRole('button', { name: 'Keep browsing' })).toBeFocused();
  await clickClosingToolbar(toolbar, dialog.getByRole('button', { name: 'Capture & process' }));

  await expect(page.getByText(/Succeeded|Partial/).first()).toBeVisible({ timeout: 30_000 });
  const dir = await jobFolder();
  const pages = (await readdir(dir)).filter((f) => f.endsWith('.html'));
  expect(pages).toEqual(['index.html']);
  expect(await readFile(join(dir, 'index.html'), 'utf8')).toContain('state-pricing');
});

test('I-12 through the window: computed styles inline CSS-in-JS and keep the cross-origin sheet', async () => {
  const { toolbar } = await openCaptureWindow(spaUrl(), { computedStyles: true });
  await toolbar.getByRole('button', { name: /^Capture/ }).click();
  await expect(toolbar.getByRole('status')).toHaveText('Snapshot 1 captured');
  await clickClosingToolbar(toolbar, toolbar.getByRole('button', { name: 'Finish & process' }));
  await expect(page.getByText(/Succeeded|Partial/).first()).toBeVisible({ timeout: 30_000 });

  const html = await readFile(join(await jobFolder(), 'index.html'), 'utf8');
  // CSS-in-JS rules exist only in the CSSOM; they are injected as one <style>.
  expect(html).toContain('.css-in-js-title { color: rgb(200, 0, 0); }');
  expect(html).toMatch(/<link[^>]+rel="stylesheet"[^>]+href="\.\/css\/remote\.css"/);
  expect(html).not.toContain('hide-when-no-script');
  expect(html).not.toContain('/spa/app.css');
  const dir = await jobFolder();
  expect(await readdir(join(dir, 'css'))).toContain('remote.css');
});

test('discard leaves no folder and cancels the job; Discard from the job detail too', async () => {
  const { toolbar } = await openCaptureWindow(spaUrl());
  await toolbar.getByRole('button', { name: /^Capture/ }).click();
  await expect(toolbar.getByRole('status')).toHaveText('Snapshot 1 captured');
  await toolbar.getByRole('button', { name: 'More actions' }).click();
  await toolbar.getByRole('menuitem', { name: 'Discard capture' }).click();
  const confirm = toolbar.getByRole('dialog', { name: 'Discard this capture?' });
  await expect(confirm).toContainText('The 1 snapshot will be deleted');
  await clickClosingToolbar(toolbar, confirm.getByRole('button', { name: 'Discard' }));

  await expect(page.getByText('Cancelled', { exact: true }).first()).toBeVisible();
  expect(await readdir(work)).toEqual([]);

  // From the job detail: no snapshots, so no confirmation.
  await page.keyboard.press('ControlOrMeta+1');
  await openCaptureWindow(spaUrl());
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByText('Cancelled', { exact: true }).first()).toBeVisible();
  await expect
    .poll(() => app.windows().some((p) => p.url().includes('/renderer/capture/')))
    .toBe(false);
  expect(await readdir(work)).toEqual([]);
});

test('CAP-1: the capture window uses the chosen proxy and the user agent from settings', async () => {
  let proxy: ProxyFixture | undefined;
  try {
    // Proxy passwords live in the OS secret store. Linux CI may have none usable; then the
    // proxy and user agent are still checked, without authentication (Windows and macOS cover it).
    const stored = await invoke(page, 'settings.setSecret', {
      key: 'textRewriteToken',
      value: 'x',
    });
    await invoke(page, 'settings.setSecret', { key: 'textRewriteToken', value: null });
    const withAuth = stored.ok;
    if (!withAuth) {
      expect(process.platform, 'only Linux may lack a secret store').toBe('linux');
      const backend = await app.evaluate(({ safeStorage }) =>
        safeStorage.getSelectedStorageBackend(),
      );
      test.info().annotations.push({
        type: 'not checked',
        description: `proxy authentication: no secret store (backend: ${backend})`,
      });
    }
    proxy = await startHttpProxy(withAuth ? { username: 'u', password: 'pw' } : undefined);
    const created = await invoke<{ id: string }>(page, 'proxies.create', {
      name: 'Fixture',
      protocol: 'http',
      host: '127.0.0.1',
      port: proxy.port,
      ...(withAuth ? { username: 'u', password: 'pw' } : {}),
    });
    expect(created.ok).toBe(true);
    await invoke(page, 'settings.update', {
      section: 'network',
      patch: { userAgent: 'ScrapperE2E/7.0', defaultProxyId: null },
    });
    await page.reload();
    // Picked on the Capture screen (it is not the default).
    const select = page.getByRole('combobox', { name: 'Proxy' });
    await expect(select).toHaveText('No proxy');
    await select.click();
    await page.getByRole('option', { name: 'Fixture' }).click();
    try {
      await openCaptureWindow(spaUrl());
    } catch (e) {
      // What reached the proxy (status, auth, user agent) explains a blank or failed page.
      throw new Error(`${(e as Error).message}
proxy records: ${JSON.stringify(proxy.records)}`);
    }
    const seen = proxy.records.filter((r) => r.target.includes('/spa/index.html'));
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((r) => r.userAgent === 'ScrapperE2E/7.0')).toBe(true);
    if (withAuth) {
      // The first request is answered 407; Chromium retries with the credentials (login event).
      const expected = `Basic ${Buffer.from('u:pw').toString('base64')}`;
      expect(seen.some((r) => r.auth === expected)).toBe(true);
    }
  } finally {
    await proxy?.close();
  }
});

test('CAP-2: the address bar navigates; a failed load shows the built-in error page', async () => {
  const { toolbar } = await openCaptureWindow(spaUrl());
  const address = toolbar.getByLabel('Address');

  // A refused connection (nothing listens on port 1).
  await address.fill('127.0.0.1:1/nothing');
  await address.press('Enter');
  await expect(address).toHaveValue('http://127.0.0.1:1/nothing');
  await expect
    .poll(() => app.windows().some((p) => p.url().startsWith('data:text/html')))
    .toBe(true);
  const errorView = app.windows().find((p) => p.url().startsWith('data:text/html'))!;
  await expect(
    errorView.getByRole('heading', { name: "This page couldn't be loaded" }),
  ).toBeVisible();
  await expect(errorView.getByRole('link', { name: 'Retry' })).toHaveAttribute(
    'href',
    'http://127.0.0.1:1/nothing',
  );
  await toolbar.getByRole('button', { name: /^Capture/ }).click();
  await expect(toolbar.getByRole('status')).toHaveText(
    "Couldn't capture this page: it didn't load.",
  );

  // Back to a real page: capturing works again.
  await address.fill(spaUrl());
  await address.press('Enter');
  await expect(address).toHaveValue(spaUrl());
  await expect.poll(() => app.windows().some((p) => p.url() === spaUrl())).toBe(true);
  await expect(
    app
      .windows()
      .find((p) => p.url() === spaUrl())!
      .locator('#state'),
  ).toHaveText('state-home');
  await toolbar.getByRole('button', { name: /^Capture/ }).click();
  await expect(toolbar.getByRole('status')).toHaveText('Snapshot 1 captured');
});
