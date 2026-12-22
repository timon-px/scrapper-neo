import { existsSync } from 'node:fs';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_NET_SETTINGS,
  EngineError,
  NetClient,
  backoffDelay,
  dispatcherKind,
  parseRetryAfter,
  type EngineNetSettings,
} from '../../src';
import { send, startFixtureServer, type FixtureServer } from '../helpers/server';
import { startHttpProxy, startSocks5Proxy } from '../helpers/proxy';

const UA = 'ScrapperTest/1.0';
const settings = (over: Partial<EngineNetSettings> = {}): EngineNetSettings => ({
  ...DEFAULT_NET_SETTINGS,
  userAgent: UA,
  timeoutMs: 5000,
  ...over,
});

const noSleep = { sleep: async () => undefined };

let server: FixtureServer;
let tmp: string;
const clients: NetClient[] = [];
function client(s = settings(), deps = {}) {
  const c = new NetClient(s, { ...noSleep, ...deps });
  clients.push(c);
  return c;
}

beforeAll(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'scrapper-net-'));
  server = await startFixtureServer({
    '/page': send('<html><body>hi</body></html>'),
    '/flaky': (_req, res, { hits }) => {
      res.writeHead(hits === 1 ? 503 : 200, { 'content-type': 'image/png' });
      res.end('PNGDATA');
    },
    '/always503': send('down', 'text/plain', 503),
    '/retry-after-long': send('later', 'text/plain', 503, { 'retry-after': '60' }),
    '/retry-after-short': (_req, res, { hits }) => {
      res.writeHead(hits === 1 ? 429 : 200, { 'retry-after': '2', 'content-type': 'text/plain' });
      res.end('ok');
    },
    '/r1': (_req, res) => {
      res.writeHead(301, { location: '/r2' });
      res.end();
    },
    '/r2': (_req, res) => {
      res.writeHead(302, { location: '/page' });
      res.end();
    },
    '/loop': (_req, res) => {
      res.writeHead(302, { location: '/loop' });
      res.end();
    },
    '/big': send('x'.repeat(3 * 1024 * 1024), 'text/html'),
    '/chunked-big': (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/octet-stream' });
      const chunk = Buffer.alloc(64 * 1024, 1);
      let sent = 0;
      const write = () => {
        while (sent < 40) {
          sent++;
          if (!res.write(chunk)) return void res.once('drain', write);
        }
        res.end();
      };
      write();
    },
    '/slow': (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.write('start');
      setTimeout(() => res.end('end'), 10_000).unref();
    },
    '/slow-asset': (_req, res) => {
      setTimeout(() => {
        res.writeHead(200, { 'content-type': 'image/png' });
        res.end('img');
      }, 150);
    },
    '/headers': send('ok', 'text/plain'),
  });
});

afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close()));
});

afterAll(async () => {
  await server.close();
  await rm(tmp, { recursive: true, force: true });
});

describe('retry helpers (NET-5)', () => {
  it('uses 500 ms × 2^attempt + random(0–250 ms)', () => {
    expect(backoffDelay(0, () => 0)).toBe(500);
    expect(backoffDelay(1, () => 0)).toBe(1000);
    expect(backoffDelay(2, () => 0.999)).toBe(2250);
  });

  it('parses Retry-After seconds and dates', () => {
    expect(parseRetryAfter('3')).toBe(3000);
    expect(parseRetryAfter(null)).toBeUndefined();
    expect(parseRetryAfter('nonsense')).toBeUndefined();
    const now = Date.parse('2026-01-01T00:00:00Z');
    expect(parseRetryAfter('Thu, 01 Jan 2026 00:00:05 GMT', now)).toBe(5000);
  });
});

