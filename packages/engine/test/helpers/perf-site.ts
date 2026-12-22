// PART 10 §6 `kitchen-sink-200`: one page with 200 assets (~25 MB) served through a shared
// bandwidth limit (default 50 Mbit/s), like a real connection.
import type { ServerResponse } from 'node:http';
import { startFixtureServer, type FixtureServer, type Handler } from './server';

export const PERF_ASSETS = { images: 150, stylesheets: 10, fonts: 20, scripts: 20 } as const;
const SIZES = { image: 135_000, font: 150_000, script: 60_000, stylesheet: 100_000 };
export const PERF_ASSET_COUNT =
  PERF_ASSETS.images + PERF_ASSETS.stylesheets + PERF_ASSETS.fonts + PERF_ASSETS.scripts;

/** Deterministic filler (xorshift) so the bytes do not compress and do not repeat. */
function filler(size: number, seed: number, header: number[] = []): Buffer {
  const b = Buffer.alloc(size);
  let x = seed * 2654435761 || 1;
  for (let i = 0; i < size; i++) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    b[i] = x & 0xff;
  }
  Buffer.from(header).copy(b);
  return b;
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const WOFF2 = [0x77, 0x4f, 0x46, 0x32];

function stylesheet(n: number): Buffer {
  const fonts = [2 * n, 2 * n + 1]
    .map((f) => `@font-face{font-family:f${f};src:url(/fonts/f${f}.woff2) format("woff2")}`)
    .join('\n');
  let rules = '';
  for (let i = 0; rules.length < SIZES.stylesheet; i++) {
    rules += `.c${n}-${i}{margin:${i % 13}px;padding:${i % 7}px;color:#${(i * 2654435761).toString(16).slice(-6).padStart(6, '0')}}\n`;
  }
  return Buffer.from(`${fonts}\n${rules}`);
}

function page(): string {
  const links = Array.from(
    { length: PERF_ASSETS.stylesheets },
    (_, i) => `<link rel="stylesheet" href="/css/s${i}.css">`,
  ).join('\n');
  const scripts = Array.from(
    { length: PERF_ASSETS.scripts },
    (_, i) => `<script src="/js/j${i}.js" defer></script>`,
  ).join('\n');
  const images = Array.from(
    { length: PERF_ASSETS.images },
    (_, i) =>
      `<figure><img src="/img/i${i}.png" alt="Image ${i}"><figcaption>Item ${i}</figcaption></figure>`,
  ).join('\n');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Kitchen sink 200</title>
${links}
${scripts}</head><body><h1>Kitchen sink 200</h1>
${images}</body></html>`;
}

/** Writes a body at no more than the shared rate; all responses share one "line". */
function throttled(bytesPerSecond: number) {
  let nextFree = 0;
  const CHUNK = 16 * 1024;
  return (res: ServerResponse, body: Buffer, contentType: string) => {
    res.writeHead(200, { 'content-type': contentType, 'content-length': body.length });
    let offset = 0;
    const sendNext = () => {
      if (offset >= body.length) {
        res.end();
        return;
      }
      const chunk = body.subarray(offset, offset + CHUNK);
      offset += chunk.length;
      const now = performance.now();
      const start = Math.max(now, nextFree);
      nextFree = start + (chunk.length / bytesPerSecond) * 1000;
      setTimeout(() => {
        if (res.destroyed) return;
        res.write(chunk);
        sendNext();
      }, start - now);
    };
    sendNext();
  };
}

export interface PerfSite extends FixtureServer {
  /** Total bytes of all assets and the page. */
  totalBytes: number;
}

export async function startPerfSite(megabitsPerSecond = 50): Promise<PerfSite> {
  const send = throttled((megabitsPerSecond * 1_000_000) / 8);
  const files = new Map<string, { body: Buffer; type: string }>();
  files.set('/kitchen-sink-200', { body: Buffer.from(page()), type: 'text/html; charset=utf-8' });
  for (let i = 0; i < PERF_ASSETS.images; i++)
    files.set(`/img/i${i}.png`, { body: filler(SIZES.image, i + 1, PNG), type: 'image/png' });
  for (let i = 0; i < PERF_ASSETS.fonts; i++)
    files.set(`/fonts/f${i}.woff2`, {
      body: filler(SIZES.font, 1000 + i, WOFF2),
      type: 'font/woff2',
    });
  for (let i = 0; i < PERF_ASSETS.scripts; i++)
    files.set(`/js/j${i}.js`, {
      body: Buffer.from(`/* ${i} */\n` + `var v${i}=${'1+'.repeat(SIZES.script / 2 - 8)}1;`),
      type: 'text/javascript',
    });
  for (let i = 0; i < PERF_ASSETS.stylesheets; i++)
    files.set(`/css/s${i}.css`, { body: stylesheet(i), type: 'text/css' });

  const handler: Handler = (req, res, ctx) => {
    const f = files.get(ctx.url.pathname);
    if (!f) {
      res.writeHead(404).end();
      return;
    }
    send(res, f.body, f.type);
  };
  const server = await startFixtureServer({}, handler);
  const totalBytes = [...files.values()].reduce((n, f) => n + f.body.length, 0);
  return Object.assign(server, { totalBytes });
}
