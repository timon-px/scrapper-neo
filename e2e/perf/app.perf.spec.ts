// PART 10 §6: start-up, renderer long tasks and memory of the built app.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron, expect, test, type Page } from '@playwright/test';
import { startPerfSite, type PerfSite } from '../../packages/engine/test/helpers/perf-site';
import { appDir, invoke, launch } from '../tests/support/app';

const report = (name: string, value: string) => console.log(`[perf] ${name}: ${value}`);
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

/** Launch → the first interactive element is visible and enabled. */
async function timeLaunch(
  profile: string,
  firstInteractive: (p: Page) => ReturnType<Page['getByRole']>,
) {
  const t0 = performance.now();
  const app = await electron.launch({ args: [appDir, `--user-data-dir=${profile}`] });
  const page = await app.firstWindow();
  await expect(firstInteractive(page)).toBeEnabled({ timeout: 20_000 });
  const ms = performance.now() - t0;
  await app.close();
  return ms;
}

test('start-up: median of 5 cold (new profile) and 5 warm launches', async () => {
  const cold: number[] = [];
  const warm: number[] = [];
  const profiles: string[] = [];
  try {
    for (let i = 0; i < 5; i++) {
      const profile = await mkdtemp(join(tmpdir(), 'scrapper-perf-'));
      profiles.push(profile);
      // A new profile creates the database and opens on the first-run notice.
      cold.push(await timeLaunch(profile, (p) => p.getByRole('button', { name: 'Get started' })));
    }
    // Accept the notice once, then measure launches onto the Capture screen.
    const l = await launch({ profile: profiles[0]! });
    await l.app.close();
    for (let i = 0; i < 5; i++) {
      warm.push(
        await timeLaunch(profiles[0]!, (p) => p.getByRole('textbox', { name: 'Page address' })),
      );
    }
  } finally {
    for (const p of profiles) await rm(p, { recursive: true, force: true });
  }
  report(
    'start-up cold (median of 5)',
    `${median(cold).toFixed(0)} ms [${cold.map((x) => x.toFixed(0)).join(', ')}] (target ≤ 2000 ms)`,
  );
  report(
    'start-up warm (median of 5)',
    `${median(warm).toFixed(0)} ms [${warm.map((x) => x.toFixed(0)).join(', ')}] (target ≤ 1000 ms)`,
  );
  expect(median(cold)).toBeLessThanOrEqual(2000);
  expect(median(warm)).toBeLessThanOrEqual(1000);
});