describe('NetClient', () => {
  it('sends the configured headers (NET-1)', async () => {
    await client().fetchBuffer(server.url('/headers'), {
      kind: 'stylesheet',
      referer: 'https://p.test/',
    });
    const req = server.requests.find((r) => r.path === '/headers')!;
    expect(req.headers['user-agent']).toBe(UA);
    expect(req.headers.accept).toBe('text/css,*/*;q=0.1');
    expect(req.headers['accept-language']).toBe('en-US,en;q=0.9');
    expect(req.headers.referer).toBe('https://p.test/');
  });

  it('omits Referer when sendReferer is false', async () => {
    const before = server.requests.length;
    await client(settings({ sendReferer: false })).fetchBuffer(server.url('/headers'), {
      kind: 'asset',
      referer: 'https://p.test/',
    });
    const req = server.requests.slice(before).find((r) => r.path === '/headers')!;
    expect(req.headers.referer).toBeUndefined();
  });

  it('follows redirects and records the final URL (NET-2)', async () => {
    const r = await client().fetchBuffer(server.url('/r1'), { kind: 'document' });
    expect(r.status).toBe(200);
    expect(r.finalUrl).toBe(server.url('/page'));
    expect(r.body.toString()).toContain('hi');
  });

  it('stops after 10 redirects', async () => {
    await expect(
      client().fetchBuffer(server.url('/loop'), { kind: 'document' }),
    ).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
    });
  });

  it('retries a 503 then succeeds with attempts=2 (AC 2)', async () => {
    const delays: number[] = [];
    const c = client(settings(), {
      sleep: async (ms: number) => void delays.push(ms),
      random: () => 0,
    });
    const target = join(tmp, 'flaky.png');
    const r = await c.download(server.url('/flaky'), target, { kind: 'asset' });
    expect(r.status).toBe(200);
    expect(r.attempts).toBe(2);
    expect(r.saved).toBe(true);
    expect(delays).toEqual([500]);
    expect(await readFile(target, 'utf8')).toBe('PNGDATA');
  });

  it('gives up after the configured retries and returns the last status', async () => {
    const delays: number[] = [];
    const c = client(settings({ retries: 2 }), {
      sleep: async (ms: number) => void delays.push(ms),
      random: () => 0,
    });
    const r = await c.fetchBuffer(server.url('/always503'), { kind: 'asset' });
    expect(r.status).toBe(503);
    expect(r.attempts).toBe(3);
    expect(delays).toEqual([500, 1000]);
  });

  it('honours Retry-After up to 10 s and fails fast above it', async () => {
    const delays: number[] = [];
    const c = client(settings(), { sleep: async (ms: number) => void delays.push(ms) });
    const short = await c.fetchBuffer(server.url('/retry-after-short'), { kind: 'asset' });
    expect(short.status).toBe(200);
    expect(delays).toEqual([2000]);
    const long = await c.fetchBuffer(server.url('/retry-after-long'), { kind: 'asset' });
    expect(long.status).toBe(503);
    expect(long.attempts).toBe(1);
  });

  it('reads a 3 MB body completely (AC 3)', async () => {
    const r = await client().fetchBuffer(server.url('/big'), { kind: 'document' });
    expect(r.body.length).toBe(3 * 1024 * 1024);
  });

  it('fails with LIMIT_EXCEEDED from Content-Length before reading (NET-6)', async () => {
    await expect(
      client().fetchBuffer(server.url('/big'), { kind: 'document', maxBytes: 1024 * 1024 }),
    ).rejects.toMatchObject({ code: 'LIMIT_EXCEEDED' });
  });

  it('aborts a streamed download when the cap is exceeded and removes the .part file', async () => {
    const target = join(tmp, 'cap', 'big.bin');
    await expect(
      client().download(server.url('/chunked-big'), target, {
        kind: 'asset',
        maxBytes: 1024 * 1024,
      }),
    ).rejects.toMatchObject({ code: 'LIMIT_EXCEEDED' });
    expect(existsSync(target)).toBe(false);
    expect(existsSync(`${target}.part`)).toBe(false);
  });

  it('does not write a file for a non-2xx status', async () => {
    const target = join(tmp, 'missing.png');
    const r = await client().download(server.url('/nope'), target, { kind: 'asset' });
    expect(r.status).toBe(404);
    expect(r.saved).toBe(false);
    expect(existsSync(target)).toBe(false);
  });

  it('cancels in-flight requests within 1 s (AC 4)', async () => {
    const ctl = new AbortController();
    const started = Date.now();
    const p = client().fetchBuffer(server.url('/slow'), { kind: 'document', signal: ctl.signal });
    setTimeout(() => ctl.abort(), 100);
    await expect(p).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('times out with a retryable NETWORK_ERROR', async () => {
    const c = client(settings({ retries: 0 }));
    const err = await c
      .fetchBuffer(server.url('/slow'), { kind: 'document', timeoutMs: 200 })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EngineError);
    expect(err).toMatchObject({ code: 'NETWORK_ERROR', details: { code: 'ETIMEDOUT' } });
  });

  it('reports refused connections as NETWORK_ERROR', async () => {
    const c = client(settings({ retries: 0 }));
    await expect(c.fetchBuffer('http://127.0.0.1:1/', { kind: 'document' })).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
    });
  });

  it('reports a failed TLS handshake as "Secure connection failed" (NET-8)', async () => {
    // An https:// request to the plain-HTTP fixture server fails in the TLS handshake.
    const c = client(settings({ retries: 0 }));
    const url = server.url('/page').replace(/^http:/, 'https:');
    await expect(c.fetchBuffer(url, { kind: 'document' })).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      message: expect.stringMatching(/^Secure connection failed: /),
    });
  });

  it('never exceeds maxPerHost concurrent requests (AC 5)', async () => {
    const local = await startFixtureServer({
      '/a': (_req, res) => {
        setTimeout(() => {
          res.writeHead(200, { 'content-type': 'image/png' });
          res.end('x');
        }, 80);
      },
    });
    try {
      const c = client(settings({ maxPerHost: 2, maxConcurrentDownloads: 8 }));
      await Promise.all(
        Array.from({ length: 8 }, (_, i) =>
          c.fetchBuffer(local.url(`/a?i=${i}`), { kind: 'asset' }),
        ),
      );
      expect(local.maxInFlight()).toBeLessThanOrEqual(2);
      expect(local.maxInFlight()).toBe(2);
    } finally {
      await local.close();
    }
  });
});

