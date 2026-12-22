// PART 13 §7–8: every screen in light and dark — axe with 0 serious or critical issues — and
// screenshot baselines of the key screens at 900 and 1280 px.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { startSites, type SiteServers } from '../../packages/engine/test/helpers/sites';
import { captureStatic, invoke, launch, type Launched } from './support/app';

let sites: SiteServers;
let l: Launched;

test.beforeAll(async () => {
  sites = await startSites();
});
test.afterAll(() => sites.close());
test.beforeEach(async () => {
  // The toolbars follow the system theme, which the app sets from its theme setting.
  l = await launch({ realColorScheme: true });
});
test.afterEach(() => l.close());

const THEMES = ['light', 'dark'] as const;
const SECTIONS = [
  'general',
  'network',
  'filters',
  'capture',
  'uniqueize',
  'presets',
  'experimental',
  'about',
];

async function setTheme(page: Page, theme: 'light' | 'dark') {
  await invoke(page, 'settings.update', { section: 'general', patch: { theme } });
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

async function setWindowSize(app: ElectronApplication, width: number, height: number) {
  await app.evaluate(
    ({ BrowserWindow }, [w, h]) => {
      const win = BrowserWindow.getAllWindows()[0];
      win?.unmaximize();
      win?.setContentSize(w as number, h as number);
    },
    [width, height] as const,
  );
}

function go(page: Page, hash: string) {
  return page.evaluate((h) => {
    (globalThis as unknown as { location: { hash: string } }).location.hash = h;
  }, hash);
}

/** Serious and critical axe violations only (PART 10 §1), as readable strings. */
async function seriousIssues(page: Page, where: string): Promise<string[]> {
  const r = await new AxeBuilder({ page }).setLegacyMode(true).analyze();
  return r.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map(
      (v) => `${where}: ${v.id} (${v.impact}) ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
    );
}

test('axe: every screen, dialog and tab in light and dark has no serious or critical issue', async () => {
  test.setTimeout(180_000);
  const { app, page } = l;
  // A finished capture for the job detail, its tabs and the preview.
  await captureStatic(page, `${sites.main.origin}/recover/index.html`, /^Partial$/);
  const jobHash = new URL(page.url()).hash;
  const issues: string[] = [];

  for (const theme of THEMES) {
    await setTheme(page, theme);
    const screens: Array<[string, string, string]> = [
      ['capture', '#/capture', 'Capture'],
      ['uniqueize', '#/uniqueize', 'Uniqueize'],
      ['history', '#/history', 'History'],
    ];
    for (const [name, hash, heading] of screens) {
      await go(page, hash);
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
      issues.push(...(await seriousIssues(page, `${name} (${theme})`)));
    }
    for (const section of SECTIONS) {
      await go(page, `#/settings/${section}`);
      await expect(page).toHaveURL(new RegExp(`#/settings/${section}$`));
      await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
      issues.push(...(await seriousIssues(page, `settings/${section} (${theme})`)));
    }

    // Job detail and its tabs.
    await go(page, jobHash);
    await expect(page.getByRole('tab', { name: /Pages/ })).toBeVisible();
    for (const tab of [/Pages/, /Assets/, /Log/]) {
      await page.getByRole('tab', { name: tab }).click();
      issues.push(...(await seriousIssues(page, `job ${String(tab)} (${theme})`)));
    }

    // Command palette and keyboard shortcuts sheet.
    await page.keyboard.press('Control+K');
    await expect(page.getByRole('dialog')).toBeVisible();
    issues.push(...(await seriousIssues(page, `command palette (${theme})`)));
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await page.getByRole('heading', { level: 1 }).first().click();
    await page.keyboard.press('Shift+?');
    await expect(page.getByRole('dialog', { name: /Keyboard shortcuts/ })).toBeVisible();
    issues.push(...(await seriousIssues(page, `shortcuts (${theme})`)));
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: /Keyboard shortcuts/ })).toBeHidden();
  }

  // Preview toolbar (both themes follow the app theme).
  await go(page, jobHash);
  const previewEvent = app.waitForEvent('window', (p) => p.url().includes('/renderer/preview/'));
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  const toolbar = await previewEvent;
  await expect(toolbar.getByRole('button', { name: /Remote requests blocked/ })).toBeVisible();
  for (const theme of THEMES) {
    await setTheme(page, theme);
    await expect(toolbar.locator('html')).toHaveAttribute('data-theme', theme);
    issues.push(...(await seriousIssues(toolbar, `preview toolbar (${theme})`)));
  }

  expect(issues).toEqual([]);
});

test('screenshot baselines: key screens at 900 and 1280 px, light and dark', async () => {
  test.setTimeout(180_000);
  const { app, page } = l;
  await page.evaluate(async () => {
    await (globalThis as unknown as { document: { fonts: { ready: Promise<unknown> } } }).document
      .fonts.ready;
  });
  const screens: Array<[string, string, (p: Page) => Promise<void>]> = [
    [
      'uniqueize',
      '#/uniqueize',
      (p) => expect(p.getByRole('heading', { level: 1, name: 'Uniqueize' })).toBeVisible(),
    ],
    [
      'history-empty',
      '#/history',
      (p) => expect(p.getByRole('heading', { level: 1, name: 'History' })).toBeVisible(),
    ],
    [
      'settings-filters',
      '#/settings/filters',
      (p) => expect(p.getByText('Element selectors').first()).toBeVisible(),
    ],
  ];
  for (const width of [900, 1280]) {
    await setWindowSize(app, width, 720);
    await expect
      .poll(() => page.evaluate(() => (globalThis as unknown as { innerWidth: number }).innerWidth))
      .toBe(width);
    for (const theme of THEMES) {
      await setTheme(page, theme);
      for (const [name, hash, ready] of screens) {
        await go(page, hash);
        await ready(page);
        await page.mouse.move(width - 1, 719);
        await page.evaluate(() =>
          (
            globalThis as unknown as { document: { activeElement: { blur?: () => void } | null } }
          ).document.activeElement?.blur?.(),
        );
        await expect(page).toHaveScreenshot(`${name}-${width}-${theme}.png`, {
          animations: 'disabled',
          caret: 'hide',
          maxDiffPixelRatio: 0.01,
          // Paths contain the machine's user folder; the version changes with every release.
          mask: [page.getByLabel('Save to'), page.getByText(/^v\d+\.\d+/)],
        });
      }
    }
  }
});

test('reduced motion: animations and transitions shrink to 1 ms (PART 9 §8)', async () => {
  const { page } = l;
  // The E2E project has no DOM typings: read the computed style through a narrow cast.
  const animation = () =>
    page.getByRole('dialog', { name: 'Command palette' }).evaluate((el) => {
      const g = globalThis as unknown as {
        getComputedStyle(e: unknown): { animationDuration: string };
      };
      return g.getComputedStyle(el).animationDuration;
    });
  await page.keyboard.press('Control+K');
  expect(await animation()).not.toBe('0.001s');
  await page.keyboard.press('Escape');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.keyboard.press('Control+K');
  expect(await animation()).toBe('0.001s');
});
