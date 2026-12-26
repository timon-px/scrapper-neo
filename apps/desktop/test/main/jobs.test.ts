import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { JobDTO, JobLog, JobProgress, JobStatus } from '@scrapper/contracts';
import { JOB_TRANSITIONS, canTransition } from '@scrapper/contracts';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  startFixtureServer,
  send,
  type FixtureServer,
} from '../../../../packages/engine/test/helpers/server';
import { AppFailure } from '../../src/main/errors';
import { retriedSummary } from '../../src/main/jobs/service';
import { Batcher, Throttle } from '../../src/main/jobs/throttle';
import {
  createHarness,
  FakeHost,
  InProcessHost,
  SCRAPE_OPTIONS,
  tempDir,
  UNIQUEIZE_OPTIONS,
  type Harness,
} from './helpers';

async function failure(fn: () => unknown): Promise<AppFailure> {
  try {
    await fn();
  } catch (e) {
    if (e instanceof AppFailure) return e;
    throw e;
  }
  throw new Error('expected an AppFailure');
}

const updates = (h: Harness, id: string) =>
  h.events
    .filter((e) => e.event === 'job.updated' && (e.payload as JobDTO).id === id)
    .map((e) => (e.payload as JobDTO).status);

const until = async (cond: () => boolean, ms = 15_000) => {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
};

