import { existsSync, realpathSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test, type Page } from '@playwright/test';

const appDir = resolve(import.meta.dirname, '../../apps/desktop');

interface ApiResult<T> {
  ok: boolean;
  data: T;
  error?: { code: string; message: string };
}

/** Calls `window.api.invoke` in the renderer, like the UI does. */
function invoke<T = unknown>(page: Page, channel: string, input?: unknown): Promise<ApiResult<T>> {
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

const UNIQUEIZE_OPTIONS = {
  transforms: { colorJitter: true, homoglyphs: false },
  onCollision: 'overwrite',
  advanced: {
    excludedFolders: ['send'],
    randomAttrProbability: 0.3,
    renameFileExtensions: ['png'],
    keepFilenames: ['favicon.ico'],
  },
};

test('desktop core: database, IPC router and the engine utility process', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'scrapper-e2e-profile-'));
  const work = await mkdtemp(join(tmpdir(), 'scrapper-e2e-work-'));
  await mkdir(join(work, 'landing'));
  await writeFile(
    join(work, 'landing', 'index.html'),
    '<html><head><title>T</title></head><body><p class="a">Hello</p></body></html>',
  );

  const app = await electron.launch({ args: [appDir, `--user-data-dir=${profile}`] });
  try {
    const page = await app.firstWindow();
    const userData = await app.evaluate(({ app }) => app.getPath('userData'));
    // Real paths: macOS's temp folder is a symlink (/var → /private/var).
    expect(realpathSync(userData)).toBe(realpathSync(profile));

    // Settings come from the database, with secrets hidden.
    const settings = await invoke<{ network: { proxies: unknown[] } }>(page, 'settings.get');
    expect(settings.ok).toBe(true);
    expect(settings.data.network.proxies).toEqual([]);
    expect(existsSync(join(profile, 'scrapper.db'))).toBe(true);
    expect(existsSync(join(profile, 'logs', 'main.log'))).toBe(true);

    // Invalid input is rejected with the contract's error shape.
    const bad = await invoke(page, 'validate.url', { url: 'ftp://x' });
    expect(bad).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });

    // A uniqueize job runs in the engine utility process and is persisted.
    const created = await invoke<{ job: { id: string } }>(page, 'jobs.createUniqueize', {
      sources: [join(work, 'landing')],
      outputDir: work,
      options: UNIQUEIZE_OPTIONS,
    });
    expect(created.ok).toBe(true);
    const id = created.data.job.id;
    await expect
      .poll(
        async () =>
          (await invoke<{ job: { status: string } }>(page, 'jobs.get', { id })).data.job.status,
        { timeout: 20_000 },
      )
      .toBe('succeeded');
    expect((await readdir(work)).sort()).toEqual(['landing', 'landing-unique']);

    const engines = await app.evaluate(
      ({ app }) =>
        app.getAppMetrics().filter((m) => m.type === 'Utility' && m.name === 'Scrapper Engine')
          .length,
    );
    expect(engines).toBe(1);
  } finally {
    await app.close();
    await rm(work, { recursive: true, force: true });
    await rm(profile, { recursive: true, force: true }).catch(() => undefined);
  }
});
