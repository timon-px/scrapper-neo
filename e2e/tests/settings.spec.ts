import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { startHttpProxy, type ProxyFixture } from '../../packages/engine/test/helpers/proxy';
import { startSites, type SiteServers } from '../../packages/engine/test/helpers/sites';
import { send } from '../../packages/engine/test/helpers/server';
import { captureStatic, invoke, launch, stubDialogs, type Launched } from './support/app';

const MARKER = 'e2eInlineMarker';

let sites: SiteServers;
let proxy: ProxyFixture;
const launched: Launched[] = [];

test.beforeAll(async () => {
  sites = await startSites({
    '/inline-filter': send(
      `<!DOCTYPE html><html><head><title>Inline</title></head><body><h1 id="kept">Kept</h1><script>window.${MARKER} = 1;</script><script>window.other = 2;</script></body></html>`,
    ),
  });
  proxy = await startHttpProxy();
});
test.afterAll(async () => {
  await sites.close();
  await proxy.close();
});
test.afterEach(async () => {
  for (const l of launched.splice(0)) await l.close();
});

async function start(opts: Parameters<typeof launch>[0] = {}) {
  const l = await launch(opts);
  launched.push(l);
  return l;
}

async function openSection(l: Launched, name: string) {
  await l.page.keyboard.press('ControlOrMeta+,');
  await l.page
    .getByRole('navigation', { name: 'Settings sections' })
    .getByRole('link', { name })
    .click();
  await expect(l.page.getByRole('heading', { level: 2, name })).toBeVisible();
}

test('journey 7: proxy test, a custom inline filter, export and import on a fresh profile', async () => {
  const l = await start({ env: { SCRAPPER_PROXY_TEST_URL: `${sites.main.origin}/inline-filter` } });
  const { page, app } = l;

  // Proxy → Test connection through the fixture proxy.
  await openSection(l, 'Network');
  await page.getByRole('switch', { name: 'Use a proxy' }).click();
  await page.getByRole('textbox', { name: 'Host', exact: true }).fill('127.0.0.1');
  await page.getByRole('textbox', { name: 'Port', exact: true }).fill(String(proxy.port));
  await page.getByRole('button', { name: 'Test connection' }).click();
  await expect(page.getByText(/^Connected · \d+ ms$/)).toBeVisible({ timeout: 15_000 });
  expect(proxy.records.some((r) => r.target.includes('/inline-filter'))).toBe(true);
  const axe = await new AxeBuilder({ page }).setLegacyMode(true).analyze();
  expect(axe.violations).toEqual([]);
  // The capture below goes direct.
  await page.getByRole('switch', { name: 'Use a proxy' }).click();
  await expect(page.getByText('Saved')).toBeVisible();

  // A custom inline-script keyword removes the script from the next capture.
  await openSection(l, 'Filters');
  await page.getByRole('tab', { name: 'Inline script keywords' }).click();
  await page.getByRole('button', { name: 'Add rule' }).click();
  const drawer = page.getByRole('dialog', { name: 'Add rule' });
  await drawer.getByRole('textbox', { name: 'Keyword' }).fill(MARKER);
  await drawer.getByRole('button', { name: 'Add rule' }).click();
  await expect(page.getByRole('list', { name: 'Inline script keywords' })).toContainText(MARKER);

  await captureStatic(page, `${sites.main.origin}/inline-filter`, /^Succeeded$/);
  const folder = (await readdir(l.work))[0]!;
  const html = await readFile(join(l.work, folder, 'index.html'), 'utf8');
  expect(html).toContain('id="kept"');
  expect(html).not.toContain(MARKER);
  expect(html).toContain('window.other = 2');

  // Export, then import on a fresh profile after a preview.
  const exportDir = await mkdtemp(join(tmpdir(), 'scrapper-e2e-export-'));
  const file = join(exportDir, 'settings.json');
  await openSection(l, 'About');
  await stubDialogs(app, file);
  await page.getByRole('button', { name: 'Export settings…' }).click();
  await expect(
    page.locator('[data-sonner-toast]').filter({ hasText: 'Settings exported' }),
  ).toBeVisible();
  expect(await readFile(file, 'utf8')).toContain(MARKER);

  const fresh = await start();
  await openSection(fresh, 'About');
  await stubDialogs(fresh.app, file);
  await fresh.page.getByRole('button', { name: 'Import settings…' }).click();
  const dialog = fresh.page.getByRole('dialog', { name: 'Import these settings?' });
  await expect(dialog).toContainText('6 settings sections');
  await dialog.getByRole('button', { name: 'Import' }).click();
  await expect(dialog).toBeHidden();
  const rules = await invoke<Array<{ value: string }>>(fresh.page, 'filters.list', {
    list: 'inline_keyword',
  });
  expect(rules.data.map((r) => r.value)).toContain(MARKER);
  await openSection(fresh, 'Network');
  await expect(fresh.page.getByRole('textbox', { name: 'Port', exact: true })).toHaveValue(
    String(proxy.port),
  );
  await rm(exportDir, { recursive: true, force: true });
});
