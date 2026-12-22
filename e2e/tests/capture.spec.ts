import { chmod, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import { scanA11y } from './support/app';
import { startSites, type SiteServers } from '../../packages/engine/test/helpers/sites';

const appDir = resolve(import.meta.dirname, '../../apps/desktop');
const SLOW_IMAGES = 12;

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
  const slow: Parameters<typeof startSites>[0] = {
    '/slow/index.html': (_req, res) => {
      const imgs = Array.from({ length: SLOW_IMAGES }, (_, i) => `<img src="img-${i}.png" alt="">`);
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(
        `<!doctype html><html><head><title>Slow</title></head><body>${imgs.join('')}</body></html>`,
      );
    },
  };
  for (let i = 0; i < SLOW_IMAGES; i++) {
    slow[`/slow/img-${i}.png`] = (_req, res) => {
      const t = setTimeout(() => {
        res.writeHead(200, { 'content-type': 'image/png' });
        res.end('PNG');
      }, 20_000);
      res.on('close', () => clearTimeout(t));
    };
  }
  sites = await startSites(slow);
});
test.afterAll(async () => {
  await sites.close();
});

test.beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), 'scrapper-e2e-capture-'));
  work = await mkdtemp(join(tmpdir(), 'scrapper-e2e-out-'));
  app = await electron.launch({ args: [appDir, `--user-data-dir=${profile}`] });
  page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  await invoke(page, 'settings.update', {
    section: 'general',
    patch: { confirmResponsibleUse: true, defaultOutputDir: work },
  });
  // The Capture screen reads its defaults when it mounts.
  await page.reload();
  await expect(page.getByLabel('Save to')).toHaveValue(work);
});
test.afterEach(async () => {
  await app.close();
  await rm(profile, { recursive: true, force: true });
  await rm(work, { recursive: true, force: true });
});

test('journey 2: static capture without a scheme', async () => {
  const address = `localhost:${sites.main.port}/kitchen-sink/index.html`;
  const url = page.getByLabel('Page address');
  await url.fill(address);
  await url.blur();
  await expect(page.getByText(`Will capture http://${address}`)).toBeVisible();
  await url.press('Enter');

  await expect(page).toHaveURL(/#\/jobs\/[0-9A-Z]{26}$/);
  await expect(
    page.getByRole('heading', { level: 1, name: `localhost:${sites.main.port}` }),
  ).toBeVisible();
  // kitchen-sink has one missing asset by design (I-1), so the job ends as Partial.
  await expect(page.getByText('Partial', { exact: true }).first()).toBeVisible({ timeout: 30_000 });
  const toast = page
    .locator('[data-sonner-toast]')
    .filter({ hasText: 'Capture finished with problems' });
  await expect(toast).toBeVisible();
  await expect(toast.getByRole('button', { name: 'Open folder' })).toBeVisible();

  // Result card and tabs.
  await expect(page.getByText('Assets downloaded')).toBeVisible();
  await expect(page.getByRole('tab', { name: /Pages/ })).toBeVisible();
  await page.getByRole('tab', { name: 'Assets' }).click();
  const firstRow = page.getByRole('tabpanel').getByRole('row').nth(1);
  await expect(firstRow).toContainText('Failed');

  // Files on disk and the history row.
  const folders = await readdir(work);
  expect(folders).toHaveLength(1);
  expect(await readdir(join(work, folders[0]!))).toContain('index.html');
  const list = await invoke<{ items: Array<{ status: string; outputDir: string }> }>(
    page,
    'jobs.list',
  );
  expect(list.data.items).toHaveLength(1);
  expect(list.data.items[0]).toMatchObject({
    status: 'partial',
    outputDir: join(work, folders[0]!),
  });

  // Back on Capture, the job is listed under Recent captures.
  await page.keyboard.press('ControlOrMeta+1');
  const recent = page.getByRole('region', { name: 'Recent captures' });
  await expect(recent.getByRole('link', { name: `localhost:${sites.main.port}` })).toBeVisible();

  const axe = await scanA11y(page);
  expect(axe.violations).toEqual([]);
});

test('journey 3: validation errors move the focus', async () => {
  const url = page.getByLabel('Page address');
  const dir = page.getByLabel('Save to');
  await page.getByRole('button', { name: /Start capture/ }).click();
  await expect(page.getByText('Enter a web address', { exact: true })).toBeVisible();
  await expect(url).toBeFocused();

  await url.fill('example.com');
  // A missing folder is created when the job starts; one below a file cannot be.
  const blocker = join(work, 'a-file');
  await writeFile(blocker, '');
  await dir.fill(join(blocker, 'does-not-exist'));
  await page.getByRole('button', { name: /Start capture/ }).click();
  await expect(page.getByText("This folder doesn't exist")).toBeVisible();
  await expect(dir).toBeFocused();

  if (process.platform !== 'win32') {
    // chmod does not make a folder read-only on Windows.
    const ro = join(work, 'read-only');
    await mkdir(ro);
    await chmod(ro, 0o555);
    await dir.fill(ro);
    await page.getByRole('button', { name: /Start capture/ }).click();
    await expect(page.getByText("Scrapper can't write to this folder")).toBeVisible();
    await expect(dir).toBeFocused();
    await chmod(ro, 0o755);
  }

  const list = await invoke<{ total: number }>(page, 'jobs.list');
  expect(list.data.total).toBe(0);
  const axe = await scanA11y(page);
  expect(axe.violations).toEqual([]);
});

test('journey 5: cancel a slow capture leaves no folder', async () => {
  await page.getByLabel('Page address').fill(`localhost:${sites.main.port}/slow/index.html`);
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(page.getByText('Running', { exact: true }).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/Assets 0 \/ 12/)).toBeVisible({ timeout: 15_000 });

  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByText('Cancelled', { exact: true }).first()).toBeVisible({
    timeout: 5_000,
  });
  await expect(page.getByRole('button', { name: 'Re-run' })).toBeVisible();
  expect(await readdir(work)).toEqual([]);
});
