import { readFileSync } from 'node:fs';
import { access, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Handler } from '../../packages/engine/test/helpers/server';
import { send } from '../../packages/engine/test/helpers/server';
import { SITES_DIR, startSites, type SiteServers } from '../../packages/engine/test/helpers/sites';
import { captureStatic, invoke, launch, type Launched } from './support/app';

const state = { down: true };
const flaky: Handler = (req, res) => {
  const path = new URL(req.url ?? '/', 'http://x').pathname;
  if (state.down) {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('not yet');
    return;
  }
  if (path.endsWith('.css')) {
    res.writeHead(200, { 'content-type': 'text/css' });
    res.end(readFileSync(join(SITES_DIR, path), 'utf8'));
    return;
  }
  res.writeHead(200, { 'content-type': 'image/png' });
  res.end(`FAKE:${path}`);
};

let sites: SiteServers;
let l: Launched;

test.beforeAll(async () => {
  sites = await startSites(
    {
      '/recover/img/flaky.png': flaky,
      '/recover/img/flaky-bg.png': flaky,
      '/recover/img/flaky-sheet.png': flaky,
      '/recover/flaky.css': flaky,
    },
    {
      '/plain': send(
        '<!DOCTYPE html><html><head><title>Plain</title></head><body><p>Plain</p></body></html>',
      ),
    },
  );
});
test.afterAll(() => sites.close());
test.beforeEach(async () => {
  state.down = true;
  l = await launch();
});
test.afterEach(() => l.close());

const exists = (p: string) =>
  access(p).then(
    () => true,
    () => false,
  );

test('journey 8: search, filter by status, re-run, delete with files to the trash', async () => {
  const { page, app } = l;
  // The OS trash is mocked: record the paths and remove them (spec: "otherwise mocked").
  await app.evaluate(({ shell }) => {
    const g = globalThis as unknown as { trashed: string[] };
    g.trashed = [];
    const fs = process.getBuiltinModule('node:fs') as {
      rmSync(p: string, o: { recursive: boolean; force: boolean }): void;
    };
    shell.trashItem = async (p: string) => {
      g.trashed.push(p);
      fs.rmSync(p, { recursive: true, force: true });
    };
  });

  await captureStatic(page, `${sites.main.origin}/kitchen-sink/index.html`, /^Partial$/);
  await captureStatic(page, `${sites.cross.origin}/plain`, /^Succeeded$/);
  const jobs = await invoke<{ items: Array<{ id: string; title: string; outputDir: string }> }>(
    page,
    'jobs.list',
  );
  expect(jobs.data.items).toHaveLength(2);
  const [cross, kitchen] = jobs.data.items as [
    { id: string; title: string; outputDir: string },
    { id: string; title: string; outputDir: string },
  ];

  await page.keyboard.press('ControlOrMeta+3');
  const table = page.getByRole('table', { name: 'Jobs' });
  await expect(table.getByRole('row')).toHaveCount(3);
  const axe = await new AxeBuilder({ page }).setLegacyMode(true).analyze();
  expect(axe.violations).toEqual([]);

  // Search by URL.
  await page.getByRole('textbox', { name: 'Search' }).fill('kitchen-sink');
  await expect(table.getByRole('row')).toHaveCount(2);
  await expect(table.getByRole('row', { name: kitchen.title })).toBeVisible();
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(table.getByRole('row')).toHaveCount(3);

  // Filter by status.
  await page.getByRole('button', { name: 'Status', exact: true }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Partial' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Status: Partial' })).toBeVisible();
  await expect(table.getByRole('row')).toHaveCount(2);
  await expect(table.getByRole('row', { name: kitchen.title })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(table.getByRole('row')).toHaveCount(3);

  // Re-run from the row actions opens the new job.
  await table.getByRole('row', { name: cross.title }).hover();
  await page.getByRole('button', { name: `Re-run ${cross.title}` }).click();
  await expect(page).toHaveURL(/#\/jobs\/[0-9A-Z]{26}$/);
  const rerunId = page.url().split('/').pop()!;
  expect(rerunId).not.toBe(cross.id);
  await expect(page.locator('header').getByText(/^Succeeded$/)).toBeVisible({ timeout: 30_000 });
  const rerun = await invoke<{ job: { parentJobId: string; outputDir: string } }>(
    page,
    'jobs.get',
    {
      id: rerunId,
    },
  );
  expect(rerun.data.job.parentJobId).toBe(cross.id);

  // Delete the capture and the re-run (newest first, so the first row of that title) with files.
  await page.keyboard.press('ControlOrMeta+3');
  await expect(table.getByRole('row')).toHaveCount(4);
  await page.getByRole('checkbox', { name: `Select ${kitchen.title}` }).check();
  await page
    .getByRole('checkbox', { name: `Select ${cross.title}` })
    .first()
    .check();
  await expect(page.getByText('2 selected')).toBeVisible();
  await page.getByRole('button', { name: 'Delete…' }).click();
  const dialog = page.getByRole('dialog', { name: /^Delete 2 jobs from history\?$/ });
  await dialog.getByRole('switch', { name: 'Also move output files to the trash' }).click();
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await expect(table.getByRole('row')).toHaveCount(2);
  const trashed = await app.evaluate(
    () => (globalThis as unknown as { trashed: string[] }).trashed,
  );
  expect([...trashed].sort()).toEqual([kitchen.outputDir, rerun.data.job.outputDir].sort());
  expect(await exists(kitchen.outputDir)).toBe(false);
  // Only the original capture's folder is left.
  expect(await readdir(l.work)).toHaveLength(1);
  expect(await exists(cross.outputDir)).toBe(true);
});

test('I-18 through the app: Retry failed assets after the server recovers', async () => {
  const { page } = l;
  const id = await captureStatic(page, `${sites.main.origin}/recover/index.html`, /^Partial$/);
  const before = await invoke<{ job: { summary: { assetsFailed: number }; outputDir: string } }>(
    page,
    'jobs.get',
    { id },
  );
  expect(before.data.job.summary.assetsFailed).toBe(5);

  state.down = false;
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Retry failed assets' }).click();
  // The cross-origin image is gone for good, so the job stays Partial with one failure.
  await expect
    .poll(
      async () =>
        (
          await invoke<{ job: { status: string; summary: { assetsFailed: number } } }>(
            page,
            'jobs.get',
            { id },
          )
        ).data.job,
      { timeout: 30_000 },
    )
    .toMatchObject({ status: 'partial', summary: { assetsFailed: 1 } });
  await expect(page.locator('header').getByText(/^Partial$/)).toBeVisible();
  const html = await readFile(join(before.data.job.outputDir, 'index.html'), 'utf8');
  expect(html).toContain('id="flaky" src="./assets/flaky.png"');
  expect(html).not.toContain(`${sites.main.origin}/recover/img/flaky.png`);
});
