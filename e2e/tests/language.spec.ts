import { expect, test } from '@playwright/test';
import { startSites, type SiteServers } from '../../packages/engine/test/helpers/sites';
import { captureStatic, invoke, launch, type Launched } from './support/app';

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

type Marked = { e2eNoReload?: boolean };

async function storedLanguage(l: Launched) {
  const r = await invoke<{ general: { language: string } }>(l.page, 'settings.get');
  return r.data.general.language;
}

test('I18N: the language switches live in every window and stays after a restart', async () => {
  const { app, page } = l;
  // A finished capture in English, to open its preview in German later.
  await captureStatic(page, `${sites.main.origin}/recover/index.html`, /^Partial$/);
  const jobUrl = page.url();

  await page.keyboard.press('ControlOrMeta+,');
  await expect(page.getByRole('heading', { level: 2, name: 'General' })).toBeVisible();
  const html = page.locator('html');
  await expect(html).toHaveAttribute('lang', 'en');
  // A marker on the page global: it disappears if the window reloads.
  await page.evaluate(() => {
    (globalThis as unknown as Marked).e2eNoReload = true;
  });

  await page.getByRole('combobox', { name: 'Language' }).click();
  await page.getByRole('option', { name: 'Deutsch' }).click();

  await expect(html).toHaveAttribute('lang', 'de');
  await expect(html).toHaveAttribute('dir', 'ltr');
  await expect(page.getByRole('heading', { level: 2, name: 'Allgemein' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Sprache' })).toHaveText('Deutsch');
  await expect(page.getByRole('link', { name: /Verlauf/ })).toBeVisible();
  expect(await page.evaluate(() => (globalThis as unknown as Marked).e2eNoReload)).toBe(true);
  expect(await storedLanguage(l)).toBe('de');

  // Main follows: the preview window's title is set by main, its toolbar gets the language too.
  await page.goto(jobUrl);
  const toolbarEvent = app.waitForEvent('window', (p) => p.url().includes('/renderer/preview/'));
  await page.getByRole('button', { name: 'Vorschau', exact: true }).click();
  const toolbar = await toolbarEvent;
  expect(new URL(toolbar.url()).searchParams.get('lang')).toBe('de');
  await expect(
    toolbar.getByRole('button', { name: /Externe Anfragen blockiert: \d+/ }),
  ).toBeVisible();
  await expect
    .poll(() =>
      app.evaluate(({ BaseWindow, BrowserWindow }) => {
        const main = new Set(BrowserWindow.getAllWindows().map((w) => w.id));
        return BaseWindow.getAllWindows()
          .filter((w) => !main.has(w.id))
          .map((w) => w.getTitle());
      }),
    )
    .toEqual([`Vorschau — 127.0.0.1:${sites.main.port} — index.html`]);

  // Stored, so the next start is German from the first frame.
  await l.restart();
  const after = l.page;
  await expect(after.locator('html')).toHaveAttribute('lang', 'de');
  await expect(after.getByRole('link', { name: /Verlauf/ })).toBeVisible();
  expect(await storedLanguage(l)).toBe('de');

  // Back to the system default: stored as `system`, not as a language.
  await after.keyboard.press('ControlOrMeta+,');
  await after.getByRole('combobox', { name: 'Sprache' }).click();
  await after.getByRole('option', { name: 'Systemstandard' }).click();
  await expect.poll(() => storedLanguage(l)).toBe('system');
});
