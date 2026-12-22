import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  _electron as electron,
  expect,
  type ElectronApplication,
  type Page,
} from '@playwright/test';

export const appDir = resolve(import.meta.dirname, '../../../apps/desktop');
/** The Uniqueizer edition's main bundle (`pnpm build:uniqueizer`). */
export const uniqueizerEntry = resolve(appDir, 'out-uniqueizer/main/index.js');

export interface ApiResult<T> {
  ok: boolean;
  data: T;
  error?: { code: string; message: string };
}

export function invoke<T = unknown>(
  page: Page,
  channel: string,
  input?: unknown,
): Promise<ApiResult<T>> {
  return page.evaluate(
    ([c, i]) =>
      (
        globalThis as unknown as {
          api: { invoke: (c: string, i?: unknown) => Promise<ApiResult<T>> };
        }
      ).api.invoke(c as string, i),
    [channel, input] as const,
  );
}

export interface Launched {
  app: ElectronApplication;
  page: Page;
  profile: string;
  work: string;
  /** Relaunches on the same profile. */
  restart(): Promise<void>;
  close(): Promise<void>;
}

/** Launches the app on a temp profile with the notice accepted and `work` as the output folder. */
export async function launch(
  opts: {
    env?: Record<string, string>;
    profile?: string;
    work?: string;
    entry?: string;
    /**
     * Playwright emulates `prefers-color-scheme: light` by default, which hides the app's theme
     * from windows that follow the system theme (the toolbars). `true` turns that off.
     */
    realColorScheme?: boolean;
  } = {},
): Promise<Launched> {
  const profile = opts.profile ?? (await mkdtemp(join(tmpdir(), 'scrapper-e2e-')));
  const work = opts.work ?? (await mkdtemp(join(tmpdir(), 'scrapper-e2e-out-')));
  const start = async () => {
    const app = await electron.launch({
      args: [opts.entry ?? appDir, `--user-data-dir=${profile}`],
      env: { ...(process.env as Record<string, string>), ...opts.env },
      // `null` disables the emulation (accepted at runtime; missing from the typings).
      ...(opts.realColorScheme ? ({ colorScheme: null } as object) : {}),
    });
    const page = await app.firstWindow();
    await page.waitForLoadState('domcontentloaded');
    return { app, page };
  };
  const first = await start();
  const l: Launched = {
    ...first,
    profile,
    work,
    restart: async () => {
      await l.app.close();
      Object.assign(l, await start());
    },
    close: async () => {
      await l.app.close();
      await rm(profile, { recursive: true, force: true });
      await rm(work, { recursive: true, force: true });
    },
  };
  await invoke(l.page, 'settings.update', {
    section: 'general',
    patch: { confirmResponsibleUse: true, defaultOutputDir: work },
  });
  await l.page.reload();
  await expect(l.page.getByRole('heading', { level: 1 })).toBeVisible();
  return l;
}

/** Captures `url` statically from the Capture screen and waits for the job to finish. */
export async function captureStatic(page: Page, url: string, status = /^(Succeeded|Partial)$/) {
  await page.keyboard.press('Control+1');
  await page.getByLabel('Page address').fill(url);
  await page.keyboard.press('Control+Enter');
  await expect(page).toHaveURL(/#\/jobs\/[0-9A-Z]{26}$/);
  await expect(page.locator('header').getByText(status)).toBeVisible({ timeout: 30_000 });
  return page.url().split('/').pop()!;
}

/** Answers the next native open/save dialogs in main with `path` (no OS dialog appears). */
export async function stubDialogs(app: ElectronApplication, path: string | string[]) {
  await app.evaluate(({ dialog }, p) => {
    const paths = Array.isArray(p) ? p : [p];
    const open = async () => ({ canceled: false, filePaths: paths });
    const save = async () => ({ canceled: false, filePath: paths[0] });
    Object.assign(dialog, { showOpenDialog: open, showSaveDialog: save });
  }, path);
}