describe('NetClient proxy (NET-7, AC 1)', () => {
  it('selects the dispatcher kind', () => {
    expect(dispatcherKind(settings())).toBe('direct');
    const p = { ...DEFAULT_NET_SETTINGS.proxy, enabled: true, host: 'p', port: 1 };
    expect(dispatcherKind(settings({ proxy: { ...p, protocol: 'http' } }))).toBe('http-proxy');
    expect(dispatcherKind(settings({ proxy: { ...p, protocol: 'socks5' } }))).toBe('socks5-proxy');
  });

  it('routes every request through an HTTP proxy with Basic auth and the UA', async () => {
    const proxy = await startHttpProxy({ username: 'u', password: 'p@ss' });
    try {
      const c = client(
        settings({
          proxy: {
            enabled: true,
            protocol: 'http',
            host: '127.0.0.1',
            port: proxy.port,
            username: 'u',
            password: 'p@ss',
          },
        }),
      );
      await c.fetchBuffer(server.url('/page'), { kind: 'document' });
      await c.fetchBuffer(server.url('/headers'), { kind: 'stylesheet' });
      await c.download(server.url('/slow-asset'), join(tmp, 'px.png'), { kind: 'asset' });
      const targets = proxy.records.map((r) => r.target);
      expect(targets.some((t) => t.includes('/page'))).toBe(true);
      expect(targets.some((t) => t.includes('/headers'))).toBe(true);
      expect(targets.some((t) => t.includes('/slow-asset'))).toBe(true);
      for (const r of proxy.records) {
        expect(r.userAgent).toBe(UA);
        expect(r.auth).toBe(`Basic ${Buffer.from('u:p@ss').toString('base64')}`);
      }
    } finally {
      await proxy.close();
    }
  });

  it('routes requests through a SOCKS5 proxy with username and password', async () => {
    const proxy = await startSocks5Proxy({ username: 'user', password: 'secret' });
    try {
      const before = server.requests.length;
      const c = client(
        settings({
          proxy: {
            enabled: true,
            protocol: 'socks5',
            host: '127.0.0.1',
            port: proxy.port,
            username: 'user',
            password: 'secret',
          },
        }),
      );
      const r = await c.fetchBuffer(server.url('/page'), { kind: 'document' });
      expect(r.status).toBe(200);
      expect(proxy.records).toHaveLength(1);
      expect(proxy.records[0]).toMatchObject({
        kind: 'socks5',
        target: `127.0.0.1:${server.port}`,
        auth: 'user',
      });
      expect(server.requests.slice(before)[0]?.headers['user-agent']).toBe(UA);
    } finally {
      await proxy.close();
    }
  });
});

describe('download temp files', () => {
  it('leaves only the final file', async () => {
    const dir = join(tmp, 'clean');
    await client().download(server.url('/slow-asset'), join(dir, 'a.png'), { kind: 'asset' });
    expect(await readdir(dir)).toEqual(['a.png']);
  });
});