let dir: string;
beforeAll(async () => {
  dir = await tempDir();
  await writeFile(join(dir, 'a.html'), '<html><body><p class="x">Hello</p></body></html>');
  await mkdir(join(dir, 'site', 'img'), { recursive: true });
  await writeFile(
    join(dir, 'site', 'index.html'),
    '<html><body><div><img src="img/logo.png"></div></body></html>',
  );
  await writeFile(join(dir, 'site', 'img', 'logo.png'), 'png');
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

const uniqueizeInput = (sources = [join(dir, 'site')]) => ({
  sources,
  outputDir: dir,
  options: UNIQUEIZE_OPTIONS,
});

describe('state machine (JOB-2)', () => {
  it('allows exactly the listed transitions', () => {
    expect(canTransition('queued', 'running')).toBe(true);
    expect(canTransition('queued', 'awaiting_capture')).toBe(true);
    expect(canTransition('awaiting_capture', 'running')).toBe(true);
    expect(canTransition('running', 'partial')).toBe(true);
    expect(canTransition('queued', 'succeeded')).toBe(false);
    expect(canTransition('awaiting_capture', 'succeeded')).toBe(false);
    expect(canTransition('failed', 'running')).toBe(false);
    expect(canTransition('cancelled', 'queued')).toBe(false);
    expect(Object.keys(JOB_TRANSITIONS)).toHaveLength(7);
  });
});

describe('throttling helpers', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('Throttle sends the first value, then at most one per interval with the latest value', () => {
    const sent: number[] = [];
    const t = new Throttle<number>(
      100,
      (v) => sent.push(v),
      () => Date.now(),
    );
    t.push(1);
    t.push(2);
    t.push(3);
    expect(sent).toEqual([1]);
    vi.advanceTimersByTime(100);
    expect(sent).toEqual([1, 3]);
    t.push(4);
    t.flush();
    expect(sent).toEqual([1, 3, 4]);
    t.push(5);
    t.push(6);
    t.cancel();
    vi.advanceTimersByTime(500);
    // 5 and 6 fell inside the interval after 4, so cancel() dropped them.
    expect(sent).toEqual([1, 3, 4]);
  });

  it('Batcher hands over items once per interval', () => {
    const batches: number[][] = [];
    const b = new Batcher<number>(250, (items) => batches.push(items));
    b.push(1, 2);
    b.push(3);
    expect(batches).toEqual([]);
    vi.advanceTimersByTime(250);
    expect(batches).toEqual([[1, 2, 3]]);
    b.flush();
    expect(batches).toHaveLength(1);
  });
});

describe('JobService with a scripted host', () => {
  let h: Harness;
  let host: FakeHost;
  beforeEach(() => {
    host = new FakeHost();
    h = createHarness({ host });
  });
  afterEach(() => h.close());

  it('creates a scrape job with a normalised URL, host title and filter snapshot', async () => {
    const job = await h.jobs.createScrape({
      url: ' Example.com/landing ',
      mode: 'static',
      outputDir: dir,
      options: SCRAPE_OPTIONS,
    });
    expect(job).toMatchObject({
      type: 'scrape',
      mode: 'static',
      status: 'running',
      title: 'example.com',
    });
    expect(job.input).toMatchObject({ url: 'https://example.com/landing' });
    expect(
      (job.options as { filters: { srcKeywords: string[] } }).filters.srcKeywords.length,
    ).toBeGreaterThan(5);
    expect(updates(h, job.id)).toEqual(['queued', 'running']);
    const run = host.runs[0]!;
    expect(run.job.type).toBe('scrape');
    expect(run.job.type === 'scrape' && run.job.documents).toBeNull();
  });

  it('validates scrape input before creating a job', async () => {
    const bad = await failure(() =>
      h.jobs.createScrape({
        url: 'ftp://x',
        mode: 'static',
        outputDir: dir,
        options: SCRAPE_OPTIONS,
      }),
    );
    expect(bad.code).toBe('VALIDATION_ERROR');
    expect(bad.message).toBe('Enter a web address that starts with http:// or https://');
    // A folder under a file can't be created.
    const blocker = join(dir, 'a-file');
    await writeFile(blocker, '');
    const missing = await failure(() =>
      h.jobs.createScrape({
        url: 'example.com',
        mode: 'static',
        outputDir: join(blocker, 'nope'),
        options: SCRAPE_OPTIONS,
      }),
    );
    expect(missing.code).toBe('FS_ERROR');
    expect(missing.message).toBe("This folder doesn't exist");
    const interactive = await failure(() =>
      h.jobs.createScrape({
        url: 'example.com',
        mode: 'interactive',
        outputDir: dir,
        options: SCRAPE_OPTIONS,
      }),
    );
    expect(interactive.code).toBe('UNSUPPORTED');
    expect(h.jobs.list().total).toBe(0);
    // A missing folder whose parent is writable is created, with its missing parents.
    const created = join(dir, 'new', 'deeper');
    await h.jobs.createScrape({
      url: 'example.com',
      mode: 'static',
      outputDir: created,
      options: SCRAPE_OPTIONS,
    });
    expect((await stat(created)).isDirectory()).toBe(true);
  });

  it('titles uniqueize jobs by site name or count', async () => {
    expect((await h.jobs.createUniqueize(uniqueizeInput())).title).toBe('site');
    expect(
      (await h.jobs.createUniqueize(uniqueizeInput([join(dir, 'site'), join(dir, 'offer.zip')])))
        .title,
    ).toBe('2 sites');
  });

  it('refuses an output folder inside a site folder', async () => {
    await expect(
      h.jobs.createUniqueize({ ...uniqueizeInput(), outputDir: join(dir, 'site', 'out') }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      message: 'Choose a folder outside the site folders',
    });
    await expect(
      h.jobs.createUniqueize({ ...uniqueizeInput(), outputDir: join(dir, 'site') }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('checks every site folder when copies go next to their sites', async () => {
    const job = await h.jobs.createUniqueize({ ...uniqueizeInput(), nextToSources: true });
    expect(job.outputDir).toBe(dir);
    // A site whose folder is gone (it can't be created again) is refused before the job starts.
    await expect(
      h.jobs.createUniqueize({
        ...uniqueizeInput([join(dir, 'site'), join(dir, 'missing', 'x.zip')]),
        nextToSources: true,
      }),
    ).rejects.toMatchObject({ code: 'FS_ERROR', message: /no longer exists/ });
    // Never created: it would hold the site.
    await expect(stat(join(dir, 'missing'))).rejects.toMatchObject({ code: 'ENOENT' });
    // A re-run says how many sites went missing (not that an output folder did).
    await writeFile(join(dir, 'offer.zip'), '');
    const two = await h.jobs.createUniqueize({
      ...uniqueizeInput([join(dir, 'site'), join(dir, 'offer.zip')]),
      nextToSources: true,
    });
    host.finish(two.id);
    const again = await h.jobs.rerun(two.id);
    expect(again.parentJobId).toBe(two.id);
    host.finish(again.id);
    await rm(join(dir, 'offer.zip'));
    await expect(h.jobs.rerun(two.id)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      message: '1 of 2 sites was moved or deleted',
    });
  });

  it('runs a capture through its own proxy and other jobs through the default', async () => {
    const office = h.settings.createProxy({
      protocol: 'http',
      host: 'office.local',
      port: 3128,
      username: 'u',
      password: 'pw',
    });
    const home = h.settings.createProxy({ protocol: 'socks5', host: 'home.local', port: 1080 });
    const viaHome = await h.jobs.createScrape({
      url: 'example.com',
      mode: 'static',
      outputDir: dir,
      options: SCRAPE_OPTIONS,
      proxyId: home.id,
    });
    expect(viaHome.input).toMatchObject({ proxyId: home.id });
    const direct = await h.jobs.createScrape({
      url: 'example.com',
      mode: 'static',
      outputDir: dir,
      options: SCRAPE_OPTIONS,
    });
    expect(host.runs[0]!.job.settings.proxy).toEqual({
      enabled: true,
      protocol: 'socks5',
      host: 'home.local',
      port: 1080,
    });
    expect(host.runs[1]!.job.settings.proxy.enabled).toBe(false);
    host.finish(viaHome.id);
    host.finish(direct.id);
    // Uniqueize (text rewrite) uses the default proxy: the first one saved.
    await h.jobs.createUniqueize(uniqueizeInput());
    expect(host.runs[2]!.job.settings.proxy).toMatchObject({
      host: 'office.local',
      username: 'u',
      password: 'pw',
    });
    expect(h.settings.defaultProxyId()).toBe(office.id);
  });

  it('records and logs the proxy of a capture, without credentials, kept after the proxy changes', async () => {
    const office = h.settings.createProxy({
      name: 'Office',
      protocol: 'http',
      host: 'office.local',
      port: 3128,
      username: 'u',
      password: 'pw',
    });
    h.settings.setProxyLocation(office.id, {
      country: 'DE',
      city: 'Berlin',
      checkedAt: '2026-12-22T10:00:00.000Z',
    });
    const job = await h.jobs.createScrape({
      url: 'example.com',
      mode: 'static',
      outputDir: dir,
      options: SCRAPE_OPTIONS,
      proxyId: office.id,
    });
    const used = {
      name: 'Office',
      protocol: 'http',
      host: 'office.local',
      port: 3128,
      location: { country: 'DE', city: 'Berlin', checkedAt: '2026-12-22T10:00:00.000Z' },
    };
    expect(job.proxy).toEqual(used);
    host.finish(job.id);
    expect(h.jobs.logs(job.id).items.map((l) => l.message)).toContain(
      'Proxy: Office (http://office.local:3128), exits in DE',
    );
    // Renaming and deleting the proxy leaves the record as it was.
    h.settings.updateProxy(office.id, { name: 'Renamed' });
    h.settings.deleteProxy(office.id);
    expect(h.jobs.get(job.id).job.proxy).toEqual(used);
    expect(JSON.stringify(h.jobs.get(job.id).job)).not.toMatch(/"username"|"password"|passwordEnc/);

    const direct = await h.jobs.createScrape({
      url: 'example.com',
      mode: 'static',
      outputDir: dir,
      options: SCRAPE_OPTIONS,
    });
    expect(direct.proxy).toBeUndefined();
    host.finish(direct.id);
    expect(h.jobs.logs(direct.id).items.map((l) => l.message)).toContain(
      'No proxy: connecting directly',
    );
  });

  it('refuses a capture with an unknown proxy and fails a queued one whose proxy was deleted', async () => {
    const bad = await failure(() =>
      h.jobs.createScrape({
        url: 'example.com',
        mode: 'static',
        outputDir: dir,
        options: SCRAPE_OPTIONS,
        proxyId: 'gone',
      }),
    );
    expect(bad.code).toBe('VALIDATION_ERROR');
    expect(bad.details?.issues).toEqual([{ path: ['proxyId'], message: 'Unknown proxy' }]);

    const p = h.settings.createProxy({ protocol: 'http', host: 'p.local', port: 1 });
    h.settings.update('general', { maxConcurrentJobs: 1 });
    const first = await h.jobs.createUniqueize(uniqueizeInput());
    const queued = await h.jobs.createScrape({
      url: 'example.com',
      mode: 'static',
      outputDir: dir,
      options: SCRAPE_OPTIONS,
      proxyId: p.id,
    });
    expect(queued.status).toBe('queued');
    h.settings.deleteProxy(p.id);
    host.finish(first.id);
    expect(h.jobs.get(queued.id).job).toMatchObject({
      status: 'failed',
      error: {
        code: 'VALIDATION_ERROR',
        message: 'This proxy no longer exists. Choose another one.',
      },
    });
    expect(host.runs.map((r) => r.jobId)).toEqual([first.id]);
  });

  it('runs at most maxConcurrentJobs; the third starts when one finishes (JOB AC 1)', async () => {
    const a = await h.jobs.createUniqueize(uniqueizeInput());
    const b = await h.jobs.createUniqueize(uniqueizeInput());
    const c = await h.jobs.createUniqueize(uniqueizeInput());
    expect([a.status, b.status, c.status]).toEqual(['running', 'running', 'queued']);
    expect(host.runs.map((r) => r.jobId)).toEqual([a.id, b.id]);
    host.finish(a.id);
    expect(host.runs.map((r) => r.jobId)).toEqual([a.id, b.id, c.id]);
    expect(h.jobs.get(c.id).job.status).toBe('running');
    // Raising the limit starts queued jobs at once.
    const d = await h.jobs.createUniqueize(uniqueizeInput());
    expect(h.jobs.get(d.id).job.status).toBe('queued');
    h.settings.update('general', { maxConcurrentJobs: 3 });
    h.jobs.settingsChanged();
    expect(h.jobs.get(d.id).job.status).toBe('running');
  });

  it('persists the result: status, summary, output dir, final host title and outputs', async () => {
    const job = await h.jobs.createScrape({
      url: 'example.com',
      mode: 'static',
      outputDir: dir,
      options: SCRAPE_OPTIONS,
    });
    host.send({
      kind: 'event',
      jobId: job.id,
      event: {
        type: 'output',
        output: {
          kind: 'page',
          ordinal: 0,
          path: '/out/index.html',
          source: 'https://www.example.com/',
          status: 'ok',
          bytes: 10,
          httpStatus: 200,
        },
      },
    });
    host.finish(job.id, 'partial', {
      outputDir: '/out',
      summary: {
        durationMs: 9,
        warnings: ['w'],
        finalUrl: 'https://www.example.com/',
        assetsFailed: 1,
      },
    });
    const got = h.jobs.get(job.id);
    expect(got.job).toMatchObject({
      status: 'partial',
      outputDir: '/out',
      title: 'www.example.com',
      summary: { assetsFailed: 1, warnings: ['w'] },
    });
    expect(got.job.finishedAt).toBeDefined();
    expect(got.outputs).toEqual([
      expect.objectContaining({ path: '/out/index.html', httpStatus: 200 }),
    ]);
  });

  it('throttles progress to ≤ 10/s, keeps it monotonic, and batches logs and assets', async () => {
    vi.useFakeTimers();
    try {
      h.clock.now = Date.now();
      const job = await h.jobs.createScrape({
        url: 'example.com',
        mode: 'static',
        outputDir: dir,
        options: SCRAPE_OPTIONS,
      });
      const counters = {
        assetsDone: 0,
        assetsTotal: 0,
        assetsFailed: 0,
        filesDone: 0,
        filesTotal: 0,
      };
      const ratios = [0.1, 0.3, 0.2, 0.5, 0.4, 0.6];
      for (const ratio of ratios)
        host.send({
          kind: 'event',
          jobId: job.id,
          event: { type: 'progress', stage: 'downloading', ratio, counters },
        });
      for (let i = 0; i < 5; i++)
        host.send({
          kind: 'event',
          jobId: job.id,
          event: { type: 'log', level: i === 0 ? 'debug' : 'info', message: `log ${i}` },
        });
      host.send({
        kind: 'assets',
        jobId: job.id,
        assets: [
          {
            url: 'https://example.com/a.png',
            type: 'image',
            status: 'downloaded',
            attempts: 1,
            referencedBy: [0],
          },
        ],
      });
      const progress = () =>
        h.events
          .filter((e) => e.event === 'job.progress')
          .map((e) => (e.payload as JobProgress).ratio);
      // The initial 0 went out at start; everything else in the same 100 ms window is coalesced.
      expect(progress()).toEqual([0]);
      expect(h.jobs.assets(job.id).items).toHaveLength(0);
      vi.advanceTimersByTime(100);
      h.clock.now += 100;
      expect(progress()).toEqual([0, 0.6]);
      vi.advanceTimersByTime(250);
      const logBatches = h.events
        .filter((e) => e.event === 'job.log')
        .map((e) => (e.payload as JobLog[]).map((l) => l.message));
      expect(logBatches).toEqual([
        ['No proxy: connecting directly', 'log 1', 'log 2', 'log 3', 'log 4'],
      ]); // debug not persisted by default
      expect(h.jobs.assets(job.id).items).toHaveLength(1);
      host.send({
        kind: 'event',
        jobId: job.id,
        event: { type: 'progress', stage: 'saving', ratio: 0.2, counters },
      });
      host.finish(job.id);
      const all = progress();
      for (let i = 1; i < all.length; i++) expect(all[i]).toBeGreaterThanOrEqual(all[i - 1]!);
      expect(all.at(-1)).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('writes the logs a running job still holds when it is disposed (quit)', async () => {
    const job = await h.jobs.createScrape({
      url: 'example.com',
      mode: 'static',
      outputDir: dir,
      options: SCRAPE_OPTIONS,
    });
    h.jobs.log(job.id, 'info', 'last words');
    expect(h.repo.logs(job.id).map((l) => l.message)).toEqual([]);
    h.jobs.dispose();
    expect(h.repo.logs(job.id).map((l) => l.message)).toEqual([
      'No proxy: connecting directly',
      'last words',
    ]);
  });

  it('cancels queued and running jobs; finished jobs are a CONFLICT', async () => {
    h.settings.update('general', { maxConcurrentJobs: 1 });
    const a = await h.jobs.createUniqueize(uniqueizeInput());
    const b = await h.jobs.createUniqueize(uniqueizeInput());
    expect(h.jobs.cancel(b.id).status).toBe('cancelled');
    expect(h.jobs.get(b.id).job.error).toEqual({
      code: 'CANCELLED',
      message: 'The job was cancelled.',
      key: 'errors.cancelled',
    });
    expect(h.jobs.cancel(a.id).status).toBe('running');
    expect(host.cancels).toEqual([a.id]);
    host.finish(a.id, 'cancelled', {
      error: { code: 'CANCELLED', message: 'The job was cancelled.' },
    });
    expect(h.jobs.get(a.id).job.status).toBe('cancelled');
    expect((await failure(() => h.jobs.cancel(a.id))).code).toBe('CONFLICT');
    expect((await failure(() => h.jobs.cancel('missing'))).code).toBe('NOT_FOUND');
    // The cancelled queued job never reached the host.
    expect(host.runs.map((r) => r.jobId)).toEqual([a.id]);
  });

  it('fails running jobs with ENGINE_CRASHED when the host crashes, then keeps going', async () => {
    h.settings.update('general', { maxConcurrentJobs: 1 });
    const a = await h.jobs.createUniqueize(uniqueizeInput());
    const b = await h.jobs.createUniqueize(uniqueizeInput());
    host.crashNow();
    expect(h.jobs.get(a.id).job).toMatchObject({
      status: 'failed',
      error: {
        code: 'ENGINE_CRASHED',
        message: 'The processing engine stopped unexpectedly. Try running the job again.',
        key: 'errors.engineCrashed',
      },
    });
    expect(h.jobs.get(b.id).job.status).toBe('running');
    // A late result for the crashed job is ignored.
    host.finish(a.id);
    expect(h.jobs.get(a.id).job.status).toBe('failed');
  });

  it('re-runs with the same input and parent lineage (HIS-3)', async () => {
    const a = await h.jobs.createUniqueize(uniqueizeInput());
    host.finish(a.id);
    const b = await h.jobs.rerun(a.id);
    expect(b).toMatchObject({ parentJobId: a.id, input: a.input });
    const sub = join(dir, 'gone');
    await mkdir(sub);
    const c = await h.jobs.createUniqueize({ ...uniqueizeInput(), outputDir: sub });
    host.finish(c.id);
    // A deleted folder is created again.
    await rm(sub, { recursive: true });
    const d = await h.jobs.rerun(c.id);
    expect(d.parentJobId).toBe(c.id);
    expect((await stat(sub)).isDirectory()).toBe(true);
    host.finish(d.id);
    // A folder that can't be created (a file took its place) still asks for a new one.
    await rm(sub, { recursive: true });
    await writeFile(sub, '');
    const e = await failure(() => h.jobs.rerun(c.id));
    expect(e.code).toBe('VALIDATION_ERROR');
    expect(e.message).toBe('The original output folder no longer exists — choose a new one');
  });

  it('retries failed assets of a partial capture and recomputes the status (HIS-4)', async () => {
    const job = await h.jobs.createScrape({
      url: 'example.com',
      mode: 'static',
      outputDir: dir,
      options: SCRAPE_OPTIONS,
    });
    const asset = (url: string, status: 'downloaded' | 'failed') => ({
      url,
      type: 'image' as const,
      status,
      attempts: 1,
      referencedBy: [0],
      ...(status === 'downloaded' ? { localPath: 'assets/a.png' } : {}),
    });
    host.send({
      kind: 'assets',
      jobId: job.id,
      assets: [asset('https://x/a.png', 'downloaded'), asset('https://x/b.png', 'failed')],
    });
    host.send({
      kind: 'event',
      jobId: job.id,
      event: {
        type: 'output',
        output: {
          kind: 'page',
          ordinal: 0,
          path: join(dir, 'index.html'),
          source: 'https://x/',
          status: 'ok',
        },
      },
    });
    host.finish(job.id, 'partial', {
      outputDir: dir,
      summary: {
        durationMs: 10,
        bytes: 100,
        assetsTotal: 2,
        assetsDownloaded: 1,
        assetsFailed: 1,
        warnings: ["1 asset couldn't be downloaded and still point to the web", 'Other'],
      },
    });
    expect(h.jobs.get(job.id).job.status).toBe('partial');

    const running = await h.jobs.retryFailedAssets(job.id);
    expect(running.status).toBe('running');
    const run = host.runs.at(-1)!;
    expect(run.job).toMatchObject({
      type: 'scrape-retry',
      outputDir: dir,
      pages: [{ ordinal: 0, path: join(dir, 'index.html'), url: 'https://x/' }],
    });
    expect((run.job as { assets: unknown[] }).assets).toHaveLength(2);
    expect((await failure(() => h.jobs.retryFailedAssets(job.id))).code).toBe('CONFLICT');

    host.send({
      kind: 'assets',
      jobId: job.id,
      assets: [{ ...asset('https://x/b.png', 'downloaded'), localPath: 'assets/b.png' }],
    });
    host.finish(job.id, 'succeeded', {
      summary: { durationMs: 7, bytes: 50, warnings: [] },
    });
    const done = h.jobs.get(job.id).job;
    expect(done.status).toBe('succeeded');
    expect(done.summary).toMatchObject({
      assetsTotal: 2,
      assetsDownloaded: 2,
      assetsFailed: 0,
      bytes: 150,
      durationMs: 17,
      warnings: ['Other'],
    });
    expect((await failure(() => h.jobs.retryFailedAssets(job.id))).code).toBe('CONFLICT');
  });

  it('keeps a retried capture partial when the engine fails or crashes', async () => {
    const job = await h.jobs.createScrape({
      url: 'example.com',
      mode: 'static',
      outputDir: dir,
      options: SCRAPE_OPTIONS,
    });
    host.send({
      kind: 'assets',
      jobId: job.id,
      assets: [
        { url: 'https://x/b.png', type: 'image', status: 'failed', attempts: 1, referencedBy: [0] },
      ],
    });
    host.finish(job.id, 'partial', { outputDir: dir });
    await h.jobs.retryFailedAssets(job.id);
    host.finish(job.id, 'failed', { error: { code: 'FS_ERROR', message: 'disk full' } });
    expect(h.jobs.get(job.id).job).toMatchObject({
      status: 'partial',
      summary: { assetsFailed: 1 },
    });
    expect(h.jobs.logs(job.id).items.map((l) => l.message)).toContain('Retry failed: disk full');
    await h.jobs.retryFailedAssets(job.id);
    host.crashNow();
    expect(h.jobs.get(job.id).job.status).toBe('partial');
  });

  it('refuses to retry when the proxy was deleted and leaves the capture as it was', async () => {
    const p = h.settings.createProxy({ protocol: 'http', host: 'p.local', port: 1 });
    const job = await h.jobs.createScrape({
      url: 'example.com',
      mode: 'static',
      outputDir: dir,
      options: SCRAPE_OPTIONS,
      proxyId: p.id,
    });
    host.send({
      kind: 'assets',
      jobId: job.id,
      assets: [
        { url: 'https://x/b.png', type: 'image', status: 'failed', attempts: 1, referencedBy: [0] },
      ],
    });
    host.finish(job.id, 'partial', { outputDir: dir });
    h.settings.deleteProxy(p.id);
    expect((await failure(() => h.jobs.retryFailedAssets(job.id))).message).toBe(
      'This proxy no longer exists. Choose another one.',
    );
    expect(h.jobs.get(job.id).job.status).toBe('partial');
    // No slot is held and nothing was sent to the engine.
    expect(h.jobs.activeJobIds).toEqual([]);
    expect(host.runs).toHaveLength(1);
  });

  it('refuses to retry jobs that are not partial captures or whose folder is gone', async () => {
    const u = await h.jobs.createUniqueize(uniqueizeInput());
    host.finish(u.id);
    expect((await failure(() => h.jobs.retryFailedAssets(u.id))).code).toBe('CONFLICT');
    const s = await h.jobs.createScrape({
      url: 'example.com',
      mode: 'static',
      outputDir: dir,
      options: SCRAPE_OPTIONS,
    });
    host.send({
      kind: 'assets',
      jobId: s.id,
      assets: [
        { url: 'https://x/b.png', type: 'image', status: 'failed', attempts: 1, referencedBy: [0] },
      ],
    });
    host.finish(s.id, 'partial', { outputDir: join(dir, 'gone-folder') });
    expect((await failure(() => h.jobs.retryFailedAssets(s.id))).message).toBe(
      'The capture folder no longer exists.',
    );
  });

  it('prefills "Uniqueize output" from a finished capture (HIS-5)', async () => {
    const job = await h.jobs.createScrape({
      url: 'example.com',
      mode: 'static',
      outputDir: dir,
      options: SCRAPE_OPTIONS,
    });
    expect((await failure(() => h.jobs.uniqueizeOutput(job.id))).code).toBe('CONFLICT');
    for (const [ordinal, status] of [
      [0, 'ok'],
      [1, 'failed'],
      [2, 'ok'],
    ] as const) {
      host.send({
        kind: 'event',
        jobId: job.id,
        event: {
          type: 'output',
          output: { kind: 'page', ordinal, path: `/out/p${ordinal}.html`, source: 'u', status },
        },
      });
    }
    host.finish(job.id, 'succeeded', { outputDir: '/out' });
    expect(h.jobs.uniqueizeOutput(job.id)).toEqual({
      sources: ['/out'],
      outputDir: dirname('/out'),
      title: 'example.com',
    });
  });

  it('deletes finished jobs, skips active ones, and trashes files on request (HIS-6)', async () => {
    const trashed: string[] = [];
    const t = createHarness({
      host: new FakeHost(),
      deps: { trash: async (p) => void trashed.push(p), pathExists: async () => true },
    });
    const th = t.host as FakeHost;
    const s = await t.jobs.createScrape({
      url: 'example.com',
      mode: 'static',
      outputDir: dir,
      options: SCRAPE_OPTIONS,
    });
    th.finish(s.id, 'succeeded', { outputDir: '/out/example.com_1' });
    const u = await t.jobs.createUniqueize(uniqueizeInput());
    th.send({
      kind: 'event',
      jobId: u.id,
      event: {
        type: 'output',
        output: {
          kind: 'uniqueized',
          ordinal: 0,
          path: '/u/site-unique',
          source: '/site',
          status: 'ok',
        },
      },
    });
    th.finish(u.id);
    const running = await t.jobs.createUniqueize(uniqueizeInput());
    const r = await t.jobs.delete([s.id, u.id, running.id, 'missing'], true);
    expect(r).toEqual({ deleted: 2, skipped: [running.id] });
    expect(trashed).toEqual(['/out/example.com_1', '/u/site-unique']);
    expect(t.jobs.list().items.map((j) => j.id)).toEqual([running.id]);
    t.close();
  });

  it('records lineage only to existing jobs and presets', async () => {
    const p = h.presets.create({ type: 'uniqueize', name: 'P', options: UNIQUEIZE_OPTIONS });
    const a = await h.jobs.createUniqueize({
      ...uniqueizeInput(),
      presetId: p.id,
      parentJobId: 'ghost',
    });
    expect(h.repo.getRow(a.id)).toMatchObject({ presetId: p.id, parentJobId: null });
  });

  it('logs main-side lines with redaction and returns NOT_FOUND for unknown jobs', async () => {
    const t = createHarness({
      host: new FakeHost(),
      deps: { redact: (s) => s.replace('secret', '***') },
    });
    const job = await t.jobs.createUniqueize(uniqueizeInput());
    (t.host as FakeHost).finish(job.id);
    t.jobs.log(job.id, 'warn', 'proxy secret failed');
    expect(t.jobs.logs(job.id).items.map((l) => l.message)).toEqual(['proxy *** failed']);
    expect((await failure(() => t.jobs.logs('missing'))).code).toBe('NOT_FOUND');
    expect((await failure(() => t.jobs.assets('missing'))).code).toBe('NOT_FOUND');
    expect((await failure(() => t.jobs.get('missing'))).code).toBe('NOT_FOUND');
    t.close();
  });
});

describe('interactive capture (CAP-1, CAP-8)', () => {
  function interactiveHarness() {
    const opened: JobDTO[] = [];
    const closed: string[] = [];
    const removed: string[] = [];
    const host = new FakeHost();
    const h = createHarness({
      host,
      deps: {
        capture: { open: (j) => void opened.push(j), close: (id) => void closed.push(id) },
        removeTempDir: async (id) => void removed.push(id),
      },
    });
    return { h, host, opened, closed, removed };
  }
  const input = () => ({
    url: 'example.com/#/start',
    mode: 'interactive' as const,
    outputDir: dir,
    options: { ...SCRAPE_OPTIONS, computedStyles: true },
  });
  const docs = [
    {
      ordinal: 0,
      html: '<p>1</p>',
      url: 'https://example.com/#/start',
      styles: '',
      unreadableStylesheets: [],
    },
    { ordinal: 1, html: '<p>2</p>', url: 'https://example.com/two' },
  ];

  it('awaits capture without taking a slot, then runs the snapshots as documents', async () => {
    const { h, host, opened, removed } = interactiveHarness();
    h.settings.update('general', { maxConcurrentJobs: 1 });
    const job = await h.jobs.createScrape(input());
    expect(job).toMatchObject({ status: 'awaiting_capture', mode: 'interactive' });
    expect(opened.map((j) => j.id)).toEqual([job.id]);
    // The fragment is kept (CAP-2).
    expect((opened[0]!.input as { url: string }).url).toBe('https://example.com/#/start');

    // A capture window does not take a slot: a static job still starts.
    const other = await h.jobs.createScrape({
      ...input(),
      mode: 'static',
      options: SCRAPE_OPTIONS,
    });
    expect(h.jobs.get(other.id).job.status).toBe('running');
    host.finish(other.id);

    expect(h.jobs.submitCapture(job.id, docs).status).toBe('running');
    const run = host.runs.find((r) => r.jobId === job.id)!;
    expect(run.job).toMatchObject({ type: 'scrape', documents: docs });
    host.finish(job.id, 'succeeded', { outputDir: join(dir, 'x') });
    expect(h.jobs.get(job.id).job.status).toBe('succeeded');
    // The temp snapshot folder goes when the job finishes (static jobs have none).
    await vi.waitFor(() => expect(removed).toEqual([job.id]));
    expect((await failure(() => h.jobs.submitCapture(job.id, docs))).code).toBe('CONFLICT');
    h.close();
  });

  it('cancelling an awaiting job closes its window and removes the temp folder', async () => {
    const { h, closed, removed } = interactiveHarness();
    const job = await h.jobs.createScrape(input());
    expect(h.jobs.cancel(job.id).status).toBe('cancelled');
    expect(closed).toEqual([job.id]);
    await vi.waitFor(() => expect(removed).toEqual([job.id]));
    h.close();
  });
});

describe('crash recovery (JOB-5, JOB AC 3)', () => {
  it('marks unfinished jobs interrupted after a restart and removes their temp folders', async () => {
    const work = await tempDir();
    const file = join(work, 'scrapper.db');
    const first = createHarness({ file, host: new FakeHost() });
    first.settings.update('general', { maxConcurrentJobs: 1 });
    const running = await first.jobs.createUniqueize(uniqueizeInput());
    const queued = await first.jobs.createUniqueize(uniqueizeInput());
    const done = await first.jobs.createUniqueize(uniqueizeInput());
    first.jobs.cancel(done.id);
    // Simulate the app being killed: no clean shutdown, the DB is just closed.
    first.close();

    const removed: string[] = [];
    const second = createHarness({
      file,
      host: new FakeHost(),
      deps: { removeTempDir: async (id) => void removed.push(id) },
    });
    expect(await second.jobs.recover()).toBe(2);
    for (const id of [running.id, queued.id]) {
      expect(second.jobs.get(id).job).toMatchObject({
        status: 'failed',
        error: {
          code: 'INTERRUPTED',
          message: 'The app was closed before this job finished',
          key: 'errors.interrupted',
        },
      });
    }
    expect(second.jobs.get(done.id).job.status).toBe('cancelled');
    expect(removed.sort()).toEqual([running.id, queued.id].sort());
    expect(await second.jobs.recover()).toBe(0);
    second.close();
    await rm(work, { recursive: true, force: true });
  });
});

describe('end to end through the host runner and the real engine', () => {
  let server: FixtureServer;
  beforeAll(async () => {
    server = await startFixtureServer({
      '/': send(
        '<!DOCTYPE html><html><head><link rel="stylesheet" href="/s.css"></head><body><img src="/a.png"><img src="/missing.png"></body></html>',
      ),
      '/s.css': send('body{background:url(/bg.png)}', 'text/css'),
      '/a.png': send(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]),
        'image/png',
      ),
      '/bg.png': send(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 4, 5, 6]),
        'image/png',
      ),
      '/missing.png': send('nope', 'text/plain', 404),
      '/slow': (_req, res) => {
        res.writeHead(200, { 'content-type': 'text/html' });
        res.write('<html><body>');
        const t = setTimeout(() => res.end('</body></html>'), 10_000);
        res.on('close', () => clearTimeout(t));
      },
    });
  });
  afterAll(async () => {
    await server.close();
  });

  const settle = (h: Harness, id: string) =>
    until(() => !['queued', 'running'].includes(h.jobs.get(id).job.status as JobStatus));

  it('captures a page: partial status, persisted outputs and assets', async () => {
    const out = await tempDir();
    const h = createHarness({ host: new InProcessHost() });
    h.settings.update('network', { retries: 0 });
    const job = await h.jobs.createScrape({
      url: server.url('/'),
      mode: 'static',
      outputDir: out,
      options: SCRAPE_OPTIONS,
    });
    await settle(h, job.id);
    const got = h.jobs.get(job.id);
    expect(got.job.status).toBe('partial');
    expect(got.job.outputDir).toMatch(/127\.0\.0\.1/);
    expect(got.outputs).toEqual([
      expect.objectContaining({ kind: 'page', ordinal: 0, status: 'ok', httpStatus: 200 }),
    ]);
    const assets = h.jobs.assets(job.id);
    expect(assets.counts).toMatchObject({ total: 4, downloaded: 3, failed: 1 });
    expect(h.jobs.logs(job.id).items.length).toBeGreaterThan(0);
    h.close();
    await rm(out, { recursive: true, force: true });
  });

  it('retries a recovered asset through the real engine (I-18)', async () => {
    const out = await tempDir();
    const h = createHarness({ host: new InProcessHost() });
    h.settings.update('network', { retries: 0 });
    let up = false;
    server.route(
      '/flaky-page',
      send('<!DOCTYPE html><html><body><img src="/flaky.png"></body></html>'),
    );
    server.route('/flaky.png', (_req, res) => {
      res.writeHead(up ? 200 : 503, { 'content-type': 'image/png' });
      res.end(up ? Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9]) : 'down');
    });
    const job = await h.jobs.createScrape({
      url: server.url('/flaky-page'),
      mode: 'static',
      outputDir: out,
      options: SCRAPE_OPTIONS,
    });
    await settle(h, job.id);
    expect(h.jobs.get(job.id).job.status).toBe('partial');
    up = true;
    await h.jobs.retryFailedAssets(job.id);
    await settle(h, job.id);
    const got = h.jobs.get(job.id).job;
    expect(got).toMatchObject({
      status: 'succeeded',
      summary: { assetsFailed: 0, assetsDownloaded: 1 },
    });
    const html = await readFile(join(got.outputDir!, 'index.html'), 'utf8');
    expect(html).toContain('src="./assets/flaky.png"');
    h.close();
    await rm(out, { recursive: true, force: true });
  });

  it('uniqueizes a site end to end', async () => {
    const out = await tempDir();
    const h = createHarness({ host: new InProcessHost() });
    const job = await h.jobs.createUniqueize({ ...uniqueizeInput(), outputDir: out });
    await settle(h, job.id);
    expect(h.jobs.get(job.id)).toMatchObject({
      job: { status: 'succeeded', summary: { files: 1 } },
      outputs: [{ kind: 'uniqueized', status: 'ok' }],
    });
    expect(await readdir(out)).toEqual(['site-unique']);
    const made = await readdir(join(out, 'site-unique'));
    expect(made).toEqual(expect.arrayContaining(['index.html', 'index-original.html']));
    expect(made.find((n) => n.startsWith('img'))).toMatch(/^img-[a-z]{3}-\d{3}$/);
    h.close();
    await rm(out, { recursive: true, force: true });
  });

  it('cancels a running capture within 1 s and leaves no folder (JOB AC 2)', async () => {
    const out = await tempDir();
    const h = createHarness({ host: new InProcessHost() });
    const job = await h.jobs.createScrape({
      url: server.url('/slow'),
      mode: 'static',
      outputDir: out,
      options: SCRAPE_OPTIONS,
    });
    await new Promise((r) => setTimeout(r, 200));
    const started = Date.now();
    h.jobs.cancel(job.id);
    await settle(h, job.id);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(h.jobs.get(job.id).job.status).toBe('cancelled');
    expect(await readdir(out)).toEqual([]);
    h.close();
    await rm(out, { recursive: true, force: true });
  });
});

describe('retriedSummary (HIS-4)', () => {
  it('takes the counts from the asset table and adds bytes and time', () => {
    expect(
      retriedSummary(
        {
          durationMs: 10,
          bytes: 5,
          pages: 2,
          warnings: ["3 assets couldn't be downloaded and still point to the web"],
        },
        { total: 4, downloaded: 3, failed: 1, skipped: 0 },
        { durationMs: 2, bytes: 1, warnings: ['New'] },
      ),
    ).toEqual({
      durationMs: 12,
      bytes: 6,
      pages: 2,
      assetsTotal: 4,
      assetsDownloaded: 3,
      assetsFailed: 1,
      assetsSkipped: 0,
      warnings: ["1 asset couldn't be downloaded and still point to the web", 'New'],
    });
  });
});
