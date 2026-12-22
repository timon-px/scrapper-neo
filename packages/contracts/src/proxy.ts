import { z } from 'zod';

export const ProxyProtocol = z.enum(['http', 'https', 'socks5']);
export type ProxyProtocol = z.infer<typeof ProxyProtocol>;

export const MAX_SAVED_PROXIES = 200;

/** A host name or IPv4 address: no spaces, slashes, `@` or `:`. */
export const ProxyHost = z
  .string()
  .trim()
  .min(1, 'Enter the proxy host')
  .max(255)
  .regex(/^[A-Za-z0-9._-]+$/, 'Enter a host name or IP address, without a protocol or port');

export const ProxyPort = z.number().int().min(1).max(65535);

/** The editable fields of a saved proxy (`name` is optional: the list shows host:port then). */
export const ProxyFields = z.object({
  name: z.string().trim().max(60).default(''),
  protocol: ProxyProtocol,
  host: ProxyHost,
  port: ProxyPort,
  username: z.string().max(255).optional(),
});
export type ProxyFields = z.infer<typeof ProxyFields>;

/** Free text from a geolocation service: trimmed, short, no control characters. */
const GeoText = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^\P{Cc}+$/u);

/**
 * Where a proxy exits, as a geolocation service saw it when the proxy was last tested. The service
 * is untrusted: every field is validated before it is stored or shown.
 */
export const ProxyLocation = z.object({
  /** ISO 3166-1 alpha-2, upper case. */
  country: z.string().regex(/^[A-Z]{2}$/),
  region: GeoText.optional(),
  city: GeoText.optional(),
  /** The exit IP address. */
  ip: z
    .string()
    .max(45)
    .regex(/^[0-9A-Fa-f:.]+$/)
    .optional(),
  checkedAt: z.string().max(40),
});
export type ProxyLocation = z.infer<typeof ProxyLocation>;

/** A saved proxy as stored (main process): the password is safeStorage-encrypted, base64. */
export const SavedProxy = ProxyFields.extend({
  id: z.string().min(1).max(64),
  passwordEnc: z.string().optional(),
  /** Set by the last successful test; cleared when the address or credentials change. */
  location: ProxyLocation.optional(),
});
export type SavedProxy = z.infer<typeof SavedProxy>;

/** A saved proxy as the renderer sees it: the password is replaced by a flag. */
export type PublicProxy = Omit<SavedProxy, 'passwordEnc'> & { hasPassword: boolean };

/** `proxies.create` / the draft of `proxies.test`: the fields plus a plain password. */
export const ProxyInput = ProxyFields.extend({
  password: z.string().max(4096).optional(),
});
export type ProxyInput = z.input<typeof ProxyInput>;

/** The proxy's name, or host:port when it has none. */
export function proxyLabel(p: Pick<ProxyFields, 'name' | 'host' | 'port'>): string {
  return p.name.trim() || `${p.host}:${p.port}`;
}

/**
 * The proxy a capture went through, as it was saved when the capture was created: it stays
 * readable after the proxy is renamed, changed or deleted. Never holds credentials.
 */
export const UsedProxy = ProxyFields.pick({
  name: true,
  protocol: true,
  host: true,
  port: true,
}).extend({ location: ProxyLocation.optional() });
export type UsedProxy = z.infer<typeof UsedProxy>;

/** "http://host:port" (no credentials). */
export function proxyAddress(p: Pick<ProxyFields, 'protocol' | 'host' | 'port'>): string {
  return `${p.protocol}://${p.host}:${p.port}`;
}

/** The log line for the proxy of a capture: which one, its address and where it exits. */
export function usedProxyLog(p: UsedProxy | undefined): string {
  if (!p) return 'No proxy: connecting directly';
  const name = p.name.trim();
  const where = p.location ? `, exits in ${p.location.country}` : '';
  return `Proxy: ${name ? `${name} (${proxyAddress(p)})` : proxyAddress(p)}${where}`;
}

export interface ParsedProxy {
  protocol: ProxyProtocol;
  host: string;
  port: number;
  username?: string;
  password?: string;
}

export type ParseProxyResult = { ok: true; proxy: ParsedProxy } | { ok: false; message: string };

const SCHEMES: Record<string, ProxyProtocol> = {
  http: 'http',
  https: 'https',
  socks: 'socks5',
  socks5: 'socks5',
  socks5h: 'socks5',
};
const DEFAULT_PORT: Record<ProxyProtocol, number> = { http: 80, https: 443, socks5: 1080 };

const isPort = (s: string) => /^\d{1,5}$/.test(s) && Number(s) >= 1 && Number(s) <= 65535;
const isHost = (s: string) => ProxyHost.safeParse(s).success;
const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

