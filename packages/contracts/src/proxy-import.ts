import {
  parseProxyString,
  ProxyHost,
  type ParsedProxy,
  type ProxyFields,
  type ProxyProtocol,
} from './proxy';

/** Larger text is refused outright: no proxy list is that big. */
export const MAX_IMPORT_CHARS = 1_000_000;
const MAX_NAME = 60;

/**
 * - `lines`: one proxy string per line (any format `parseProxyString` reads).
 * - `csv-url`: a table whose header names a proxy-URL column, e.g. Octo Browser's
 *   `name,proxy_url,change_ip_url`.
 * - `csv-fields`: a table with `host` and `port` columns (plus optional type, login, password).
 */
export type ProxyImportFormat = 'lines' | 'csv-url' | 'csv-fields';

export interface ImportedProxy extends ParsedProxy {
  /** The line the proxy starts on (1-based). */
  line: number;
  name: string;
}

export interface SkippedLine {
  line: number;
  /** Why it was skipped. Never quotes the line: it may hold a password. */
  reason: string;
}

export interface ProxyImport {
  format: ProxyImportFormat | null;
  proxies: ImportedProxy[];
  skipped: SkippedLine[];
  /** Lines that repeat a proxy above them or one already saved. */
  duplicates: number[];
  /** Columns of the table that are ignored (e.g. `change_ip_url`). */
  ignoredColumns: string[];
  /** Set when nothing can be read at all. */
  error?: string;
}

/** Same protocol, host, port and username: the same proxy. */
export function proxyKey(p: Pick<ProxyFields, 'protocol' | 'host' | 'port' | 'username'>): string {
  return `${p.protocol}://${p.username ?? ''}@${p.host.toLowerCase()}:${p.port}`;
}

const URL_COLUMNS = ['proxy_url', 'proxy', 'url', 'proxy_string'];
const HOST_COLUMNS = ['host', 'ip', 'server'];
const COLUMNS = {
  name: ['name', 'title', 'proxy_name'],
  port: ['port'],
  type: ['type', 'protocol', 'scheme', 'proxy_type'],
  username: ['login', 'username', 'user'],
  password: ['password', 'pass'],
};
const TYPES: Record<string, ProxyProtocol> = {
  http: 'http',
  https: 'https',
  socks: 'socks5',
  socks5: 'socks5',
  socks5h: 'socks5',
};

interface Row {
  line: number;
  cells: string[];
}

/** RFC 4180 rows: quoted cells may hold the delimiter, `""` and line breaks. */
export function parseCsv(text: string, delimiter: string): Row[] {
  const rows: Row[] = [];
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let rowLine = 1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else {
        if (c === '\n') line++;
        cell += c;
      }
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === delimiter) {
      cells.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      cells.push(cell);
      rows.push({ line: rowLine, cells });
      cells = [];
      cell = '';
      line++;
      rowLine = line;
    } else cell += c;
  }
  if (cell !== '' || cells.length) {
    cells.push(cell);
    rows.push({ line: rowLine, cells });
  }
  return rows;
}

const header = (cell: string) =>
  cell
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
const find = (headers: string[], names: string[]) => headers.findIndex((h) => names.includes(h));

interface Table {
  format: 'csv-url' | 'csv-fields';
  rows: Row[];
  headers: string[];
  col: Record<'url' | 'host' | keyof typeof COLUMNS, number>;
}

/** A table only when its first row is a header with columns we know; otherwise null. */
function detectTable(text: string): Table | null {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  for (const delimiter of ['\t', ';', ',']) {
    if (!firstLine.includes(delimiter)) continue;
    const rows = parseCsv(text, delimiter);
    const headers = rows[0]!.cells.map(header);
    const col = {
      url: find(headers, URL_COLUMNS),
      host: find(headers, HOST_COLUMNS),
      name: find(headers, COLUMNS.name),
      port: find(headers, COLUMNS.port),
      type: find(headers, COLUMNS.type),
      username: find(headers, COLUMNS.username),
      password: find(headers, COLUMNS.password),
    };
    if (col.url >= 0) return { format: 'csv-url', rows: rows.slice(1), headers, col };
    if (col.host >= 0 && col.port >= 0) {
      return { format: 'csv-fields', rows: rows.slice(1), headers, col };
    }
  }
  return null;
}

