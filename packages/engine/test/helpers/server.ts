import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export type Handler = (
  req: IncomingMessage,
  res: ServerResponse,
  ctx: RouteContext,
) => void | Promise<void>;

export interface RouteContext {
  /** How many times this path was requested so far (1-based). */
  hits: number;
  url: URL;
}

export interface RecordedRequest {
  method: string;
  path: string;
  headers: IncomingMessage['headers'];
  remotePort: number | undefined;
}

export interface FixtureServer {
  server: Server;
  port: number;
  origin: string;
  url(path: string): string;
  requests: RecordedRequest[];
  hits(path: string): number;
  /** Highest number of requests in flight at once. */
  maxInFlight(): number;
  route(path: string, handler: Handler): void;
  close(): Promise<void>;
}

/** A local HTTP server for tests; routes are matched on pathname (query ignored) or full path. */
export async function startFixtureServer(
  routes: Record<string, Handler> = {},
  fallback?: Handler,
): Promise<FixtureServer> {
  const table = new Map(Object.entries(routes));
  const counts = new Map<string, number>();
  const requests: RecordedRequest[] = [];
  let inFlight = 0;
  let maxInFlight = 0;

  const server = createServer((req, res) => {
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    res.on('close', () => inFlight--);
    const url = new URL(req.url ?? '/', 'http://localhost');
    const full = url.pathname + url.search;
    requests.push({
      method: req.method ?? 'GET',
      path: full,
      headers: req.headers,
      remotePort: req.socket.remotePort,
    });
    const key = table.has(full) ? full : url.pathname;
    const hits = (counts.get(key) ?? 0) + 1;
    counts.set(key, hits);
    const handler = table.get(key) ?? fallback;
    if (!handler) {
      res.statusCode = 404;
      res.setHeader('content-type', 'text/plain');
      res.end('not found');
      return;
    }
    Promise.resolve(handler(req, res, { hits, url })).catch((e: unknown) => {
      res.statusCode = 500;
      res.end(String(e));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const origin = `http://127.0.0.1:${port}`;

  return {
    server,
    port,
    origin,
    url: (path) => `${origin}${path}`,
    requests,
    hits: (path) => counts.get(path) ?? 0,
    maxInFlight: () => maxInFlight,
    route: (path, handler) => {
      table.set(path, handler);
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

export const send =
  (
    body: string | Buffer,
    type = 'text/html; charset=utf-8',
    status = 200,
    headers: Record<string, string> = {},
  ): Handler =>
  (_req, res) => {
    res.writeHead(status, { 'content-type': type, ...headers });
    res.end(body);
  };
