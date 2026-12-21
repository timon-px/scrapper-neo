import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';

const appDir = resolve(import.meta.dirname, '../../apps/desktop');

test('the app launches a hardened main window', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'scrapper-e2e-launch-'));
  const app = await electron.launch({ args: [appDir, `--user-data-dir=${profile}`] });
  try {
    const page = await app.firstWindow();
    // A fresh profile always opens on the first-run notice.
    await expect(page.getByRole('dialog', { name: 'Before you start' })).toBeVisible();
    const nodeAccess = await page.evaluate(
      () => typeof (globalThis as { require?: unknown }).require,
    );
    expect(nodeAccess).toBe('undefined');
  } finally {
    await app.close();
    await rm(profile, { recursive: true, force: true });
  }
});
