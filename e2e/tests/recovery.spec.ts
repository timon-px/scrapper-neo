import { readdir, rm } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { startSites, type SiteServers } from '../../packages/engine/test/helpers/sites';
import { invoke, launch, type Launched } from './support/app';

let sites: SiteServers;
const timers = new Set<ReturnType<typeof setTimeout>>();

test.beforeAll(async () => {
  sites = await startSites({
    // Never finishes on its own: the job is still running when the app is killed.
    '/slow': (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.write('<!DOCTYPE html><html><body>');
      const t = setTimeout(() => res.end('</body></html>'), 120_000);
      timers.add(t);
      res.on('close', () => clearTimeout(t));
    },
  });
});
test.afterAll(async () => {
  for (const t of timers) clearTimeout(t);
  await sites.close();
});

test('journey 12: killing the app mid-job → after relaunch the job is Interrupted', async () => {
  const first: Launched = await launch();
  const { page, app, profile, work } = first;
  await page.keyboard.press('ControlOrMeta+1');
  await page.getByLabel('Page address').fill(`${sites.main.origin}/slow`);
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(page).toHaveURL(/#\/jobs\/[0-9A-Z]{26}$/);
  const id = page.url().split('/').pop()!;
  await expect(page.locator('header').getByText('Running', { exact: true })).toBeVisible();

  // A hard kill of Electron's main process (not the launcher Playwright started): no before-quit,
  // no clean shutdown. On Windows this is TerminateProcess.
  const pid = await app.evaluate(() => process.pid);
  process.kill(pid, 'SIGKILL');
  await expect
    .poll(() => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    })
    .toBe(false);

  // The killed app's child processes hold the single-instance lock for a moment; a user would
  // relaunch a few seconds later.
  let second: Launched | undefined;
  for (let attempt = 0; !second; attempt++) {
    try {
      second = await launch({ profile, work });
    } catch (e) {
      if (attempt >= 20) throw e;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  try {
    await second.page.evaluate((jobId) => {
      (globalThis as unknown as { location: { hash: string } }).location.hash = `#/jobs/${jobId}`;
    }, id);
    await expect(
      second.page.locator('header').getByText('Interrupted', { exact: true }),
    ).toBeVisible();
    await expect(second.page.getByRole('alert')).toContainText(
      'The app was closed before this job finished',
    );
    const job = await invoke<{ job: { status: string; error: { code: string } } }>(
      second.page,
      'jobs.get',
      { id },
    );
    expect(job.data.job).toMatchObject({ status: 'failed', error: { code: 'INTERRUPTED' } });
    // JOB-5: nothing from the interrupted run is left in the output folder.
    expect(await readdir(work)).toEqual([]);
  } finally {
    await second.close();
    await rm(profile, { recursive: true, force: true });
  }
});