type RowResult = { ok: true; proxy: ParsedProxy } | { ok: false; message: string };

function typeOf(value: string | undefined): ProxyProtocol | null | undefined {
  const v = value?.trim().toLowerCase();
  if (!v) return undefined;
  return TYPES[v] ?? null;
}

function readRow(t: Table, cells: string[]): RowResult {
  const cell = (i: number) => (i >= 0 ? (cells[i] ?? '').trim() : '');
  const type = typeOf(cell(t.col.type));
  if (type === null) return { ok: false, message: 'The type is not HTTP, HTTPS or SOCKS5' };
  if (t.format === 'csv-url') {
    const url = cell(t.col.url);
    if (!url) return { ok: false, message: 'The proxy column is empty' };
    const r = parseProxyString(url);
    // A type column only fills in a protocol the string itself leaves out.
    if (r.ok && type && !/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) r.proxy.protocol = type;
    return r;
  }
  const host = ProxyHost.safeParse(cell(t.col.host));
  if (!host.success) return { ok: false, message: 'The host is not valid' };
  const port = cell(t.col.port);
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    return { ok: false, message: 'The port must be a number from 1 to 65535' };
  }
  const username = cell(t.col.username);
  const password = t.col.password >= 0 ? (cells[t.col.password] ?? '') : '';
  return {
    ok: true,
    proxy: {
      protocol: type ?? 'http',
      host: host.data,
      port: Number(port),
      ...(username ? { username } : {}),
      ...(username && password ? { password } : {}),
    },
  };
}

/**
 * Reads a pasted or opened proxy list. Only what is certain is taken: proxy strings one per line,
 * or a table with a recognised header row. Everything else is reported as skipped, by line number
 * only. Nothing is fetched or opened (an Octo Browser `change_ip_url` is ignored).
 */
export function parseProxyList(
  input: string,
  saved: ReadonlyArray<Pick<ProxyFields, 'protocol' | 'host' | 'port' | 'username'>> = [],
): ProxyImport {
  const empty: ProxyImport = {
    format: null,
    proxies: [],
    skipped: [],
    duplicates: [],
    ignoredColumns: [],
  };
  if (input.length > MAX_IMPORT_CHARS) {
    return { ...empty, error: 'This is too large to be a proxy list (over 1 MB).' };
  }
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  if (!text.trim()) return empty;

  const seen = new Set(saved.map(proxyKey));
  const out: ProxyImport = { ...empty };
  const add = (line: number, name: string, r: RowResult) => {
    if (!r.ok) return out.skipped.push({ line, reason: r.message });
    const key = proxyKey(r.proxy);
    if (seen.has(key)) return out.duplicates.push(line);
    seen.add(key);
    out.proxies.push({ ...r.proxy, line, name: name.trim().slice(0, MAX_NAME) });
  };

  const table = detectTable(text);
  if (table) {
    out.format = table.format;
    const used = new Set(Object.values(table.col).filter((i) => i >= 0));
    out.ignoredColumns = table.headers.filter((h, i) => h && !used.has(i));
    for (const row of table.rows) {
      if (row.cells.every((c) => !c.trim())) continue;
      add(
        row.line,
        table.col.name >= 0 ? (row.cells[table.col.name] ?? '') : '',
        readRow(table, row.cells),
      );
    }
    return out;
  }

  out.format = 'lines';
  text.split(/\r\n|\r|\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const r = parseProxyString(line);
    if (!r.ok && /[,;\t]/.test(line)) {
      out.skipped.push({
        line: i + 1,
        reason: 'Looks like a table row, but the first line is not a header Scrapper knows',
      });
      return;
    }
    add(i + 1, '', r);
  });
  return out;
}
