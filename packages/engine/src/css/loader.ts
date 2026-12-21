import type { AssetEntry, AssetRegistry } from '../assets/registry';
import { EngineError, isCancelled } from '../errors';
import { decodeCss } from '../html/charset';
import type { NetClient } from '../net/client';
import { discoverCss } from './discover';
import { parseCss } from './parse';

export const MAX_IMPORT_DEPTH = 10;

export interface LoaderContext {
  net: NetClient;
  registry: AssetRegistry;
  signal?: AbortSignal;
  log: (level: 'debug' | 'info' | 'warn' | 'error', message: string) => void;
  warn: (message: string) => void;
  onEntryDone?: (entry: AssetEntry) => void;
}

function describeError(e: unknown): { message: string; status?: number } {
  if (e instanceof EngineError) return { message: e.message };
  return { message: e instanceof Error ? e.message : String(e) };
}

async function fetchStylesheet(entry: AssetEntry, ctx: LoaderContext): Promise<void> {
  try {
    const res = await ctx.net.fetchBuffer(entry.url, {
      kind: 'stylesheet',
      referer: entry.referer,
      ...(ctx.signal ? { signal: ctx.signal } : {}),
    });
    entry.attempts = res.attempts;
    entry.httpStatus = res.status;
    if (res.contentType) entry.contentType = res.contentType;
    if (res.status < 200 || res.status > 299) {
      entry.status = 'failed';
      entry.error = `HTTP ${res.status}`;
      return;
    }
    // A 2xx response is used even when its Content-Type is not text/css.
    const decoded = decodeCss(res.body, res.contentType);
    if (decoded.warning) ctx.warn(decoded.warning);
    const root = parseCss(decoded.text);
    entry.sheet = { root, refs: discoverCss(root, res.finalUrl), depth: entry.depth };
    entry.bytes = res.body.length;
    entry.status = 'downloaded';
  } catch (e) {
    if (isCancelled(e)) throw e;
    const d = describeError(e);
    entry.status = 'failed';
    entry.error = d.message;
    if (e instanceof EngineError && typeof e.details?.attempts === 'number') {
      entry.attempts = e.details.attempts;
    } else {
      entry.attempts = Math.max(entry.attempts, 1);
    }
  }
}

/**
 * Fetches stylesheets breadth-first with a visited set (the registry) and a depth cap.
 * Children are registered in deterministic order after each level completes.
 */
export async function loadStylesheets(initial: AssetEntry[], ctx: LoaderContext): Promise<void> {
  let level = initial.filter((e) => e.isStylesheet && e.status === 'pending');
  while (level.length) {
    const toFetch: AssetEntry[] = [];
    for (const entry of level) {
      if (entry.depth > MAX_IMPORT_DEPTH) {
        entry.status = 'skipped';
        entry.error = `Import depth over ${MAX_IMPORT_DEPTH}`;
        ctx.warn(`Stylesheet import depth over ${MAX_IMPORT_DEPTH}; kept remote: ${entry.url}`);
        ctx.onEntryDone?.(entry);
      } else {
        toFetch.push(entry);
      }
    }
    await Promise.all(toFetch.map((e) => fetchStylesheet(e, ctx)));

    const next: AssetEntry[] = [];
    for (const entry of toFetch) {
      if (entry.status === 'failed') {
        ctx.log('warn', `Stylesheet failed: ${entry.url} (${entry.error ?? 'error'})`);
      } else {
        ctx.log('debug', `Stylesheet loaded: ${entry.url}`);
      }
      ctx.onEntryDone?.(entry);
      if (!entry.sheet) continue;
      for (const ref of entry.sheet.refs) {
        const hint = ref.kind === 'css-import' ? 'stylesheet' : ref.typeHint;
        const child = ctx.registry.register(
          ref.absUrl,
          hint,
          entry.url,
          entry.referer,
          entry.depth + 1,
        );
        if (child.isStylesheet && child.status === 'pending' && !next.includes(child))
          next.push(child);
      }
    }
    level = next;
  }
}
