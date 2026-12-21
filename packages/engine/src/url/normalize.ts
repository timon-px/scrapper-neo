import { isIP } from 'node:net';

export type NormalizeResult =
  | { ok: true; normalized: string; host: string; url: URL }
  | { ok: false; message: string; detail: string };

const SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;
/** `host:port…` (e.g. `localhost:3000/x`) is a host with a port, not a scheme. */
const HOST_PORT_RE = /^[a-z0-9.-]+:\d{1,5}(?:[/?#]|$)/i;
/** Scheme-less loopback hosts get http:// (local servers rarely have TLS; E2E journey 2). */
const LOOPBACK_RE = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?(?:[/?#]|$)/i;
export const MAX_URL_LENGTH = 2048;

export const URL_MESSAGES = {
  empty: 'Enter a web address',
  invalid: 'Enter a valid web address',
  scheme: 'Enter a web address that starts with http:// or https://',
  domain: 'Enter a full domain, for example example.com',
  tooLong: 'Web address is too long',
} as const;

function fail(message: string, detail: string): NormalizeResult {
  return { ok: false, message, detail };
}

/** SCR-IN-1 URL normalisation. The fragment is kept. */
export function normalizeUrl(raw: string): NormalizeResult {
  let value = raw.trim();
  if (!value) return fail(URL_MESSAGES.empty, 'Empty value');

  if (value.startsWith('//')) value = `https:${value}`;
  else if (LOOPBACK_RE.test(value)) value = `http://${value}`;
  else if (!SCHEME_RE.test(value) || HOST_PORT_RE.test(value)) value = `https://${value}`;

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return fail(URL_MESSAGES.invalid, 'Not parseable as a URL');
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return fail(URL_MESSAGES.scheme, `Unsupported scheme '${url.protocol.slice(0, -1)}'`);
  }

  const host = url.hostname;
  const bareHost = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  const hostOk =
    host.length > 0 && (host.includes('.') || host === 'localhost' || isIP(bareHost) !== 0);
  if (!hostOk) return fail(URL_MESSAGES.domain, `Host '${host}' is not a full domain`);

  const normalized = url.href;
  if (normalized.length > MAX_URL_LENGTH) {
    return fail(URL_MESSAGES.tooLong, `Length ${normalized.length} exceeds ${MAX_URL_LENGTH}`);
  }
  return { ok: true, normalized, host, url };
}

/** The URL without its fragment (static fetching never sends it). */
export function stripFragment(url: string): string {
  const i = url.indexOf('#');
  return i === -1 ? url : url.slice(0, i);
}
