import { createWriteStream } from 'node:fs';
import { mkdir, rename, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { fetch, type Dispatcher, type Response } from 'undici';
import { EngineError, message, throwIfAborted } from '../errors';
import { Limiter } from './limits';
import { createDispatcher } from './proxy';
import {
  MAX_RETRY_AFTER_MS,
  RETRY_STATUSES,
  backoffDelay,
  errorCode,
  errorReason,
  isRetryableCode,
  isTlsCode,
  parseRetryAfter,
} from './retry';
import type {
  BufferResponse,
  DownloadResponse,
  EngineNetSettings,
  RequestKind,
  RequestOptions,
  ResponseInfo,
} from './types';

const ACCEPT: Record<RequestKind, string> = {
  document: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  stylesheet: 'text/css,*/*;q=0.1',
  asset: '*/*',
  other: '*/*',
};

const REDIRECTS = new Set([301, 302, 303, 307, 308]);
export const MAX_REDIRECTS = 10;

export interface NetDeps {
  /** Abortable sleep; injectable for tests. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  random?: () => number;
  now?: () => number;
  /** Overrides the dispatcher (tests). */
  dispatcher?: Dispatcher;
}

export interface RetryEvent {
  url: string;
  attempt: number;
  delayMs: number;
  reason: string;
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new EngineError('CANCELLED', message('errors.cancelled')));
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new EngineError('CANCELLED', message('errors.cancelled')));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function formatMiB(bytes: number): string {
  return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;
}

function limitError(max: number, url: string): EngineError {
  return new EngineError(
    'LIMIT_EXCEEDED',
    message('engine.fileTooLarge', { limit: formatMiB(max) }),
    {
      limit: max,
      url,
    },
  );
}

class TimeoutMarker extends Error {
  constructor() {
    super('timeout');
  }
}

type Consumer<T> = (res: Response, info: ResponseInfo, signal: AbortSignal) => Promise<T>;

/** NET: the single HTTP stack of the engine. */
export class NetClient {
  readonly limiter: Limiter;
  private readonly dispatcher: Dispatcher;
  private readonly sleep: NonNullable<NetDeps['sleep']>;
  private readonly random: () => number;
  private readonly now: () => number;
  onRetry?: (e: RetryEvent) => void;

  constructor(
    readonly settings: EngineNetSettings,
    deps: NetDeps = {},
  ) {
    this.limiter = new Limiter(settings.maxConcurrentDownloads, settings.maxPerHost);
    this.dispatcher = deps.dispatcher ?? createDispatcher(settings);
    this.sleep = deps.sleep ?? defaultSleep;
    this.random = deps.random ?? Math.random;
    this.now = deps.now ?? Date.now;
  }

  async close(): Promise<void> {
    await this.dispatcher.close().catch(() => undefined);
  }

  /** Fetches a whole body into memory (documents, stylesheets, API calls), capped. */
  fetchBuffer(url: string, opts: RequestOptions): Promise<BufferResponse & { attempts: number }> {
    const max = opts.maxBytes ?? this.capFor(opts.kind);
    return this.withRetries(url, opts, async (res, info) => ({
      ...info,
      body: await readCapped(res, max, url),
    }));
  }

  /** NET-9: streams a 2xx body to `<target>.part`, then renames atomically. */
  download(url: string, target: string, opts: RequestOptions): Promise<DownloadResponse> {
    const max = opts.maxBytes ?? this.capFor(opts.kind);
    return this.withRetries(url, opts, async (res, info, signal) => {
      if (res.status < 200 || res.status > 299) {
        await res.body?.cancel().catch(() => undefined);
        return { ...info, bytes: 0, saved: false };
      }
      const bytes = await streamToFile(res, target, max, url, signal);
      return { ...info, bytes, saved: true };
    });
  }

  private capFor(kind: RequestKind): number {
    return kind === 'document' || kind === 'stylesheet'
      ? this.settings.maxDocumentBytes
      : this.settings.maxAssetBytes;
  }

  private headersFor(opts: RequestOptions): Record<string, string> {
    const headers: Record<string, string> = {
      'User-Agent': this.settings.userAgent,
      Accept: ACCEPT[opts.kind],
      'Accept-Language': 'en-US,en;q=0.9',
    };
    if (opts.referer && this.settings.sendReferer) headers.Referer = opts.referer;
    return { ...headers, ...opts.headers };
  }

  private async withRetries<T extends ResponseInfo>(
    url: string,
    opts: RequestOptions,
    consume: Consumer<T>,
  ): Promise<T> {
    const retries = opts.retries ?? this.settings.retries;
    let host: string;
    try {
      host = new URL(url).host;
    } catch {
      throw new EngineError('NETWORK_ERROR', message('engine.invalidAddress'), { url });
    }

    for (let attempt = 0; ; attempt++) {
      throwIfAborted(opts.signal);
      let result: T;
      try {
        result = await this.limiter.run(host, () =>
          this.attemptOnce(url, opts, consume, attempt + 1),
        );
      } catch (e) {
        const err = e as EngineError;
        const retryable =
          err.code === 'NETWORK_ERROR' && isRetryableCode(err.details?.code as string);
        if (!retryable || attempt >= retries) {
          if (err.details) err.details.attempts = attempt + 1;
          throw err;
        }
        const delayMs = backoffDelay(attempt, this.random);
        this.onRetry?.({ url, attempt: attempt + 1, delayMs, reason: err.message });
        await this.sleep(delayMs, opts.signal);
        continue;
      }

      if (!RETRY_STATUSES.has(result.status) || attempt >= retries) return result;
      const retryAfter = parseRetryAfter(result.headers.get('retry-after'), this.now());
      if (retryAfter !== undefined && retryAfter > MAX_RETRY_AFTER_MS) return result;
      const delayMs = retryAfter ?? backoffDelay(attempt, this.random);
      this.onRetry?.({ url, attempt: attempt + 1, delayMs, reason: `HTTP ${result.status}` });
      await this.sleep(delayMs, opts.signal);
    }
  }

