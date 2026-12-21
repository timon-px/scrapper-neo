import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { JobAssetUpsert } from '@scrapper/contracts';
import { EngineError } from '@scrapper/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEngineRunner } from '../../src/engine-host/runner';
import { rotateLogFile } from '../../src/main/log-rotation';
import { Redactor } from '../../src/main/redaction';
import type { HostToMain } from '../../src/engine-host/protocol';
import { tempDir } from './helpers';

describe('redaction (OBS-1)', () => {
  it('replaces every known secret, also URL-encoded, with ***', () => {
    const r = new Redactor();
    r.setSecrets(['p@ss w0rd', 'tok-123', '', undefined, 'ab']);
    const line =
      'proxy http://user:p@ss w0rd@h failed; token tok-123 in https://x/?t=p%40ss%20w0rd ab';
    const out = r.redact(line);
    expect(out).not.toContain('p@ss w0rd');
    expect(out).not.toContain('p%40ss%20w0rd');
    expect(out).not.toContain('tok-123');
    expect(out).toContain('ab'); // short values are not treated as secrets
    expect(out.match(/\*\*\*/g)?.length).toBeGreaterThanOrEqual(3);
  });

  it('always hides credentials embedded in URLs', () => {
    expect(new Redactor().redact('via socks5://alice:s3cret@10.0.0.1:1080 ok')).toBe(
      'via socks5://alice:***@10.0.0.1:1080 ok',
    );
  });

  it('redacts errors and objects in log arguments', () => {
    const r = new Redactor();
    r.add('hunter22');
    const e = r.redactValue(new Error('auth hunter22 rejected')) as Error;
    expect(e.message).toBe('auth *** rejected');
    expect(e.stack).not.toContain('hunter22');
    expect(r.redactValue({ proxy: { password: 'hunter22' } })).toEqual({
      proxy: { password: '***' },
    });
    expect(r.redactValue(42)).toBe(42);
  });
});

describe('log rotation', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await tempDir();
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('keeps 5 rotated files and drops the oldest', async () => {
    const file = join(dir, 'main.log');
    for (let i = 1; i <= 7; i++) {
      await writeFile(file, `gen ${i}`);
      rotateLogFile(file, 5);
    }
    expect((await readdir(dir)).sort()).toEqual([
      'main.1.log',
      'main.2.log',
      'main.3.log',
      'main.4.log',
      'main.5.log',
    ]);
    expect(await readFile(join(dir, 'main.1.log'), 'utf8')).toBe('gen 7');
    expect(await readFile(join(dir, 'main.5.log'), 'utf8')).toBe('gen 3');
  });
});

describe('engine host runner', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('batches asset events (≤ 200 per message) and flushes before the result', async () => {
    vi.useRealTimers();
    const out = await tempDir();
    await writeFile(join(out, 'a.html'), '<p>x</p>');
    const posted: HostToMain[] = [];
    const runner = createEngineRunner({ post: (m) => posted.push(m) });
    runner.handle({
      kind: 'run',
      jobId: 'j1',
      job: {
        type: 'uniqueize',
        input: {
          files: [join(out, 'a.html')],
          outputDir: out,
          options: {
            transforms: {
              ogMeta: false,
              dataAttr: false,
              imgAlt: false,
              cacheBust: false,
              colorJitter: false,
              classSalt: false,
              hiddenDivs: false,
              consoleMarker: false,
              replaceLinks: false,
              homoglyphs: false,
              textRewrite: false,
            },
            linkPlaceholder: '{offer}',
            onCollision: 'overwrite',
          },
        },
        settings: {
          userAgent: 'UA',
          timeoutMs: 5000,
          connectTimeoutMs: 1000,
          retries: 0,
          maxConcurrentDownloads: 2,
          maxPerHost: 2,
          maxDocumentBytes: 1e6,
          maxAssetBytes: 1e6,
          sendReferer: true,
          proxy: { enabled: false, protocol: 'http', host: '', port: 8080 },
        },
      },
    });
    expect(runner.activeJobs).toEqual(['j1']);
    for (let i = 0; i < 50 && !posted.some((m) => m.kind === 'result'); i++)
      await new Promise((r) => setTimeout(r, 20));
    expect(posted.at(-1)).toMatchObject({
      kind: 'result',
      jobId: 'j1',
      status: 'succeeded',
      outputDir: out,
    });
    expect(posted.filter((m) => m.kind === 'event' && m.event.type === 'output')).toHaveLength(1);
    expect(runner.activeJobs).toEqual([]);
    runner.handle({ kind: 'cancel', jobId: 'unknown' });
    await rm(out, { recursive: true, force: true });
  });

  const fakeJob = { type: 'uniqueize', input: {}, settings: {} } as never;

  it('splits asset bursts into batches of ≤ 200, flushes on a timer and before the result', async () => {
    const posted: HostToMain[] = [];
    let release!: () => void;
    const runner = createEngineRunner({
      post: (m) => posted.push(m),
      engine: {
        runScrape: vi.fn(),
        runUniqueize: async (_job, ctx) => {
          const asset = (i: number): JobAssetUpsert => ({
            url: `https://a/${i}`,
            type: 'image',
            status: 'downloaded',
            attempts: 1,
            referencedBy: [0],
          });
          for (let i = 0; i < 450; i++) ctx!.emit!({ type: 'asset', asset: asset(i) });
          await new Promise<void>((r) => (release = r));
          ctx!.emit!({ type: 'asset', asset: asset(999) });
          return { status: 'succeeded', summary: { durationMs: 1, warnings: [] } };
        },
      },
    });
    runner.handle({ kind: 'run', jobId: 'j', job: fakeJob });
    await vi.advanceTimersByTimeAsync(0);
    const sizes = () => posted.flatMap((m) => (m.kind === 'assets' ? [m.assets.length] : []));
    expect(sizes()).toEqual([200, 200]);
    await vi.advanceTimersByTimeAsync(250);
    expect(sizes()).toEqual([200, 200, 50]);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(sizes()).toEqual([200, 200, 50, 1]);
    expect(posted.at(-1)).toMatchObject({ kind: 'result', status: 'succeeded' });
  });

  it('maps thrown errors to failed and aborts on cancel', async () => {
    const posted: HostToMain[] = [];
    let signal: AbortSignal | undefined;
    const runner = createEngineRunner({
      post: (m) => posted.push(m),
      engine: {
        runScrape: async () => {
          throw new Error('boom');
        },
        runUniqueize: async (_job, ctx) => {
          signal = ctx!.signal;
          await new Promise((_r, reject) =>
            signal!.addEventListener('abort', () =>
              reject(new EngineError('CANCELLED', 'The job was cancelled.')),
            ),
          );
          return { status: 'succeeded', summary: { durationMs: 0, warnings: [] } };
        },
      },
    });
    runner.handle({
      kind: 'run',
      jobId: 's',
      job: { ...(fakeJob as object), type: 'scrape' } as never,
    });
    runner.handle({ kind: 'run', jobId: 'u', job: fakeJob });
    await vi.advanceTimersByTimeAsync(0);
    runner.handle({ kind: 'cancel', jobId: 'u' });
    await vi.advanceTimersByTimeAsync(0);
    const results = posted.filter((m) => m.kind === 'result');
    expect(results).toEqual([
      expect.objectContaining({
        jobId: 's',
        status: 'failed',
        error: expect.objectContaining({ code: 'INTERNAL' }),
      }),
      expect.objectContaining({
        jobId: 'u',
        status: 'cancelled',
        error: { code: 'CANCELLED', message: 'The job was cancelled.' },
      }),
    ]);
    expect(signal?.aborted).toBe(true);
  });
});
