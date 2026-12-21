import { isCancelled } from '../errors';
import type { NetClient } from '../net/client';

export interface TextRewriteConfig {
  endpoint: string;
  lang: string;
  timeoutMs: number;
  authHeaderName?: string;
  authToken?: string;
}

export interface TextRewriteResult {
  texts: string[];
  warning?: string;
}

export const MAX_BATCH_ENTRIES = 2000;
export const MAX_BATCH_BYTES = 1024 * 1024;

interface Entry {
  key: string;
  value: string;
}

/** https is required; plain http is allowed only for localhost. */
export function isAllowedEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol === 'https:') return true;
  return (
    url.protocol === 'http:' &&
    (url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]')
  );
}

/** Splits entries into batches of ≤ 2,000 entries and ≤ 1 MB of JSON. */
export function batchEntries(entries: Entry[], lang: string): Entry[][] {
  const batches: Entry[][] = [];
  let current: Entry[] = [];
  let size = Buffer.byteLength(JSON.stringify({ html: [], lang }));
  for (const e of entries) {
    const entrySize = Buffer.byteLength(JSON.stringify(e)) + 1;
    if (
      current.length &&
      (current.length >= MAX_BATCH_ENTRIES || size + entrySize > MAX_BATCH_BYTES)
    ) {
      batches.push(current);
      current = [];
      size = Buffer.byteLength(JSON.stringify({ html: [], lang }));
    }
    current.push(e);
    size += entrySize;
  }
  if (current.length) batches.push(current);
  return batches;
}

class SkipError extends Error {}

/**
 * INT-TR: sends texts to the rewrite endpoint and returns the rewritten texts.
 * Any failure keeps all originals and returns the warning "Text rewrite skipped: <reason>".
 */
export async function rewriteTexts(
  texts: string[],
  config: TextRewriteConfig,
  net: NetClient,
  signal?: AbortSignal,
): Promise<TextRewriteResult> {
  if (texts.length === 0) return { texts };
  const skip = (reason: string): TextRewriteResult => ({
    texts,
    warning: `Text rewrite skipped: ${reason}`,
  });
  if (!isAllowedEndpoint(config.endpoint)) return skip('the endpoint must use https');

  const entries = texts.map((value, i) => ({ key: String(i), value }));
  const result = [...texts];
  try {
    for (const batch of batchEntries(entries, config.lang)) {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (config.authHeaderName && config.authToken)
        headers[config.authHeaderName] = config.authToken;
      const res = await net.fetchBuffer(config.endpoint, {
        kind: 'other',
        method: 'POST',
        body: JSON.stringify({ html: batch, lang: config.lang }),
        headers,
        timeoutMs: config.timeoutMs,
        retries: 0,
        ...(signal ? { signal } : {}),
      });
      if (res.status < 200 || res.status > 299) throw new SkipError(`HTTP ${res.status}`);
      let json: unknown;
      try {
        json = JSON.parse(res.body.toString('utf8'));
      } catch {
        throw new SkipError('the response is not valid JSON');
      }
      const html = (json as { html?: unknown }).html;
      if (!Array.isArray(html)) throw new SkipError('the response has no html list');
      if (html.length !== batch.length) {
        throw new SkipError(`expected ${batch.length} entries, got ${html.length}`);
      }
      const byKey = new Map<string, unknown>();
      for (const item of html) {
        if (item && typeof item === 'object' && typeof (item as Entry).key === 'string') {
          byKey.set((item as Entry).key, (item as { value?: unknown }).value);
        }
      }
      for (const e of batch) {
        const v = byKey.get(e.key);
        if (typeof v === 'string') result[Number(e.key)] = v;
      }
    }
  } catch (e) {
    if (isCancelled(e)) throw e;
    return skip(e instanceof Error ? e.message : String(e));
  }
  return { texts: result };
}
