import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_NET_SETTINGS,
  TEXT_REWRITE_SAMPLES,
  lookupProxyGeo,
  parseProxyGeo,
  testProxy,
  testTextRewrite,
  type EngineNetSettings,
} from '../../src';
import { startHttpProxy, type ProxyFixture } from '../helpers/proxy';
import { startFixtureServer, type FixtureServer } from '../helpers/server';

let server: FixtureServer;
let proxy: ProxyFixture;
let authProxy: ProxyFixture;

beforeAll(async () => {
  server = await startFixtureServer({
    '/ok': (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('ok');
    },
    '/rewrite': async (req, res) => {
      let body = '';
      for await (const chunk of req) body += String(chunk);
      const { html } = JSON.parse(body) as { html: Array<{ key: string; value: string }> };
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ html: html.map((e) => ({ ...e, value: e.value.toUpperCase() })) }));
    },
    '/geo': (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ip: '203.0.113.7', region: 'Hesse', country: 'DE' }));
    },
    '/broken': (_req, res) => {
      res.writeHead(500);
      res.end();
    },
  });
  proxy = await startHttpProxy();
  authProxy = await startHttpProxy({ username: 'u', password: 'p' });
});
afterAll(async () => {
  await server.close();
  await proxy.close();
  await authProxy.close();
});

function via(port: number, extra: Partial<EngineNetSettings['proxy']> = {}): EngineNetSettings {
  return {
    ...DEFAULT_NET_SETTINGS,
    proxy: { enabled: false, protocol: 'http', host: '127.0.0.1', port, username: '', ...extra },
  };
}

describe('proxy geolocation', () => {
  it('reads ipinfo.io answers and the country_code spelling; refuses anything else', () => {
    expect(
      parseProxyGeo('{"ip":"1.2.3.4","city":" Berlin ","region":"Berlin","country":"de"}'),
    ).toEqual({ country: 'DE', region: 'Berlin', city: 'Berlin', ip: '1.2.3.4' });
    expect(parseProxyGeo('{"country_code":"US","country":"United States"}')).toEqual({
      country: 'US',
    });
    for (const bad of ['', 'nope', 'null', '[]', '{"country":"Germany"}', '{"region":"x"}']) {
      expect(parseProxyGeo(bad)).toBeNull();
    }
  });

  it('asks through the proxy; a failure or an error status gives null', async () => {
    const before = proxy.records.length;
    expect(await lookupProxyGeo(via(proxy.port), { url: server.url('/geo') })).toEqual({
      country: 'DE',
      region: 'Hesse',
      ip: '203.0.113.7',
    });
    expect(proxy.records.length).toBeGreaterThan(before);
    expect(await lookupProxyGeo(via(proxy.port), { url: server.url('/broken') })).toBeNull();
    expect(await lookupProxyGeo(via(1), { url: server.url('/geo') })).toBeNull();
  });
});

describe('proxy test', () => {
  it('connects through the proxy even when it is switched off, and reports the latency', async () => {
    const r = await testProxy(via(proxy.port), { url: server.url('/ok') });
    expect(r.status).toBe(200);
    expect(r.latencyMs).toBeGreaterThanOrEqual(0);
    expect(proxy.records.some((x) => x.target.includes(`127.0.0.1:${server.port}`))).toBe(true);
  });

  it('explains a refused connection, rejected credentials and a missing host', async () => {
    await expect(testProxy(via(1), { url: server.url('/ok') })).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
    });
    await expect(
      testProxy(via(authProxy.port, { username: 'u', password: 'wrong' }), {
        url: server.url('/ok'),
      }),
    ).rejects.toThrow('The proxy rejected the username or password.');
    await expect(
      testProxy(via(authProxy.port, { username: 'u', password: 'p' }), { url: server.url('/ok') }),
    ).resolves.toMatchObject({ status: 200 });
    await expect(testProxy(via(proxy.port, { host: ' ' }))).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
  });
});

describe('text rewrite test request', () => {
  const config = (endpoint: string) => ({ endpoint, lang: 'en', timeoutMs: 5000 });

  it('returns the rewritten samples', async () => {
    const r = await testTextRewrite(config(server.url('/rewrite')), DEFAULT_NET_SETTINGS);
    expect(r.texts).toEqual(TEXT_REWRITE_SAMPLES.map((s) => s.toUpperCase()));
  });

  it('turns failures into errors', async () => {
    await expect(
      testTextRewrite(config(server.url('/broken')), DEFAULT_NET_SETTINGS),
    ).rejects.toThrow('The request failed: HTTP 500');
    await expect(
      testTextRewrite(config('http://example.com/x'), DEFAULT_NET_SETTINGS),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });
});
