import { copyFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { startSites, type SiteServers } from '../../packages/engine/test/helpers/sites';
import { launch, stubDialogs, type Launched } from './support/app';

const fixtures = resolve(import.meta.dirname, '../../packages/engine/test/fixtures/uniqueizer');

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

/** Presses Tab until `target` has the focus (keyboard only, no clicks). */
async function tabTo(page: Page, target: Locator, max = 80) {
  for (let i = 0; i < max; i++) {
    const focused = await target.evaluate(
      (el) =>
        el ===
        (globalThis as unknown as { document: { activeElement: unknown } }).document.activeElement,
    );
    if (focused) return;
    await page.keyboard.press('Tab');
  }
  throw new Error('The element never received the focus with Tab');
}

test('journey 9: journeys 2 and 6 without a mouse; the palette opens a job', async () => {
  const { page, app } = l;

  // Journey 2: the URL field has the focus when Capture opens.
  await page.keyboard.press('ControlOrMeta+1');
  const address = `localhost:${sites.main.port}/kitchen-sink/index.html`;
  await expect(page.getByLabel('Page address')).toBeFocused();
  await page.keyboard.type(address);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/jobs\/[0-9A-Z]{26}$/);
  const captureId = page.url().split('/').pop()!;
  await expect(page.locator('header').getByText(/^Partial$/)).toBeVisible({ timeout: 30_000 });

  // Journey 6: browse with the keyboard (the OS dialog is stubbed), toggle homoglyphs, start.
  const a = join(l.work, 'a.html');
  const b = join(l.work, 'landing.html');
  const bad = join(l.work, 'notes.txt');
  await copyFile(join(fixtures, 'landing.html'), a);
  await copyFile(join(fixtures, 'landing.html'), b);
  await writeFile(bad, 'not html');
  await stubDialogs(app, [a, b, bad]);
  await page.keyboard.press('ControlOrMeta+2');
  await expect(page.getByRole('heading', { level: 1, name: 'Uniqueize' })).toBeVisible();
  await tabTo(page, page.getByRole('button', { name: 'browse', exact: true }));
  await page.keyboard.press('Enter');
  await expect(page.getByText('2 of 3 files ready')).toBeVisible();
  const homoglyphs = page.getByRole('switch', { name: 'Look-alike characters (Latin ↔ Cyrillic)' });
  await tabTo(page, homoglyphs);
  await page.keyboard.press('Space');
  await expect(homoglyphs).toBeChecked();
  await tabTo(page, page.getByRole('button', { name: 'Uniqueize 2 files' }));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: '2 files' })).toBeVisible();
  await expect(page.locator('header').getByText(/^Succeeded$/)).toBeVisible({ timeout: 30_000 });
  expect((await readdir(l.work)).filter((f) => f.endsWith('-unique.html')).sort()).toEqual([
    'a-unique.html',
    'landing-unique.html',
  ]);

  // The command palette opens the capture job.
  await page.keyboard.press('ControlOrMeta+k');
  const palette = page.getByRole('dialog');
  await expect(palette).toBeVisible();
  await page.keyboard.type(`localhost:${sites.main.port}`);
  await expect(palette.getByRole('option', { name: `localhost:${sites.main.port}` })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`#/jobs/${captureId}$`));
  await expect(
    page.getByRole('heading', { level: 1, name: `localhost:${sites.main.port}` }),
  ).toBeVisible();
});
