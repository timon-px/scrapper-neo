import { resolve } from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';

const appDir = resolve(import.meta.dirname, '../../apps/desktop');

test('the app launches a hardened main window', async () => {
  const app = await electron.launch({ args: [appDir] });
  const page = await app.firstWindow();
  await expect(page.getByRole('heading', { name: 'Scrapper' })).toBeVisible();
  const nodeAccess = await page.evaluate(
    () => typeof (globalThis as { require?: unknown }).require,
  );
  expect(nodeAccess).toBe('undefined');
  await app.close();
});
