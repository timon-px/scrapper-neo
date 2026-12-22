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

    // No File/Edit/View/Window bar in the window; macOS keeps app, Edit and Window menus in the
    // system menu bar.
    const menu = await app.evaluate(({ Menu }) =>
      Menu.getApplicationMenu() ? Menu.getApplicationMenu()!.items.length : null,
    );
    expect(menu).toBe(process.platform === 'darwin' ? 3 : null);

    // Zoom shortcuts still work without the View menu.
    const zoom = () =>
      app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]!.webContents.getZoomLevel(),
      );
    // Native input (Playwright's CDP keys skip Electron's before-input-event).
    const press = (keyCode: string) =>
      app.evaluate(({ BrowserWindow }, key) => {
        const wc = BrowserWindow.getAllWindows()[0]!.webContents;
        const modifiers: Array<'meta' | 'control'> = [
          process.platform === 'darwin' ? 'meta' : 'control',
        ];
        wc.focus();
        wc.sendInputEvent({ type: 'keyDown', keyCode: key, modifiers });
        wc.sendInputEvent({ type: 'keyUp', keyCode: key, modifiers });
      }, keyCode);
    await press('=');
    await expect.poll(zoom).toBe(0.5);
    await press('-');
    await press('-');
    await expect.poll(zoom).toBe(-0.5);
    await press('0');
    await expect.poll(zoom).toBe(0);
  } finally {
    await app.close();
    await rm(profile, { recursive: true, force: true });
  }
});
