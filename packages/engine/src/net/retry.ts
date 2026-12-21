/** NET-5: statuses that are retried. */
export const RETRY_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

/** NET-5: network error codes that are retried. */
const RETRY_CODES = new Set(['ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN', 'ECONNREFUSED', 'EPIPE']);
const RETRY_UNDICI = /^UND_ERR_(CONNECT_TIMEOUT|HEADERS_TIMEOUT|BODY_TIMEOUT|SOCKET)$/;

export const MAX_RETRY_AFTER_MS = 10_000;

export function isRetryableCode(code: string | undefined): boolean {
  if (!code) return false;
  return RETRY_CODES.has(code) || RETRY_UNDICI.test(code);
}

/** `500 ms × 2^attempt + random(0–250 ms)`; `attempt` is 0 for the first retry. */
export function backoffDelay(attempt: number, random: () => number = Math.random): number {
  return 500 * 2 ** attempt + Math.floor(random() * 251);
}

/**
 * Parses `Retry-After` (seconds or an HTTP date) into milliseconds.
 * Returns undefined when absent or unparseable.
 */
export function parseRetryAfter(
  value: string | null,
  now: number = Date.now(),
): number | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000;
  const date = Date.parse(trimmed);
  if (Number.isNaN(date)) return undefined;
  return Math.max(0, date - now);
}

/** Walks an error's cause chain and returns the first `code` found. */
export function errorCode(e: unknown): string | undefined {
  let current: unknown = e;
  for (let depth = 0; current && depth < 6; depth++) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string') return code;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

export function errorReason(e: unknown): string {
  let current: unknown = e;
  let last = e instanceof Error ? e.message : String(e);
  for (let depth = 0; current && depth < 6; depth++) {
    if (current instanceof Error && current.message) last = current.message;
    current = (current as { cause?: unknown }).cause;
  }
  return last;
}

const TLS_CODE =
  /^(CERT_|ERR_TLS_|ERR_SSL_|UNABLE_TO_|DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN|HOSTNAME_MISMATCH)/;

export function isTlsCode(code: string | undefined): boolean {
  return Boolean(code && TLS_CODE.test(code));
}