  private async attemptOnce<T extends ResponseInfo>(
    url: string,
    opts: RequestOptions,
    consume: Consumer<T>,
    attempts: number,
  ): Promise<T> {
    const timeoutMs = opts.timeoutMs ?? this.settings.timeoutMs;
    const timeoutCtl = new AbortController();
    const timer = setTimeout(() => timeoutCtl.abort(new TimeoutMarker()), timeoutMs);
    const signal = opts.signal
      ? AbortSignal.any([opts.signal, timeoutCtl.signal])
      : timeoutCtl.signal;
    const headers = this.headersFor(opts);
    let method: string = opts.method ?? 'GET';
    let body: string | undefined = opts.body;
    let current = url;
    try {
      for (let redirects = 0; ; redirects++) {
        const res = await fetch(current, {
          method,
          headers,
          body,
          redirect: 'manual',
          signal,
          dispatcher: this.dispatcher,
        });
        const location = res.headers.get('location');
        if (REDIRECTS.has(res.status) && location) {
          await res.body?.cancel().catch(() => undefined);
          if (redirects >= MAX_REDIRECTS) {
            throw new EngineError('NETWORK_ERROR', message('engine.tooManyRedirects'), {
              url,
              code: 'TOO_MANY_REDIRECTS',
            });
          }
          current = new URL(location, current).href;
          if (
            res.status === 303 ||
            ((res.status === 301 || res.status === 302) && method === 'POST')
          ) {
            method = 'GET';
            body = undefined;
          }
          continue;
        }
        const contentType = res.headers.get('content-type') ?? undefined;
        const info: ResponseInfo = {
          status: res.status,
          finalUrl: current,
          headers: res.headers as unknown as Headers,
          attempts,
          ...(contentType ? { contentType } : {}),
        };
        return await consume(res, info, signal);
      }
    } catch (e) {
      throw this.mapError(e, url, opts.signal, timeoutCtl.signal, timeoutMs);
    } finally {
      clearTimeout(timer);
    }
  }

  private mapError(
    e: unknown,
    url: string,
    jobSignal: AbortSignal | undefined,
    timeoutSignal: AbortSignal,
    timeoutMs: number,
  ): EngineError {
    if (jobSignal?.aborted) return new EngineError('CANCELLED', message('errors.cancelled'));
    if (e instanceof EngineError) return e;
    if (timeoutSignal.aborted) {
      return new EngineError(
        'NETWORK_ERROR',
        message('engine.timeout', { seconds: Math.round(timeoutMs / 1000) }),
        { url, code: 'ETIMEDOUT' },
      );
    }
    const code = errorCode(e);
    const reason = errorReason(e);
    if (isTlsCode(code)) {
      return new EngineError('NETWORK_ERROR', message('engine.tls', { reason }), { url, code });
    }
    if (code === 'ENOTFOUND') {
      let host = url;
      try {
        host = new URL(url).hostname;
      } catch {
        /* keep url */
      }
      return new EngineError('NETWORK_ERROR', message('engine.dns', { host }), { url, code });
    }
    if (code === 'ECONNREFUSED') {
      return new EngineError('NETWORK_ERROR', message('engine.refused'), { url, code });
    }
    return new EngineError('NETWORK_ERROR', message('engine.network', { reason }), {
      url,
      ...(code ? { code } : {}),
    });
  }
}

async function readCapped(res: Response, max: number, url: string): Promise<Buffer> {
  const length = Number(res.headers.get('content-length'));
  if (Number.isFinite(length) && length > max) {
    await res.body?.cancel().catch(() => undefined);
    throw limitError(max, url);
  }
  if (!res.body) return Buffer.alloc(0);
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of res.body) {
    total += chunk.byteLength;
    if (total > max) throw limitError(max, url);
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

async function streamToFile(
  res: Response,
  target: string,
  max: number,
  url: string,
  signal: AbortSignal,
): Promise<number> {
  const length = Number(res.headers.get('content-length'));
  if (Number.isFinite(length) && length > max) {
    await res.body?.cancel().catch(() => undefined);
    throw limitError(max, url);
  }
  await mkdir(dirname(target), { recursive: true });
  const part = `${target}.part`;
  let total = 0;
  const counter = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      total += chunk.length;
      if (total > max) cb(limitError(max, url));
      else cb(null, chunk);
    },
  });
  try {
    const source = res.body
      ? Readable.fromWeb(res.body as unknown as NodeReadableStream)
      : Readable.from([]);
    await pipeline(source, counter, createWriteStream(part), { signal });
    await rename(part, target);
    return total;
  } catch (e) {
    await unlink(part).catch(() => undefined);
    throw e;
  }
}
