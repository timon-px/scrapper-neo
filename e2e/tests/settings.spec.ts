import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { startHttpProxy, type ProxyFixture } from '../../packages/engine/test/helpers/proxy';
import { startSites, type SiteServers } from '../../packages/engine/test/helpers/sites';
import { send } from '../../packages/engine/test/helpers/server';
import { captureStatic, invoke, launch, stubDialogs, type Launched, scanA11y } from './support/app';

const MARKER = 'e2eInlineMarker';

let sites: SiteServers;
let proxy: ProxyFixture;
const launched: Launched[] = [];

test.beforeAll(async () => {
  sites = await startSites({
    // Stands in for ipinfo.io: the proxy's exit as the geolocation service sees it.
    '/geo': send(
      JSON.stringify({
        ip: '203.0.113.7',
        city: 'Frankfurt am Main',
        region: 'Hesse',
        country: 'DE',
      }),
      'application/json',
    ),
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

test('journey 7: a proxy from a proxy string, a custom inline filter, export and import', async () => {
  const l = await start({
    env: {
      SCRAPPER_PROXY_TEST_URL: `${sites.main.origin}/inline-filter`,
      SCRAPPER_PROXY_GEO_URL: `${sites.main.origin}/geo`,
    },
  });
  const { page, app } = l;

  // Proxies → Add proxy from a proxy string, Test connection through the fixture proxy, save.
  const address = `127.0.0.1:${proxy.port}`;
  await openSection(l, 'Proxies');
  await page.getByRole('button', { name: 'Add proxy' }).click();
  const add = page.getByRole('dialog', { name: 'Add proxy' });
  await add.getByRole('textbox', { name: 'Proxy string' }).fill(`http://${address}`);
  await expect(add.getByRole('textbox', { name: 'Host', exact: true })).toHaveValue('127.0.0.1');
  await expect(add.getByRole('textbox', { name: 'Port', exact: true })).toHaveValue(
    String(proxy.port),
  );
  await add.getByRole('button', { name: 'Test connection' }).click();
  await expect(
    add.getByRole('button', {
      name: /^Connected through the proxy in \d+ ms\. Copy the test result$/,
    }),
  ).toBeVisible({ timeout: 15_000 });
  expect(proxy.records.some((r) => r.target.includes('/inline-filter'))).toBe(true);
  const axe = await scanA11y(page);
  expect(axe.violations).toEqual([]);
  await add.getByRole('button', { name: 'Add proxy' }).click();
  await expect(add).toBeHidden();
  const saved = page.getByRole('list', { name: 'Saved proxies' });
  await expect(saved).toContainText(address);
  await expect(saved).toContainText('Default');
  // A new proxy is checked once saved: the row shows where it exits, with its flag.
  // The country code, the full place on hover; the check's result beside it.
  await expect(saved.getByText('DE', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(saved.locator('img[data-country="DE"]')).toBeVisible();
  await saved.getByText('DE', { exact: true }).hover();
  await expect(page.getByRole('tooltip')).toContainText('Frankfurt am Main, Hesse, Germany');
  await page.mouse.move(0, 0, { steps: 8 });
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await expect(
    saved.getByRole('button', { name: /^Connected through the proxy in \d+ ms\./ }),
  ).toBeVisible();
  expect(proxy.records.some((r) => r.target.includes('/geo'))).toBe(true);
  expect((await scanA11y(page)).violations).toEqual([]);

  // Import list… with an Octo Browser CSV export: one new proxy, one already saved.
  await page.getByRole('button', { name: 'Import list…' }).click();
  const imp = page.getByRole('dialog', { name: 'Import proxies' });
  await imp.getByLabel('Proxy list file').setInputFiles({
    name: 'octo.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      `name,proxy_url,change_ip_url
Octo DE,socks5://10.0.0.9:1080,https://rotate.invalid/x
Same,http://${address},
`,
    ),
  });
  await expect(imp.getByRole('status')).toHaveText('1 proxy found · 1 duplicate left out');
  expect((await scanA11y(page)).violations).toEqual([]);
  await imp.getByRole('button', { name: 'Import 1 proxy' }).click();
  await expect(imp).toBeHidden();
  await expect(saved).toContainText('Octo DE');
  // The capture below goes direct.
  await page.getByRole('combobox', { name: 'Default proxy' }).click();
  await page.getByRole('option', { name: 'No proxy' }).click();
  await expect(page.getByRole('combobox', { name: 'Default proxy' })).toHaveText('No proxy');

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
  await expect(dialog).toContainText('5 settings sections');
  await dialog.getByRole('button', { name: 'Import' }).click();
  await expect(dialog).toBeHidden();
  const rules = await invoke<Array<{ value: string }>>(fresh.page, 'filters.list', {
    list: 'inline_keyword',
  });
  expect(rules.data.map((r) => r.value)).toContain(MARKER);
  await openSection(fresh, 'Proxies');
  await expect(fresh.page.getByRole('list', { name: 'Saved proxies' })).toContainText(address);
  await rm(exportDir, { recursive: true, force: true });
});