function result(
  protocol: ProxyProtocol,
  host: string,
  port: string | undefined,
  username?: string,
  password?: string,
): ParseProxyResult {
  if (!isHost(host)) return { ok: false, message: 'The host in this proxy string is not valid' };
  if (port !== undefined && !isPort(port)) {
    return { ok: false, message: 'The port must be a number from 1 to 65535' };
  }
  return {
    ok: true,
    proxy: {
      protocol,
      host,
      port: port === undefined ? DEFAULT_PORT[protocol] : Number(port),
      ...(username ? { username } : {}),
      ...(username && password !== undefined && password !== '' ? { password } : {}),
    },
  };
}

/** Splits `user:pass` at the first colon (passwords may contain colons). */
function credentials(s: string): [string, string | undefined] {
  const i = s.indexOf(':');
  return i < 0 ? [decode(s), undefined] : [decode(s.slice(0, i)), decode(s.slice(i + 1))];
}

/**
 * Reads the common proxy-string formats:
 * - `scheme://[user:pass@]host[:port]` (http, https, socks, socks5, socks5h)
 * - `[user:pass@]host:port` and `host:port@user:pass`
 * - `host:port:user:pass` and `user:pass:host:port`
 * Without a scheme the protocol is HTTP.
 */
export function parseProxyString(input: string): ParseProxyResult {
  let s = input.trim();
  if (!s) return { ok: false, message: 'Paste a proxy string' };
  if (/\s/.test(s)) return { ok: false, message: 'A proxy string has no spaces' };

  let protocol: ProxyProtocol = 'http';
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(s);
  if (scheme) {
    const p = SCHEMES[scheme[1]!.toLowerCase()];
    if (!p) return { ok: false, message: 'Use http://, https:// or socks5://' };
    protocol = p;
    s = s.slice(scheme[0].length).replace(/\/+$/, '');
  }

  const at = s.lastIndexOf('@');
  if (at >= 0) {
    const left = s.slice(0, at);
    const right = s.slice(at + 1);
    const hostPort = (hp: string) => {
      const i = hp.lastIndexOf(':');
      return i < 0 ? ([hp, undefined] as const) : ([hp.slice(0, i), hp.slice(i + 1)] as const);
    };
    // host:port@user:pass (the address comes first).
    const [lh, lp] = hostPort(left);
    if (!scheme && lp !== undefined && isPort(lp) && isHost(lh)) {
      const [rh, rp] = hostPort(right);
      if (!(rp !== undefined && isPort(rp) && isHost(rh))) {
        const [user, pass] = credentials(right);
        return result(protocol, lh, lp, user, pass);
      }
    }
    const [host, port] = hostPort(right);
    const [user, pass] = credentials(left);
    if (!scheme && port === undefined) {
      return { ok: false, message: 'Add the port after the host, like host:8080' };
    }
    return result(protocol, host, port, user, pass);
  }

  const parts = s.split(':');
  if (parts.length === 1) {
    if (!scheme) return { ok: false, message: 'Add the port after the host, like host:8080' };
    return result(protocol, parts[0]!, undefined);
  }
  if (parts.length === 2) return result(protocol, parts[0]!, parts[1]);
  // Both host:port:user:pass and user:pass:host:port fit (e.g. a:1:b:2): no guessing.
  if (
    parts.length === 4 &&
    isPort(parts[1]!) &&
    isHost(parts[0]!) &&
    isPort(parts[3]!) &&
    isHost(parts[2]!)
  ) {
    return {
      ok: false,
      message: "Can't tell the host from the username here; write it as user:pass@host:port",
    };
  }
  // host:port:user:pass — the password may contain colons.
  if (isPort(parts[1]!) && isHost(parts[0]!)) {
    return result(protocol, parts[0]!, parts[1], parts[2], parts.slice(3).join(':'));
  }
  // user:pass:host:port
  if (parts.length === 4 && isPort(parts[3]!)) {
    return result(protocol, parts[2]!, parts[3], parts[0], parts[1]);
  }
  return { ok: false, message: "This doesn't look like a proxy string" };
}

/**
 * A proxy as a URL string, `scheme://[user[:pass]@]host:port`, with the credentials
 * percent-encoded; `parseProxyString` reads it back.
 */
export function formatProxyString(
  p: Pick<ParsedProxy, 'protocol' | 'host' | 'port'> & {
    username?: string | undefined;
    password?: string | undefined;
  },
): string {
  const user = p.username ? encodeURIComponent(p.username) : '';
  const pass = p.username && p.password ? `:${encodeURIComponent(p.password)}` : '';
  return `${p.protocol}://${user ? `${user}${pass}@` : ''}${p.host}:${p.port}`;
}
