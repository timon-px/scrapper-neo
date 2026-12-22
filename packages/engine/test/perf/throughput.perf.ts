// PART 10 §6 non-functional targets for the engine. Run with `pnpm perf` (not part of `pnpm test`:
// timings depend on the machine). Each test prints its measurement for docs/VERIFICATION.md.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TransformFlags } from '@scrapper/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_NET_SETTINGS, runUniqueize, seededRng } from '../../src';
import { capture } from '../helpers/capture';
import { PERF_ASSET_COUNT, startPerfSite, type PerfSite } from '../helpers/perf-site';

const report = (name: string, value: string) => console.log(`[perf] ${name}: ${value}`);
const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`;

describe('scrape throughput (kitchen-sink-200 at 50 Mbit/s)', () => {
  let site: PerfSite;
  beforeAll(async () => {
    site = await startPerfSite(50);
  });
  afterAll(() => site.close());

  it('captures 200 assets / ~25 MB in ≤ 20 s', async () => {
    let peakRss = process.memoryUsage().rss;
    const sampler = setInterval(() => {
      peakRss = Math.max(peakRss, process.memoryUsage().rss);
    }, 100);
    const started = performance.now();
    const run = await capture(site.url('/kitchen-sink-200'), {}, {});
    const seconds = (performance.now() - started) / 1000;
    clearInterval(sampler);
    try {
      expect(run.result.status).toBe('succeeded');
      expect(run.result.summary.assetsDownloaded).toBe(PERF_ASSET_COUNT);
      report(
        'scrape kitchen-sink-200',
        `${seconds.toFixed(2)} s for ${PERF_ASSET_COUNT} assets, ${mb(site.totalBytes)} (target ≤ 20 s; line-rate floor ${((site.totalBytes * 8) / 50_000_000).toFixed(1)} s)`,
      );
      report('engine peak RSS during kitchen-sink-200', mb(peakRss));
      expect(seconds).toBeLessThanOrEqual(20);
    } finally {
      await rm(run.dir, { recursive: true, force: true });
    }
  }, 60_000);
});

describe('uniqueize throughput', () => {
  const FLAGS: TransformFlags = {
    ogMeta: true,
    dataAttr: true,
    imgAlt: true,
    cacheBust: true,
    colorJitter: true,
    classSalt: true,
    hiddenDivs: true,
    consoleMarker: true,
    replaceLinks: true,
    homoglyphs: true,
    textRewrite: false,
  };
  let dir: string;
  let landing: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'scrapper-perf-unq-'));
    landing = await readFile(
      join(import.meta.dirname, '../fixtures/uniqueizer/landing.html'),
      'utf8',
    );
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  /** A document of about `bytes` built by repeating the landing page body. */
  function document(bytes: number): string {
    const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(landing)![1]!;
    const head = landing.slice(0, landing.search(/<body/i));
    let html = `${head}<body>`;
    for (let i = 0; html.length < bytes; i++) html += `<section id="s${i}">${body}</section>`;
    return `${html}</body></html>`;
  }

  async function time(files: string[], out: string): Promise<number> {
    const started = performance.now();
    const r = await runUniqueize(
      {
        input: {
          files,
          outputDir: out,
          options: { transforms: FLAGS, linkPlaceholder: '{offer}', onCollision: 'overwrite' },
        },
        net: DEFAULT_NET_SETTINGS,
      },
      { rng: seededRng(1) },
    );
    expect(r.status).toBe('succeeded');
    expect(r.summary.files).toBe(files.length);
    return (performance.now() - started) / 1000;
  }

  it('a 1 MB file in ≤ 1 s', async () => {
    const file = join(dir, 'one-mb.html');
    await writeFile(file, document(1024 * 1024));
    const seconds = await time([file], join(dir, 'out-1'));
    report('uniqueize 1 MB file (all transforms)', `${seconds.toFixed(2)} s (target ≤ 1 s)`);
    expect(seconds).toBeLessThanOrEqual(1);
  });

  it('100 × 200 KB files in ≤ 15 s', async () => {
    const html = document(200 * 1024);
    const files: string[] = [];
    for (let i = 0; i < 100; i++) {
      const f = join(dir, `batch-${i}.html`);
      await writeFile(f, html);
      files.push(f);
    }
    const seconds = await time(files, join(dir, 'out-100'));
    report('uniqueize 100 × 200 KB (all transforms)', `${seconds.toFixed(2)} s (target ≤ 15 s)`);
    expect(seconds).toBeLessThanOrEqual(15);
  }, 60_000);
});
