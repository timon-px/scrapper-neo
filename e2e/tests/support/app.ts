import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import {
  _electron as electron,
  expect,
  type ElectronApplication,
  type Page,
} from '@playwright/test';

export const appDir = resolve(import.meta.dirname, '../../../apps/desktop');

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
      env: {
        ...(process.env as Record<string, string>),
        // E2E has no internet: proxy geolocation goes nowhere unless a spec serves it.
        SCRAPPER_PROXY_GEO_URL: 'http://127.0.0.1:9/geo',
        ...opts.env,
      },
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
    // English whatever the OS language: the specs read the English interface.
    patch: { confirmResponsibleUse: true, defaultOutputDir: work, language: 'en' },
  });
  await l.page.reload();
  await expect(l.page.getByRole('heading', { level: 1 })).toBeVisible();
  return l;
}

/** Captures `url` statically from the Capture screen and waits for the job to finish. */
export async function captureStatic(page: Page, url: string, status = /^(Succeeded|Partial)$/) {
  await page.keyboard.press('ControlOrMeta+1');
  await page.getByLabel('Page address').fill(url);
  await page.keyboard.press('ControlOrMeta+Enter');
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

/**
 * Sets the main window's content size and waits until the page reports it. CI
 * screens are smaller than 1280 px, so the window opens narrower (sidebar as a rail) and a resize
 * applies in steps; screenshots and layout checks must start from the final size.
 */
export async function setViewport(
  app: ElectronApplication,
  page: Page,
  width: number,
  height: number,
) {
  await app.evaluate(
    ({ BrowserWindow }, [w, h]) => {
      const win = BrowserWindow.getAllWindows()[0];
      win?.unmaximize();
      win?.setContentSize(w as number, h as number);
    },
    [width, height] as const,
  );
  // The OS may clamp the height to the screen (macOS runners fit ~677 px of content): wait for
  // the requested width and for the page to match the window's actual content height.
  await expect
    .poll(async () => {
      const [, actualHeight = 0] = await app.evaluate(
        ({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.getContentSize() ?? [0, 0],
      );
      const inner = await page.evaluate(() => {
        const g = globalThis as unknown as { innerWidth: number; innerHeight: number };
        return [g.innerWidth, g.innerHeight];
      });
      return inner[0] === width && inner[1] === actualHeight && actualHeight <= height;
    })
    .toBe(true);
}

/** Scrolls every scrolled element back to the top (clicks scroll their target into view). */
export function scrollToTop(page: Page) {
  return page.evaluate(() => {
    const d = (
      globalThis as unknown as {
        document: { querySelectorAll(s: string): Iterable<{ scrollTop: number }> };
      }
    ).document;
    for (const el of d.querySelectorAll('*')) if (el.scrollTop) el.scrollTop = 0;
  });
}

/**
 * axe scan of an app page. Toasts are left out: Sonner stacks them on top of each other and
 * animates them, so axe reads a description over the action button of the toast behind it. Their
 * colours are checked by the token contrast test (see docs/DECISIONS.md).
 */
export async function scanA11y(page: Page) {
  // Settled colours only: dialogs fade in and themes cross-fade, and a slow machine would
  // otherwise be measured mid-animation (partly transparent text). Endless spinners are skipped.
  await page.evaluate(async () => {
    interface Anim {
      finished: Promise<unknown>;
      effect: { getComputedTiming(): { iterations?: number } } | null;
    }
    const d = (globalThis as unknown as { document: { getAnimations(): Anim[] } }).document;
    const finite = d
      .getAnimations()
      .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity);
    await Promise.all(finite.map((a) => a.finished.catch(() => undefined)));
  });
  return new AxeBuilder({ page }).setLegacyMode(true).exclude('[data-sonner-toaster]').analyze();
}
