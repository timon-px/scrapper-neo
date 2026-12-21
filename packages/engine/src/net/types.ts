import type { ProxyProtocol } from '@scrapper/contracts';

/** Network settings as the engine receives them: the proxy password is decrypted. */
export interface EngineNetSettings {
  userAgent: string;
  timeoutMs: number;
  connectTimeoutMs: number;
  retries: number;
  maxConcurrentDownloads: number;
  maxPerHost: number;
  maxDocumentBytes: number;
  maxAssetBytes: number;
  sendReferer: boolean;
  proxy: {
    enabled: boolean;
    protocol: ProxyProtocol;
    host: string;
    port: number;
    username?: string;
    password?: string;
  };
}

export type RequestKind = 'document' | 'stylesheet' | 'asset' | 'other';

export interface RequestOptions {
  kind: RequestKind;
  /** Job cancellation. */
  signal?: AbortSignal;
  referer?: string;
  /** Overrides the size cap derived from `kind`. */
  maxBytes?: number;
  /** Overrides `timeoutMs`. */
  timeoutMs?: number;
  /** Overrides `retries`. */
  retries?: number;
  method?: 'GET' | 'POST';
  body?: string;
  headers?: Record<string, string>;
}

export interface ResponseInfo {
  status: number;
  finalUrl: string;
  headers: Headers;
  contentType?: string;
  attempts: number;
}

export interface BufferResponse extends ResponseInfo {
  body: Buffer;
}

export interface DownloadResponse extends ResponseInfo {
  /** Bytes written to the target (0 when the status was not 2xx). */
  bytes: number;
  /** True when the body was written to the target path. */
  saved: boolean;
}

export const DEFAULT_NET_SETTINGS: EngineNetSettings = {
  userAgent:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
  timeoutMs: 30000,
  connectTimeoutMs: 10000,
  retries: 2,
  maxConcurrentDownloads: 8,
  maxPerHost: 4,
  maxDocumentBytes: 50 * 1024 * 1024,
  maxAssetBytes: 200 * 1024 * 1024,
  sendReferer: true,
  proxy: { enabled: false, protocol: 'http', host: '', port: 8080 },
};
