import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { EngineEvent, JobAsset, JobAssetUpsert } from '@scrapper/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_NET_SETTINGS, retryFailedAssets } from '../../src';
import { capture, localReferences } from '../helpers/capture';
import type { Handler } from '../helpers/server';
import { SITES_DIR, startSites, type SiteServers } from '../helpers/sites';

const state = { down: true };
const flaky: Handler = (req, res) => {
  const path = new URL(req.url ?? '/', 'http://x').pathname;
  if (state.down) {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('not yet');
    return;
  }
  if (path.endsWith('.css')) {
    res.writeHead(200, { 'content-type': 'text/css' });
    res.end(readFileSync(join(SITES_DIR, path), 'utf8'));
    return;
  }
  res.writeHead(200, { 'content-type': 'image/png' });
  res.end(`FAKE:${path}`);
};

let sites: SiteServers;
beforeAll(async () => {
  sites = await startSites({
    '/recover/img/flaky.png': flaky,
    '/recover/img/flaky-bg.png': flaky,
    '/recover/img/flaky-sheet.png': flaky,
    '/recover/flaky.css': flaky,
  });
});
afterAll(() => sites.close());

/** The job's asset table as main would hold it after the capture. */
function assetTable(events: EngineEvent[]): JobAssetUpsert[] {
  const map = new Map<string, JobAssetUpsert>();
  for (const e of events) if (e.type === 'asset') map.set(e.asset.url, e.asset);
  return [...map.values()];
}

describe('I-18 retry failed assets', () => {
  it('re-downloads recovered assets and points the saved files at them', async () => {
    state.down = true;
    const run = await capture(sites.main.url('/recover/index.html'));
    expect(run.result.status).toBe('partial');
    const before = assetTable(run.events);
    const failedUrls = before.filter((a) => a.status === 'failed').map((a) => a.url);
    expect(
      failedUrls
        .map((u) => u.replace(sites.main.origin, '').replace(sites.cross.origin, 'X'))
        .sort(),
    ).toEqual([
      '/recover/flaky.css',
      '/recover/img/flaky-bg.png',
      '/recover/img/flaky-sheet.png',
      '/recover/img/flaky.png',
      'X/img/missing-forever.png',
    ]);
    const page = run.read('index.html');
    expect(page).toContain(`src="${sites.main.origin}/recover/img/flaky.png"`);

    state.down = false;
    const events: EngineEvent[] = [];
    const result = await retryFailedAssets(
      {
        jobDir: run.dir,
        pages: [
          {
            ordinal: 0,
            path: join(run.dir, 'index.html'),
            url: sites.main.url('/recover/index.html'),
          },
        ],
        assets: before as unknown as JobAsset[],
        net: { ...DEFAULT_NET_SETTINGS, timeoutMs: 5000 },
      },
      { emit: (e) => events.push(e), netDeps: { sleep: async () => undefined } },
    );
    // The cross-origin asset is still missing.
    expect(result.status).toBe('partial');
    expect(result.summary).toMatchObject({ assetsDownloaded: 5, assetsFailed: 1 });
    const after = new Map(assetTable(events).map((a) => [a.url, a]));
    expect(after.get(sites.main.url('/recover/img/flaky.png'))).toMatchObject({
      status: 'downloaded',
      localPath: 'assets/flaky.png',
    });
    expect(after.get(sites.main.url('/recover/img/inner.png'))?.status).toBe('downloaded');

    const html = run.read('index.html');
    expect(html).toContain('id="flaky" src="./assets/flaky.png"');
    expect(html).toContain('srcset="./assets/flaky.png 1x, ./assets/ok.png 2x"');
    expect(html).toContain("url('./assets/flaky-bg.png')");
    expect(html).toMatch(/<link rel="stylesheet" href="\.\/css\/flaky\.css">/);
    expect(html).toContain(`${sites.cross.origin}/img/missing-forever.png`);
    expect(run.read('css/style.css')).toContain("url('../assets/flaky-sheet.png')");
    expect(run.read('css/flaky.css')).toContain("url('../assets/inner.png')");
    for (const ref of [
      ...localReferences(html),
      ...localReferences(run.read('css/style.css')).map((r) => `./css/${r}`),
    ]) {
      expect(run.exists(ref.replace(/^\.\/css\/\.\.\//, './'))).toBe(true);
    }
    expect(run.exists('.scrapper-tmp')).toBe(false);
  });

  it('keeps everything as it was when nothing recovers', async () => {
    state.down = true;
    const run = await capture(sites.main.url('/recover/index.html'));
    const before = run.read('index.html');
    const result = await retryFailedAssets(
      {
        jobDir: run.dir,
        pages: [
          {
            ordinal: 0,
            path: join(run.dir, 'index.html'),
            url: sites.main.url('/recover/index.html'),
          },
        ],
        assets: assetTable(run.events) as unknown as JobAsset[],
        net: { ...DEFAULT_NET_SETTINGS, timeoutMs: 5000 },
      },
      { netDeps: { sleep: async () => undefined } },
    );
    expect(result.status).toBe('partial');
    expect(result.summary).toMatchObject({ assetsDownloaded: 0, assetsFailed: 5 });
    expect(run.read('index.html')).toBe(before);
  });
});
