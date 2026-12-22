import { existsSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { invoke, launch, setViewport, uniqueizerEntry, type Launched } from './support/app';

let l: Launched;
test.beforeAll(() => {
  if (!existsSync(uniqueizerEntry))
    throw new Error('Build the Uniqueizer edition first: pnpm build:uniqueizer');
});
test.beforeEach(async () => {
  l = await launch({ entry: uniqueizerEntry });
});
test.afterEach(() => l.close());

test('journey 11: the Uniqueizer edition has no capture features', async () => {
  const { app, page } = l;
  // Full width, so the sidebar shows the edition's name (narrow windows show the rail).
  await setViewport(app, page, 1280, 720);
  // Home is Uniqueize; there is no Capture in the navigation.
  await expect(page.getByRole('heading', { level: 1, name: 'Uniqueize' })).toBeVisible();
  const nav = page.getByRole('navigation').first();
  await expect(nav.getByRole('link', { name: /Uniqueize/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Capture/ })).toHaveCount(0);
  await expect(page.getByText('Uniqueizer', { exact: true }).first()).toBeVisible();

  // /capture redirects to /uniqueize; Ctrl+1 does nothing capture-related.
  await page.evaluate(() => {
    (globalThis as unknown as { location: { hash: string } }).location.hash = '#/capture';
  });
  await expect(page).toHaveURL(/#\/uniqueize$/);

  // The scrape channels are not registered.
  const r = await invoke(page, 'jobs.createScrape', {
    url: 'https://example.com/',
    mode: 'static',
    outputDir: l.work,
    options: {
      stripTrackers: true,
      replaceLinks: false,
      linkPlaceholder: '{offer}',
      computedStyles: false,
    },
  });
  expect(r.ok).toBe(false);
  expect(r.error?.code).toBe('UNSUPPORTED');
  expect((await invoke(page, 'app.getInfo')).data).toMatchObject({ edition: 'uniqueizer' });

  // Settings: no Filters or Capture defaults; presets show the Uniqueize list only.
  await page.keyboard.press('ControlOrMeta+,');
  const sections = page.getByRole('navigation', { name: 'Settings sections' });
  await expect(sections.getByRole('link')).toHaveText([
    'General',
    'Network',
    'Uniqueize defaults',
    'Presets',
    'Experimental',
    'About',
  ]);
  await page.evaluate(() => {
    (globalThis as unknown as { location: { hash: string } }).location.hash = '#/settings/filters';
  });
  await expect(page).toHaveURL(/#\/settings\/general$/);
  await sections.getByRole('link', { name: 'Presets' }).click();
  await expect(page.getByText('Uniqueize presets')).toBeVisible();
  await expect(page.getByText('Capture presets')).toHaveCount(0);

  const axe = await new AxeBuilder({ page }).setLegacyMode(true).analyze();
  expect(axe.violations).toEqual([]);
});
