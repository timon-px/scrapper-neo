import { expect, test } from '@playwright/test';
import { launch, type Launched } from './support/app';

let l: Launched;
test.beforeEach(async () => {
  l = await launch();
});
test.afterEach(() => l.close());

type Marked = { e2eNoReload?: boolean; innerWidth: number };

test('journey 10: dark, light and system switch without a reload; screenshots match', async () => {
  const { page, app } = l;
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    win?.unmaximize();
    win?.setContentSize(1280, 720);
  });
  await expect
    .poll(() => page.evaluate(() => (globalThis as unknown as Marked).innerWidth))
    .toBe(1280);
  await page.keyboard.press('Control+,');
  await expect(page.getByRole('heading', { level: 2, name: 'General' })).toBeVisible();
  // A marker on the page global: it disappears if the window reloads.
  await page.evaluate(() => {
    (globalThis as unknown as Marked).e2eNoReload = true;
  });
  await page.evaluate(async () => {
    await (globalThis as unknown as { document: { fonts: { ready: Promise<unknown> } } }).document
      .fonts.ready;
  });

  const html = page.locator('html');
  const theme = page.getByRole('radiogroup', { name: 'Theme' });
  for (const [label, value] of [
    ['Dark', 'dark'],
    ['Light', 'light'],
  ] as const) {
    await theme.getByRole('radio', { name: label }).click();
    await expect(html).toHaveAttribute('data-theme', value);
    await page.mouse.move(1279, 719);
    await expect(page).toHaveScreenshot(`settings-general-1280-${value}.png`, {
      animations: 'disabled',
      caret: 'hide',
      maxDiffPixelRatio: 0.01,
      mask: [
        // The version changes with every release.
        page.getByText(/^v\d+\.\d+/),
        // The output folder contains the machine's user folder.
        page.getByLabel('Default output folder'),
        // "Saved" fades out on a timer.
        page.getByRole('status').filter({ hasText: 'Saved' }),
      ],
    });
  }

  // System follows the OS colour scheme live.
  await theme.getByRole('radio', { name: 'System' }).click();
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(html).toHaveAttribute('data-theme', 'light');

  expect(await page.evaluate(() => (globalThis as unknown as Marked).e2eNoReload)).toBe(true);
  const stored = await page.evaluate(() =>
    (
      globalThis as unknown as {
        api: { invoke: (c: string) => Promise<{ data: { general: { theme: string } } }> };
      }
    ).api.invoke('settings.get'),
  );
  expect(stored.data.general.theme).toBe('system');
});