test.describe('during the big job (kitchen-sink-200)', () => {
  let site: PerfSite;
  test.beforeAll(async () => {
    site = await startPerfSite(50);
  });
  test.afterAll(() => site.close());

  test('no renderer long task over 50 ms; all processes ≤ 600 MB', async () => {
    const l = await launch();
    try {
      const { page, app } = l;
      await page.keyboard.press('ControlOrMeta+1');
      // Long tasks are observed from before the job starts until it has finished, with the
      // phase they fell in (marked from the test) so a regression points at its screen.
      await page.evaluate(() => {
        interface Script {
          invoker: string;
          sourceURL: string;
          sourceFunctionName: string;
          duration: number;
        }
        const g = globalThis as unknown as {
          __longTasks: Array<{ ms: number; phase: string }>;
          __frames: string[];
          __phase: string;
        };
        g.__longTasks = [];
        g.__frames = [];
        g.__phase = 'start';
        // Node's PerformanceObserver typings lack the browser-only entry types.
        new PerformanceObserver((list) => {
          for (const e of list.getEntries())
            g.__longTasks.push({ ms: e.duration, phase: g.__phase });
        }).observe({ type: 'longtask' as 'mark' });
        // Long animation frames name the scripts that ran, to explain a long task if one occurs.
        new PerformanceObserver((list) => {
          for (const e of list.getEntries() as unknown as Array<{
            startTime: number;
            duration: number;
            renderStart: number;
            styleAndLayoutStart: number;
            blockingDuration: number;
            scripts: Script[];
          }>) {
            if (e.duration <= 50) continue;
            const scripts = e.scripts
              .map(
                (x) =>
                  `${x.invoker} ${x.sourceFunctionName || '?'}@${x.sourceURL.split('/').pop()} ${x.duration.toFixed(0)} ms`,
              )
              .join('; ');
            const end = e.startTime + e.duration;
            const render = e.renderStart ? end - e.renderStart : 0;
            const layout = e.styleAndLayoutStart ? end - e.styleAndLayoutStart : 0;
            g.__frames.push(
              `${e.duration.toFixed(0)} ms (${g.__phase}; blocking ${e.blockingDuration.toFixed(0)}, ` +
                `render ${render.toFixed(0)}, style+layout ${layout.toFixed(0)}): ` +
                (scripts || 'no script over 5 ms'),
            );
          }
        }).observe({ type: 'long-animation-frame' as 'mark' });
      });
      const phase = (name: string) =>
        page.evaluate((n) => {
          (globalThis as unknown as { __phase: string }).__phase = n;
        }, name);

      // Working set counts shared pages (Chromium's DLLs) once per process; private bytes
      // (Windows) count each process's own memory only. Both are recorded (see DECISIONS).
      const sample = () =>
        app.evaluate(({ app: a }) =>
          a.getAppMetrics().map((m) => ({
            type: m.type,
            ws: m.memory.workingSetSize / 1024,
            priv: (m.memory.privateBytes ?? m.memory.workingSetSize) / 1024,
          })),
        );
      type Sample = Awaited<ReturnType<typeof sample>>;
      const sum = (ms: Sample, k: 'ws' | 'priv') => ms.reduce((n, m) => n + m[k], 0);
      const idle = await sample();
      let peakWs = 0;
      let peakPriv = 0;
      let peakDetail = '';
      let sampling = true;
      const sampler = (async () => {
        while (sampling) {
          const metrics = await sample();
          peakWs = Math.max(peakWs, sum(metrics, 'ws'));
          if (sum(metrics, 'priv') > peakPriv) {
            peakPriv = sum(metrics, 'priv');
            peakDetail = metrics.map((m) => `${m.type} ${m.priv.toFixed(0)}`).join(', ');
          }
          await new Promise((r) => setTimeout(r, 250));
        }
      })();

      const t0 = performance.now();
      await page.getByLabel('Page address').fill(site.url('/kitchen-sink-200'));
      await phase('job');
      await page.keyboard.press('ControlOrMeta+Enter');
      await expect(page).toHaveURL(/#\/jobs\/[0-9A-Z]{26}$/);
      await expect(page.locator('header').getByText('Succeeded', { exact: true })).toBeVisible({
        timeout: 60_000,
      });
      const seconds = (performance.now() - t0) / 1000;
      await phase('finished');
      await page.waitForTimeout(500);
      // Open the Assets tab too: the 200-row table is the heaviest render.
      await phase('assets tab');
      await page.getByRole('tab', { name: 'Assets' }).click();
      await expect(page.getByRole('tabpanel').getByRole('row').nth(200)).toBeVisible();
      await page.waitForTimeout(500);
      sampling = false;
      await sampler;

      const { tasks, frames } = await page.evaluate(() => {
        const g = globalThis as unknown as {
          __longTasks: Array<{ ms: number; phase: string }>;
          __frames: string[];
        };
        return { tasks: g.__longTasks, frames: g.__frames };
      });
      const longTasks = tasks.map((t) => t.ms);
      const id = page.url().split('/').pop()!;
      const job = await invoke<{ job: { summary: { assetsDownloaded: number } } }>(
        page,
        'jobs.get',
        { id },
      );
      report(
        'app capture kitchen-sink-200',
        `${seconds.toFixed(2)} s, ${job.data.job.summary.assetsDownloaded} assets`,
      );
      report(
        'renderer long tasks',
        tasks.length
          ? `${tasks.map((t) => `${t.ms.toFixed(0)} ms (${t.phase})`).join(', ')}`
          : 'none (target: none > 50 ms)',
      );
      report('long animation frames', frames.join(' | ') || 'none recorded');
      report(
        'memory, all processes',
        `idle: working set ${sum(idle, 'ws').toFixed(0)} MB, private ${sum(idle, 'priv').toFixed(0)} MB; ` +
          `peak: working set ${peakWs.toFixed(0)} MB, private ${peakPriv.toFixed(0)} MB ` +
          `(${peakDetail}) (target ≤ 600 MB)`,
      );
      expect(longTasks.filter((d) => d > 50)).toEqual([]);
      expect(peakPriv).toBeLessThanOrEqual(600);
    } finally {
      await l.close();
    }
  });
});
