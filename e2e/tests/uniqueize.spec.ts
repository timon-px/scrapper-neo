import { copyFile, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import { startSites, type SiteServers } from '../../packages/engine/test/helpers/sites';

const appDir = resolve(import.meta.dirname, '../../apps/desktop');
const fixtures = resolve(import.meta.dirname, '../../packages/engine/test/fixtures/uniqueizer');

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
 * Drops real files on the drop zone: Playwright puts them on a temporary file input (so they are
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

test('journey 6: drop 3 files (one invalid), homoglyphs on → 2 outputs', async () => {
  const a = join(work, 'a.html');
  const b = join(work, 'landing.html');
  const bad = join(work, 'notes.txt');
  await copyFile(join(fixtures, 'landing.html'), a);
  await copyFile(join(fixtures, 'landing.html'), b);
  await writeFile(bad, 'not html');

  await page.keyboard.press('ControlOrMeta+2');
  await expect(page.getByRole('heading', { level: 1, name: 'Uniqueize' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Uniqueize files' })).toBeDisabled();

  await dropFiles(page, [a, b, bad]);
  const table = page.getByRole('table', { name: 'Files' });
  await expect(table.getByRole('row')).toHaveCount(4);
  const badRow = table.getByRole('row').filter({ hasText: 'notes.txt' });
  await expect(badRow).toContainText('Not HTML');
  await expect(badRow).toContainText('Only .html, .htm and .php files are supported');
  await expect(page.getByText('2 of 3 files ready')).toBeVisible();
  // The output folder follows the first file (parity).
  await expect(page.getByLabel('Save to')).toHaveValue(work);
  await expect(page.getByText('a-unique.html')).toBeVisible();

  // A second drop of the same file is tagged Duplicate for 3 s, then removed.
  await dropFiles(page, [a]);
  await expect(table.getByText('Duplicate')).toBeVisible();
  await expect(table.getByText('Duplicate')).toBeHidden({ timeout: 6_000 });
  await expect(table.getByRole('row')).toHaveCount(4);

  await page.getByRole('switch', { name: 'Look-alike characters (Latin ↔ Cyrillic)' }).click();
  const axe = await new AxeBuilder({ page }).setLegacyMode(true).analyze();
  expect(axe.violations).toEqual([]);

  await page.getByRole('button', { name: 'Uniqueize 2 files' }).click();
  await expect(page).toHaveURL(/#\/jobs\/[0-9A-Z]{26}$/);
  await expect(page.getByRole('heading', { level: 1, name: '2 files' })).toBeVisible();
  await expect(page.getByText('Succeeded', { exact: true }).first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByRole('tabpanel').getByRole('row')).toHaveCount(3);

  const files = (await readdir(work)).sort();
  expect(files).toEqual([
    'a-unique.html',
    'a.html',
    'landing-unique.html',
    'landing.html',
    'notes.txt',
  ]);
  const out = await readFile(join(work, 'a-unique.html'), 'utf8');
  // T10: Latin letters became Cyrillic look-alikes.
  expect(out).toMatch(/[аеос]/);
  // T6 with the default transforms.
  expect(out).toMatch(/class="[^"]*(?:coz|moz|loz|taz|kaz)-[A-Za-z0-9]{12}/);
});

test('journey 6: "Uniqueize output" from a capture pre-fills the files and folder', async () => {
  await page.getByLabel('Page address').fill(`${sites.main.origin}/spa/index.html`);
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(page.getByText('Succeeded', { exact: true }).first()).toBeVisible({
    timeout: 30_000,
  });
  const [folder] = await readdir(work);
  const jobDir = join(work, folder!);

  await page.getByRole('button', { name: 'Uniqueize output' }).click();
  await expect(page).toHaveURL(/#\/uniqueize\?from=/);
  await expect(page.getByRole('status').filter({ hasText: 'Files from capture' })).toContainText(
    `Files from capture 127.0.0.1:${sites.main.port}`,
  );
  const table = page.getByRole('table', { name: 'Files' });
  await expect(table.getByRole('row').filter({ hasText: 'index.html' })).toContainText('Ready');
  await expect(page.getByLabel('Save to')).toHaveValue(jobDir);

  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(page.getByText('Succeeded', { exact: true }).first()).toBeVisible({
    timeout: 30_000,
  });
  expect(await readdir(jobDir)).toContain('index-unique.html');
  const jobs = await invoke<{ items: Array<{ type: string; parentJobId?: string; id: string }> }>(
    page,
    'jobs.list',
  );
  const unq = jobs.data.items.find((j) => j.type === 'uniqueize')!;
  const scrape = jobs.data.items.find((j) => j.type === 'scrape')!;
  expect(unq.parentJobId).toBe(scrape.id);
});
