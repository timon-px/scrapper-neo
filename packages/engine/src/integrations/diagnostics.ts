import { EngineError } from '../errors';
import { NetClient, type NetDeps } from '../net/client';
import type { EngineNetSettings } from '../net/types';
import { isAllowedEndpoint, rewriteTexts, type TextRewriteConfig } from './textRewrite';

/** SET: the proxy test fetches this page through the configured proxy. */
export const PROXY_TEST_URL = 'https://example.com/';
export const PROXY_TEST_TIMEOUT_MS = 10_000;

/** The two sample strings of "Send test request" (Settings → Experimental). */
export const TEXT_REWRITE_SAMPLES = [
  'The quick brown fox jumps over the lazy dog.',
  'Order today and save.',
] as const;

/**
 * SET proxy test: one GET through the proxy (no retries, 10 s). Any HTTP answer except 407 counts
 * as connected; returns the round-trip time.
 */
export async function testProxy(
  settings: EngineNetSettings,
  opts: { url?: string; timeoutMs?: number; netDeps?: NetDeps } = {},
): Promise<{ latencyMs: number; status: number }> {
  if (!settings.proxy.host.trim()) {
    throw new EngineError('VALIDATION_ERROR', 'Enter the proxy host first.');
  }
  const net = new NetClient(
    { ...settings, proxy: { ...settings.proxy, enabled: true } },
    opts.netDeps,
  );
  const started = Date.now();
  try {
    const res = await net.fetchBuffer(opts.url ?? PROXY_TEST_URL, {
      kind: 'other',
      timeoutMs: opts.timeoutMs ?? PROXY_TEST_TIMEOUT_MS,
      retries: 0,
      maxBytes: 5 * 1024 * 1024,
    });
    if (res.status === 407) {
      throw new EngineError('NETWORK_ERROR', 'The proxy rejected the username or password.');
    }
    return { latencyMs: Date.now() - started, status: res.status };
  } catch (e) {
    // A 407 on CONNECT surfaces as a thrown error.
    if (e instanceof Error && /Proxy Authentication Required|\b407\b/i.test(e.message)) {
      throw new EngineError('NETWORK_ERROR', 'The proxy rejected the username or password.');
    }
    throw e;
  } finally {
    await net.close();
  }
}

/** "Send test request": posts the two samples to the text-rewrite endpoint. */
export async function testTextRewrite(
  config: TextRewriteConfig,
  settings: EngineNetSettings,
  netDeps?: NetDeps,
): Promise<{ texts: string[] }> {
  if (!config.endpoint.trim())
    throw new EngineError('VALIDATION_ERROR', 'Enter the endpoint first.');
  if (!isAllowedEndpoint(config.endpoint)) {
    throw new EngineError(
      'VALIDATION_ERROR',
      'The endpoint must use https (http is allowed only for localhost).',
    );
  }
  const net = new NetClient(settings, netDeps);
  try {
    const result = await rewriteTexts([...TEXT_REWRITE_SAMPLES], config, net);
    if (result.warning) {
      const reason = result.warning.replace(/^Text rewrite skipped: /, '');
      throw new EngineError('NETWORK_ERROR', `The request failed: ${reason}`);
    }
    return { texts: result.texts };
  } finally {
    await net.close();
  }
}

/**
 * Where a proxy exits: a geolocation service, asked through the proxy, reports the address it sees
 * (the proxy's exit, never the user's own). ipinfo.io answers `{ ip, city, region, country }`.
 */
export const PROXY_GEO_URL = 'https://ipinfo.io/json';
export const PROXY_GEO_TIMEOUT_MS = 8_000;

/** The fields of a geolocation answer that the app keeps; validated by the caller. */
export interface ProxyGeo {
  country: string;
  region?: string;
  city?: string;
  ip?: string;
}

const text = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() ? v.trim() : undefined;

/** Reads ipinfo.io's answer (and the `country_code` spelling other services use). */
export function parseProxyGeo(body: string): ProxyGeo | null {
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object') return null;
  const o = data as Record<string, unknown>;
  const country = text(o.country_code) ?? text(o.country);
  if (!country || !/^[A-Za-z]{2}$/.test(country)) return null;
  const geo: ProxyGeo = { country: country.toUpperCase() };
  const region = text(o.region);
  const city = text(o.city);
  const ip = text(o.ip);
  if (region) geo.region = region;
  if (city) geo.city = city;
  if (ip) geo.ip = ip;
  return geo;
}

/** One GET of the geolocation service through the proxy; null when it gives no usable answer. */
export async function lookupProxyGeo(
  settings: EngineNetSettings,
  opts: { url?: string; timeoutMs?: number; netDeps?: NetDeps } = {},
): Promise<ProxyGeo | null> {
  const net = new NetClient(
    { ...settings, proxy: { ...settings.proxy, enabled: true } },
    opts.netDeps,
  );
  try {
    const res = await net.fetchBuffer(opts.url ?? PROXY_GEO_URL, {
      kind: 'other',
      timeoutMs: opts.timeoutMs ?? PROXY_GEO_TIMEOUT_MS,
      retries: 0,
      maxBytes: 64 * 1024,
    });
    if (res.status !== 200) return null;
    return parseProxyGeo(res.body.toString('utf8'));
  } catch {
    return null;
  } finally {
    await net.close();
  }
}
