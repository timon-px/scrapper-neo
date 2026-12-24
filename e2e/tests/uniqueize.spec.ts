import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import { scanA11y, stubDialogs } from './support/app';
import { readSite, writeSite, writeZip } from '../../packages/engine/test/helpers/site';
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

/**
 * Drops real files (archives here) on the drop zone: Playwright puts them on a temporary file input (so they are
 * backed by disk paths), then a synthetic drop carries those File objects.
 */
async function dropFiles(page: Page, paths: string[]) {
  await page.evaluate(`(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.id = 'e2e-files';
    input.hidden = true;
    document.body.append(input);
  })()`);
  await page.setInputFiles('#e2e-files', paths);
  await page.evaluate(`(() => {
    const input = document.getElementById('e2e-files');
    const dt = new DataTransfer();
    for (const f of input.files) dt.items.add(f);
    const zone = document.querySelector('[data-testid="drop-zone"]');
    for (const type of ['dragenter', 'dragover', 'drop']) {
      zone.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
    }
    input.remove();
  })()`);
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
  profile = await mkdtemp(join(tmpdir(), 'scrapper-e2e-unq-'));
  work = await mkdtemp(join(tmpdir(), 'scrapper-e2e-unq-out-'));
  app = await electron.launch({ args: [appDir, `--user-data-dir=${profile}`] });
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

/** A small site whose page links a stylesheet, an image and a second page. */
const PAGE = `<!doctype html><html><head><title>Offer</title><link rel="stylesheet" href="css/site.css"></head>
<body><div class="hero"><h1>Great offer today</h1><img src="img/logo.png" alt="Logo"></div>
<section><p>Order now and get a discount on every product.</p><a href="about/index.html">About us</a></section></body></html>`;
const SITE = {
  'index.html': PAGE,
  'css/site.css': '.hero { background: url("../img/logo.png") no-repeat; }',
  'img/logo.png': 'png',
  'about/index.html': '<html><body><p>About</p><a href="../index.html">Home</a></body></html>',
};

test('journey 6: add a folder and drop an archive (plus an invalid file), homoglyphs on → 2 copies', async () => {
  const landing = await writeSite(join(work, 'landing'), SITE);
  const offer = await writeZip(join(work, 'offer.zip'), SITE);
  const bad = join(work, 'notes.txt');
  await writeFile(bad, 'not a site');

  await page.keyboard.press('ControlOrMeta+2');
  await expect(page.getByRole('heading', { level: 1, name: 'Uniqueize' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Uniqueize sites/ })).toBeDisabled();

  // Folders come from the (stubbed) OS dialog; archives and files are dropped.
  await stubDialogs(app, [landing]);
  await page.getByRole('button', { name: 'Add folders' }).click();
  await dropFiles(page, [offer, bad]);
  const table = page.getByRole('table', { name: 'Sites' });
  await expect(table.getByRole('row')).toHaveCount(4);
  await expect(page.getByText('2 of 3 sites ready')).toBeVisible();
  const badRow = table.getByRole('row').filter({ hasText: 'notes.txt' });
  await expect(badRow).toContainText('Not a site');
  const zipRow = table.getByRole('row').filter({ hasText: 'offer.zip' });
  await expect(zipRow).toContainText('2 pages · 4 files');
  await expect(zipRow).toContainText('Ready');
  // Nothing chosen: the field stays empty and its hint names the sites' folder.
  await expect(page.getByLabel('Save to')).toHaveValue('');
  await expect(page.getByLabel('Save to')).toHaveAccessibleDescription(
    `Each copy is saved next to its site, in ${work}`,
  );
  await expect(page.getByText('landing-unique')).toBeVisible();

  // Adding the same folder again is tagged Duplicate for 3 s, then removed.
  await page.getByRole('button', { name: 'Add folders' }).click();
  await expect(table.getByText('Duplicate')).toBeVisible();
  await expect(table.getByText('Duplicate')).toBeHidden({ timeout: 6_000 });
  await expect(table.getByRole('row')).toHaveCount(4);

  await page.getByRole('switch', { name: 'Look-alike characters (Latin ↔ Cyrillic)' }).click();
  await page.getByRole('button', { name: /Advanced/ }).click();
  await expect(page.getByLabel('Excluded folders')).toHaveValue('send');
  const axe = await scanA11y(page);
  expect(axe.violations).toEqual([]);

  await page.getByRole('button', { name: /^Uniqueize 2 sites/ }).click();
  await expect(page).toHaveURL(/#\/jobs\/[0-9A-Z]{26}$/);
  await expect(page.getByRole('heading', { level: 1, name: '2 sites' })).toBeVisible();
  await expect(page.getByText('Succeeded', { exact: true }).first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByRole('tabpanel').getByRole('row')).toHaveCount(3);

  expect((await readdir(work)).sort()).toEqual([
    'landing',
    'landing-unique',
    'notes.txt',
    'offer-unique.zip',
    'offer.zip',
  ]);
  // The originals are untouched.
  expect(await readSite(landing)).toEqual(SITE);
  const out = await readSite(join(work, 'landing-unique'));
  // The backup keeps the unmarked page; its links follow the renames so it still works.
  const backup = out['index-original.html']!;
  expect(backup).toContain('<h1>Great offer today</h1>');
  expect(backup).not.toMatch(/data-(?:coz|moz|loz|taz|kaz)=/);
  const html = out['index.html']!;
  // Look-alike characters, our attributes and classes, and links that follow the renames.
  expect(html).toMatch(/[аеорсху]/);
  expect(html).toMatch(/data-(?:coz|moz|loz|taz|kaz)="\d{3}/);
  const css = Object.keys(out).find((k) => /^css-[a-z]{3}-\d{3}\/site\.css$/.test(k))!;
  const img = Object.keys(out).find((k) =>
    /^img-[a-z]{3}-\d{3}\/logo-[a-z]{3}-\d{3}\.png$/.test(k),
  )!;
  expect(html).toContain(`href="${css}"`);
  expect(html).toContain(`src="${img}"`);
  expect(out[css]).toContain(`url("../${img}")`);

  // Each copy can be previewed from its row: an archive is unpacked into a temporary folder.
  const sitesTable = page.getByRole('table', { name: 'Sites' });
  const toolbarEvent = app.waitForEvent('window', (p) => p.url().includes('/renderer/preview/'));
  await sitesTable.getByRole('button', { name: 'Preview offer-unique.zip' }).click();
  const toolbar = await toolbarEvent;
  const shown = () =>
    app.evaluate(({ webContents }) =>
      webContents
        .getAllWebContents()
        .map((w) => decodeURIComponent(w.getURL()))
        .find((u) => u.startsWith('file:') && u.endsWith('/index.html')),
    );
  await expect.poll(shown).toMatch(/scrapper-preview-[^/]+\/site\/index\.html$/);
  const unpacked = (await shown())!
    .replace(/^file:\/\/\/?/, '')
    .replace(/\/site\/index\.html$/, '');
  // The other copy is one pick away in the toolbar.
  await toolbar.getByRole('button', { name: 'Page: offer-unique.zip' }).click();
  await toolbar.getByRole('menuitemradio', { name: 'landing-unique' }).click();
  await expect.poll(shown).toContain('/landing-unique/index.html');
  // Closing the preview deletes the unpacked archive.
  await app.evaluate(({ BaseWindow, BrowserWindow }) => {
    const main = new Set(BrowserWindow.getAllWindows().map((w) => w.id));
    for (const w of BaseWindow.getAllWindows()) if (!main.has(w.id)) w.close();
  });
  await expect
    .poll(() =>
      readdir(unpacked).then(
        () => 'there',
        () => 'gone',
      ),
    )
    .toBe('gone');
});

test('journey 6: "Uniqueize output" from a capture pre-fills its folder', async () => {
  await page.getByLabel('Page address').fill(`${sites.main.origin}/spa/index.html`);
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(page.getByText('Succeeded', { exact: true }).first()).toBeVisible({
    timeout: 30_000,
  });
  const [folder] = await readdir(work);

  await page.getByRole('button', { name: 'Uniqueize output' }).click();
  await expect(page).toHaveURL(/#\/uniqueize\?from=/);
  await expect(page.getByRole('status').filter({ hasText: 'Site from capture' })).toContainText(
    `Site from capture 127.0.0.1:${sites.main.port}`,
  );
  const table = page.getByRole('table', { name: 'Sites' });
  await expect(table.getByRole('row').filter({ hasText: folder! })).toContainText('Ready');
  await expect(page.getByLabel('Save to')).toHaveValue(work);

  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(page.getByText('Succeeded', { exact: true }).first()).toBeVisible({
    timeout: 30_000,
  });
  expect((await readdir(work)).sort()).toEqual([folder, `${folder}-unique`]);
  expect(await readdir(join(work, `${folder}-unique`))).toContain('index-original.html');
  const jobs = await invoke<{ items: Array<{ type: string; parentJobId?: string; id: string }> }>(
    page,
    'jobs.list',
  );
  const unq = jobs.data.items.find((j) => j.type === 'uniqueize')!;
  const scrape = jobs.data.items.find((j) => j.type === 'scrape')!;
  expect(unq.parentJobId).toBe(scrape.id);
});
