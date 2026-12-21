import { createServer as createHttpServer, request as httpRequest, type Server } from 'node:http';
import { connect, createServer as createNetServer, type AddressInfo, type Socket } from 'node:net';

export interface ProxyRecord {
  kind: 'forward' | 'connect' | 'socks5';
  target: string;
  userAgent?: string;
  auth?: string;
}

export interface ProxyFixture {
  port: number;
  records: ProxyRecord[];
  close(): Promise<void>;
}

function closeServer(server: Server | ReturnType<typeof createNetServer>, sockets: Set<Socket>) {
  return new Promise<void>((resolve) => {
    for (const s of sockets) s.destroy();
    server.close(() => resolve());
  });
}

/**
 * HTTP proxy fixture: forwards absolute-form requests and tunnels CONNECT.
 * When `credentials` is set, requires `Proxy-Authorization: Basic …`.
 */
export async function startHttpProxy(
  credentials?: { username: string; password: string },
  mapHost: (host: string) => string = (h) => h,
): Promise<ProxyFixture> {
  const records: ProxyRecord[] = [];
  const sockets = new Set<Socket>();
  const expected = credentials
    ? `Basic ${Buffer.from(`${credentials.username}:${credentials.password}`).toString('base64')}`
    : undefined;

  const server = createHttpServer((req, res) => {
    const auth = req.headers['proxy-authorization'];
    records.push({
      kind: 'forward',
      target: req.url ?? '',
      userAgent: req.headers['user-agent'],
      ...(auth ? { auth } : {}),
    });
    if (expected && auth !== expected) {
      res.writeHead(407, { 'proxy-authenticate': 'Basic realm="fixture"' });
      res.end();
      return;
    }
    const target = new URL(req.url ?? '');
    const headers = { ...req.headers };
    delete headers['proxy-authorization'];
    const upstream = httpRequest(
      {
        host: mapHost(target.hostname),
        port: target.port,
        path: target.pathname + target.search,
        method: req.method,
        headers,
      },
      (up) => {
        res.writeHead(up.statusCode ?? 502, up.headers);
        up.pipe(res);
      },
    );
    upstream.on('error', () => {
      res.writeHead(502);
      res.end();
    });
    req.pipe(upstream);
  });

  server.on('connect', (req, clientSocket: Socket, head) => {
    sockets.add(clientSocket);
    const auth = req.headers['proxy-authorization'];
    records.push({
      kind: 'connect',
      target: req.url ?? '',
      userAgent: req.headers['user-agent'],
      ...(auth ? { auth } : {}),
    });
    if (expected && auth !== expected) {
      clientSocket.end('HTTP/1.1 407 Proxy Authentication Required\r\n\r\n');
      return;
    }
    const [host, port] = (req.url ?? '').split(':');
    const upstream = connect(Number(port), mapHost(host ?? ''), () => {
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      upstream.write(head);
      upstream.pipe(clientSocket);
      clientSocket.pipe(upstream);
    });
    sockets.add(upstream);
    upstream.on('error', () => clientSocket.destroy());
    clientSocket.on('error', () => upstream.destroy());
  });
  server.on('connection', (s: Socket) => {
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: (server.address() as AddressInfo).port,
    records,
    close: () => closeServer(server, sockets),
  };
}

/** Minimal SOCKS5 server (CONNECT only) with optional username/password auth (RFC 1929). */
export async function startSocks5Proxy(
  credentials?: { username: string; password: string },
  mapHost: (host: string) => string = (h) => h,
): Promise<ProxyFixture> {
  const records: ProxyRecord[] = [];
  const sockets = new Set<Socket>();

  const server = createNetServer((client) => {
    sockets.add(client);
    client.on('close', () => sockets.delete(client));
    client.on('error', () => undefined);
    let stage: 'greeting' | 'auth' | 'request' | 'piping' = 'greeting';
    let buffer = Buffer.alloc(0);
    let authUser: string | undefined;

    client.on('data', function onData(chunk: Buffer) {
      if (stage === 'piping') return;
      buffer = Buffer.concat([buffer, chunk]);

      if (stage === 'greeting') {
        if (buffer.length < 2) return;
        const n = buffer[1]!;
        if (buffer.length < 2 + n) return;
        const methods = [...buffer.subarray(2, 2 + n)];
        buffer = buffer.subarray(2 + n);
        if (credentials) {
          if (!methods.includes(0x02)) return void client.end(Buffer.from([0x05, 0xff]));
          client.write(Buffer.from([0x05, 0x02]));
          stage = 'auth';
        } else {
          client.write(Buffer.from([0x05, 0x00]));
          stage = 'request';
        }
      }

      if (stage === 'auth') {
        if (buffer.length < 2) return;
        const ulen = buffer[1]!;
        if (buffer.length < 3 + ulen) return;
        const plen = buffer[2 + ulen]!;
        if (buffer.length < 3 + ulen + plen) return;
        const user = buffer.subarray(2, 2 + ulen).toString();
        const pass = buffer.subarray(3 + ulen, 3 + ulen + plen).toString();
        buffer = buffer.subarray(3 + ulen + plen);
        if (user !== credentials!.username || pass !== credentials!.password) {
          return void client.end(Buffer.from([0x01, 0x01]));
        }
        authUser = user;
        client.write(Buffer.from([0x01, 0x00]));
        stage = 'request';
      }

      if (stage === 'request') {
        if (buffer.length < 5) return;
        const atyp = buffer[3]!;
        let host: string;
        let offset: number;
        if (atyp === 0x01) {
          if (buffer.length < 10) return;
          host = [...buffer.subarray(4, 8)].join('.');
          offset = 8;
        } else if (atyp === 0x03) {
          const len = buffer[4]!;
          if (buffer.length < 7 + len) return;
          host = buffer.subarray(5, 5 + len).toString();
          offset = 5 + len;
        } else {
          return void client.end(Buffer.from([0x05, 0x08, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
        }
        const port = buffer.readUInt16BE(offset);
        const rest = buffer.subarray(offset + 2);
        stage = 'piping';
        records.push({
          kind: 'socks5',
          target: `${host}:${port}`,
          ...(authUser ? { auth: authUser } : {}),
        });
        const upstream = connect(port, mapHost(host), () => {
          client.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
          if (rest.length) upstream.write(rest);
          upstream.pipe(client);
          client.pipe(upstream);
        });
        sockets.add(upstream);
        upstream.on('error', () => client.destroy());
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: (server.address() as AddressInfo).port,
    records,
    close: () => closeServer(server, sockets),
  };
}
