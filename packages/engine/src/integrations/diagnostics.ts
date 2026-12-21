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
