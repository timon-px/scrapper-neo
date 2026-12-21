import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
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

test('PRV: offline preview counts the one remote-only asset and stays in the folder', async () => {
  const { app, page } = l;
  await captureStatic(page, `${sites.main.origin}/recover/index.html`, /^Partial$/);
  const toolbarEvent = app.waitForEvent('window', (p) => p.url().includes('/renderer/preview/'));
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  const toolbar = await toolbarEvent;

  const counter = toolbar.getByRole('button', { name: /Remote requests blocked: \d+/ });
  await expect(counter).toHaveText('Remote requests blocked: 1');
  await counter.click();
  await expect(toolbar.getByRole('list', { name: 'Blocked URLs' })).toHaveText(
    `${sites.cross.origin}/img/missing-forever.png`,
  );
  const axe = await new AxeBuilder({ page: toolbar })
    .setLegacyMode(true)
    .disableRules(['region'])
    .analyze();
  expect(axe.violations).toEqual([]);
  await toolbar.keyboard.press('Escape');

  // The page view shows the saved file and cannot leave the job folder.
  const [folder] = await readdir(l.work);
  const indexUrl = await app.evaluate(({ webContents }) =>
    webContents
      .getAllWebContents()
      .map((w) => w.getURL())
      .find((u) => u.startsWith('file:') && u.endsWith('/index.html')),
  );
  expect(decodeURIComponent(indexUrl!)).toContain(folder!);
  const title = await app.evaluate(({ BaseWindow, BrowserWindow }) => {
    const main = new Set(BrowserWindow.getAllWindows().map((w) => w.id));
    return BaseWindow.getAllWindows()
      .filter((w) => !main.has(w.id))
      .map((w) => w.getTitle());
  });
  expect(title).toEqual([`Preview — 127.0.0.1:${sites.main.port} — index.html`]);
  const after = await app.evaluate(async ({ webContents }, outside) => {
    const wc = webContents.getAllWebContents().find((w) => w.getURL().endsWith('/index.html'))!;
    await wc.executeJavaScript(`location.href = ${JSON.stringify(outside)}`);
    await new Promise((r) => setTimeout(r, 500));
    return wc.getURL();
  }, sites.main.url('/recover/index.html'));
  expect(after).toMatch(/^file:.*index\.html$/);
  expect(join(l.work, folder!)).toBeTruthy();
});
