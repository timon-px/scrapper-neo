import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Locator,
  type Page,
} from '@playwright/test';
import { setViewport, scanA11y } from './support/app';

const appDir = resolve(import.meta.dirname, '../../apps/desktop');

function invoke(page: Page, channel: string, input?: unknown): Promise<unknown> {
  return page.evaluate(
    ([c, i]) =>
      (
        globalThis as unknown as {
          api: { invoke: (c: string, i?: unknown) => Promise<unknown> };
        }
      ).api.invoke(c as string, i),
    [channel, input] as const,
  );
}

async function launch(profile: string): Promise<{ app: ElectronApplication; page: Page }> {
  const app = await electron.launch({ args: [appDir, `--user-data-dir=${profile}`] });
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  return { app, page };
}

async function setTheme(page: Page, theme: 'light' | 'dark') {
  await invoke(page, 'settings.update', { section: 'general', patch: { theme } });
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

test.describe('app shell', () => {
  let profile: string;

  test.beforeEach(async () => {
    profile = await mkdtemp(join(tmpdir(), 'scrapper-e2e-shell-'));
  });
  test.afterEach(async () => {
    await rm(profile, { recursive: true, force: true });
  });

  test('journey 1: first run notice, theme choice and start', async () => {
    let { app, page } = await launch(profile);
    try {
      const notice = page.getByRole('dialog', { name: 'Before you start' });
      await expect(notice).toBeVisible();
      await expect(notice.getByText(/Only copy content you are entitled to use/)).toBeVisible();

      // Escape does not dismiss it.
      await page.keyboard.press('Escape');
      await expect(notice).toBeVisible();

      await notice.getByRole('radio', { name: 'Dark' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await notice.getByRole('button', { name: 'Get started' }).click();
      await expect(notice).toBeHidden();
      await expect(page.getByRole('heading', { level: 1, name: 'Capture' })).toBeVisible();

      // The shell works with the keyboard.
      await page.keyboard.press('ControlOrMeta+3');
      await expect(page.getByRole('heading', { level: 1, name: 'History' })).toBeVisible();
      await page.keyboard.press('ControlOrMeta+k');
      const palette = page.getByRole('dialog', { name: 'Command palette' });
      await expect(palette).toBeVisible();
      await page.keyboard.type('uniqueize sites');
      await page.keyboard.press('Enter');
      await expect(page.getByRole('heading', { level: 1, name: 'Uniqueize' })).toBeVisible();
    } finally {
      await app.close();
    }

    // The notice is shown once; the theme is remembered.
    ({ app, page } = await launch(profile));
    try {
      await expect(page.getByRole('heading', { level: 1, name: 'Capture' })).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await expect(page.getByRole('dialog', { name: 'Before you start' })).toHaveCount(0);
    } finally {
      await app.close();
    }
  });

  test('axe: shell and first-run notice in light and dark', async () => {
    const { app, page } = await launch(profile);
    try {
      for (const theme of ['light', 'dark'] as const) {
        await setTheme(page, theme);
        await expect(page.getByRole('dialog', { name: 'Before you start' })).toBeVisible();
        const notice = await scanA11y(page);
        expect(notice.violations, `${theme} notice`).toEqual([]);
      }
      await invoke(page, 'settings.update', {
        section: 'general',
        patch: { confirmResponsibleUse: true },
      });
      for (const theme of ['light', 'dark'] as const) {
        await setTheme(page, theme);
        await expect(page.getByRole('heading', { level: 1, name: 'Capture' })).toBeVisible();
        const shell = await scanA11y(page);
        expect(shell.violations, `${theme} shell`).toEqual([]);
      }
    } finally {
      await app.close();
    }
  });

  test('screenshot baselines: 900 and 1280 px, light and dark', async () => {
    const { app, page } = await launch(profile);
    try {
      await invoke(page, 'settings.update', {
        section: 'general',
        patch: { confirmResponsibleUse: true },
      });
      await expect(page.getByRole('heading', { level: 1, name: 'Capture' })).toBeVisible();
      // The e2e tsconfig has no DOM lib; reach the page globals through globalThis.
      await page.evaluate(async () => {
        await (globalThis as unknown as { document: { fonts: { ready: Promise<unknown> } } })
          .document.fonts.ready;
      });
      for (const width of [900, 1280]) {
        await setViewport(app, page, width, 720);
        for (const theme of ['light', 'dark'] as const) {
          await setTheme(page, theme);
          await page.mouse.move(width - 1, 719);
          // No focus ring: the Capture screen focuses the URL field when it mounts.
          await page.getByLabel('Page address').blur();
          await expect(page).toHaveScreenshot(`shell-${width}-${theme}.png`, {
            animations: 'disabled',
            caret: 'hide',
            maxDiffPixelRatio: 0.01,
            mask: [
              // The version changes with every release.
              page.getByText(/^v\d+\.\d+/),
              // The default output folder contains the machine's user folder.
              page.getByLabel('Save to'),
            ],
          });
        }
      }
    } finally {
      await app.close();
    }
  });

  test('clickable controls show the hand cursor, disabled ones not-allowed', async () => {
    const { app, page } = await launch(profile);
    try {
      const cursor = (l: Locator) =>
        l.evaluate(
          (el) =>
            (
              globalThis as unknown as { getComputedStyle: (e: unknown) => { cursor: string } }
            ).getComputedStyle(el).cursor,
        );
      await invoke(page, 'settings.update', {
        section: 'general',
        patch: { confirmResponsibleUse: true },
      });
      await expect(page.getByRole('heading', { level: 1, name: 'Capture' })).toBeVisible();

      const nav = page.getByRole('navigation', { name: 'Main' });
      expect(await cursor(nav.getByRole('link', { name: /History/ }))).toBe('pointer');
      expect(await cursor(page.getByRole('button', { name: 'Start capture' }))).toBe('pointer');
      expect(await cursor(page.getByRole('radio', { name: 'Interactive' }))).toBe('pointer');
      const strip = page.getByRole('switch', { name: 'Strip trackers and SEO meta' });
      expect(await cursor(strip)).toBe('pointer');
      expect(await cursor(page.getByText('Strip trackers and SEO meta', { exact: true }))).toBe(
        'pointer',
      );
      // Text fields keep the text cursor.
      expect(await cursor(page.getByRole('textbox', { name: 'Page address' }))).toBe('text');

      await page.keyboard.press('ControlOrMeta+k');
      const palette = page.getByRole('dialog', { name: 'Command palette' });
      await expect(palette).toBeVisible();
      expect(await cursor(palette.getByRole('option').first())).toBe('pointer');
      await page.keyboard.press('Escape');

      await page.keyboard.press('ControlOrMeta+2');
      await expect(page.getByRole('heading', { level: 1, name: 'Uniqueize' })).toBeVisible();
      const start = page.getByRole('button', { name: /^Uniqueize sites/ });
      await expect(start).toBeDisabled();
      expect(await cursor(start)).toBe('not-allowed');
    } finally {
      await app.close();
    }
  });

  test('update states: download indicator, then the Restart to install card (axe, both themes)', async () => {
    const { app, page } = await launch(profile);
    try {
      const sendUpdate = (payload: unknown) =>
        app.evaluate(({ BrowserWindow }, p) => {
          BrowserWindow.getAllWindows()[0]!.webContents.send('event', {
            type: 'updates.state',
            payload: p,
          });
        }, payload);
      await invoke(page, 'settings.update', {
        section: 'general',
        patch: { confirmResponsibleUse: true },
      });
      await expect(page.getByRole('heading', { level: 1, name: 'Capture' })).toBeVisible();
      // CI screens are small: below the narrow breakpoint the sidebar collapses to icons.
      await setViewport(app, page, 1280, 720);
      const sidebar = page.getByRole('complementary', { name: 'Sidebar' });
      await expect(sidebar.getByRole('button', { name: 'Collapse sidebar' })).toBeVisible();
      for (const theme of ['light', 'dark'] as const) {
        await setTheme(page, theme);
        await sendUpdate({ status: 'downloading', version: '9.9.9', progress: 0.42 });
        await expect(sidebar.getByText('Downloading 42%')).toBeVisible();
        expect((await scanA11y(page)).violations, `${theme} downloading`).toEqual([]);

        await sendUpdate({ status: 'ready', version: '9.9.9' });
        const card = sidebar.getByRole('button', {
          name: 'Restart to install Version 9.9.9 is ready',
        });
        await expect(card).toBeVisible();
        await expect(card).toContainText('Version 9.9.9 is ready');
        await expect(sidebar.getByText(/Downloading/)).toHaveCount(0);
        expect((await scanA11y(page)).violations, `${theme} ready`).toEqual([]);
        await sendUpdate({ status: 'idle' });
        await expect(card).toHaveCount(0);
      }

      // Collapsed, the card becomes an icon button named for the version.
      await sidebar.getByRole('button', { name: 'Collapse sidebar' }).click();
      await sendUpdate({ status: 'ready', version: '9.9.9' });
      await expect(
        sidebar.getByRole('button', { name: 'Restart to install version 9.9.9' }),
      ).toBeVisible();
      expect((await scanA11y(page)).violations, 'collapsed ready').toEqual([]);
    } finally {
      await app.close();
    }
  });

  test('a database that cannot be opened shows the start-up error screen', async () => {
    await writeFile(join(profile, 'scrapper.db'), 'this is not a SQLite database'.repeat(200));
    const { app, page } = await launch(profile);
    try {
      await expect(
        page.getByRole('heading', { name: "Scrapper couldn't open its database" }),
      ).toBeVisible();
      await expect(page.getByRole('button', { name: 'Reset database' })).toBeVisible();
      await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
      const r = (await invoke(page, 'settings.get')) as { ok: boolean; error?: { code: string } };
      expect(r.error?.code).toBe('UNSUPPORTED');
      const axe = await scanA11y(page);
      expect(axe.violations).toEqual([]);
    } finally {
      await app.close();
    }
  });
});
