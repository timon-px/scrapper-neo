import { existsSync, readdirSync, statSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { EngineEvent, JobAssetUpsert } from '@scrapper/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_ELEMENT_SELECTORS,
  DEFAULT_INLINE_KEYWORDS,
  DEFAULT_SRC_KEYWORDS,
  MODULE_SCRIPT_WARNING,
  parseHtml,
} from '../../src';
import { capture, localReferences } from '../helpers/capture';
import { expectGolden } from '../helpers/golden';
import { startHttpProxy, startSocks5Proxy } from '../helpers/proxy';
import { send, type Handler } from '../helpers/server';
import { startSites, type SiteServers } from '../helpers/sites';

const MiB = 1024 * 1024;

/** windows-1251 encoder for Cyrillic А–я and ASCII (enough for the fixture). */
function encode1251(text: string): Buffer {
  const bytes: number[] = [];
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    if (c < 0x80) bytes.push(c);
    else if (c >= 0x410 && c <= 0x44f) bytes.push(c - 0x410 + 0xc0);
    else throw new Error(`unsupported char ${ch}`);
  }
  return Buffer.from(bytes);
}

function trackersPage(): string {
  const metas = DEFAULT_ELEMENT_SELECTORS.map((sel, i) => {
    // Build an element matching each selector.
    const m = /^(\w+)\[([\w-]+)(\^?)="([^"]*)"\]$/.exec(sel)!;
    const [, tag, attr, prefix, value] = m;
    const v = prefix ? `${value}x${i}` : value;
    if (tag === 'meta') return `<meta ${attr}="${v}" content="c${i}">`;
    if (tag === 'link') return `<link ${attr}="${v}" href="/trackers/l${i}">`;
    return `<script ${attr}="${v}">{"a":${i}}</script>`;
  });
  const srcs = DEFAULT_SRC_KEYWORDS.map((k, i) =>
    i % 2
      ? `<script src="/trackers/js/${k}/t.js"></script>`
      : `<iframe src="/trackers/frame/${k}"></iframe>`,
  );
  const inline = DEFAULT_INLINE_KEYWORDS.map((k) => `<script>/* ${k} */ var x = 1;</script>`);
  const caseVariants = ['<script>window.fb.init()</script>', '<script>TRACKEVENT("x")</script>'];
  return `<!doctype html><html><head>${metas.join('')}</head><body><p id="keep">Keep</p>${srcs.join('')}${inline.join('')}${caseVariants.join('')}</body></html>`;
}

const trackerCount =
  DEFAULT_ELEMENT_SELECTORS.length +
  DEFAULT_SRC_KEYWORDS.length +
  DEFAULT_INLINE_KEYWORDS.length +
  2;

function assetsOf(events: EngineEvent[]): Map<string, JobAssetUpsert> {
  const map = new Map<string, JobAssetUpsert>();
  for (const e of events) if (e.type === 'asset') map.set(e.asset.url, e.asset);
  return map;
}

let sites: SiteServers;
const slow: Handler = (_req, res) => {
  const t = setTimeout(() => {
    res.writeHead(200, { 'content-type': 'image/png' });
    res.end('slow');
  }, 5000);
  res.on('close', () => clearTimeout(t));
};

beforeAll(async () => {
  sites = await startSites(
    {
      '/collisions/img/': send('dir', 'image/png'),
      '/big/index.html': send(
        `<!doctype html><html><head><link rel="stylesheet" href="big.css"></head><body><p>${'lorem ipsum '.repeat(
          262_144,
        )}</p><p id="end">END-MARKER</p></body></html>`,
      ),
      '/big/big.css': send(`${'.a{color:red}\n'.repeat(230_000)}.end{color:blue}\n`, 'text/css'),
      '/cp1251/': (_req, res) => {
        res.writeHead(200, { 'content-type': 'text/html' });
        res.end(
          encode1251(
            '<!doctype html><html><head><meta charset="windows-1251"><title>Тест</title></head><body><p id="t">Привет мир</p></body></html>',
          ),
        );
      },
      '/trackers/': send(trackersPage()),
      '/failures/': send(
        `<!doctype html><html><head><link rel="stylesheet" href="broken.css"></head><body>
<img src="a404.png" alt=""><img src="flaky.png" alt=""><img src="slow.png" alt=""><img src="huge.bin" alt="">
</body></html>`,
      ),
      '/failures/broken.css': send('err', 'text/plain', 500),
      '/failures/a404.png': send('nope', 'text/plain', 404),
      '/failures/flaky.png': (_req, res, { hits }) => {
        res.writeHead(hits === 1 ? 503 : 200, { 'content-type': 'image/png' });
        res.end('flaky');
      },
      '/failures/slow.png': slow,
      '/failures/huge.bin': send(Buffer.alloc(2 * MiB, 7), 'application/octet-stream'),
      '/css2': send(
        "@font-face { font-family: X; src: url(/s/x.woff2) format('woff2'); }",
        'text/css; charset=utf-8',
      ),
      '/s/x.woff2': send('woff2', 'font/woff2'),
      '/http-error/': send(
        '<!doctype html><html><body><h1>Not here</h1><img src="/kitchen-sink/img/logo.png" alt=""></body></html>',
        'text/html',
        404,
      ),
      '/non-html/': send('%PDF-1.4', 'application/pdf'),
      '/slow-site/': send(
        `<!doctype html><html><body>${Array.from({ length: 6 }, (_, i) => `<img src="s${i}.png" alt="">`).join('')}</body></html>`,
      ),
      '/slow-site/s0.png': slow,
      '/slow-site/s1.png': slow,
      '/slow-site/s2.png': slow,
      '/slow-site/s3.png': slow,
      '/slow-site/s4.png': slow,
      '/slow-site/s5.png': slow,
    },
    {},
  );
  sites.main.route('/redir/start', (_req, res) => {
    res.writeHead(301, { location: `http://localhost:${sites.cross.port}/redir/r2` });
    res.end();
  });
  sites.cross.route('/redir/r2', (_req, res) => {
    res.writeHead(302, { location: '/redir/final.html' });
    res.end();
  });
  sites.cross.route('/redir/final.html', send('<!doctype html><html><body>Final</body></html>'));
});

afterAll(async () => {
  await sites.close();
});

describe('I-1 kitchen-sink', () => {
  let run: Awaited<ReturnType<typeof capture>>;
  beforeAll(async () => {
    run = await capture(sites.main.url('/kitchen-sink/index.html'));
  });

  it('is partial because one asset is missing', () => {
    expect(run.result.status).toBe('partial');
    expect(run.result.summary.assetsFailed).toBe(1);
  });

  it('names the job folder <host>_<YYYYMMDD-HHmmss>', () => {
    expect(run.dir.replaceAll('\\', '/').split('/').pop()).toBe('127.0.0.1_20261221-143005');
  });

  it('matches the golden tree and files', () => {
    const tree = run.tree();
    expectGolden('kitchen-sink/tree.txt', `${tree.join('\n')}\n`);
    expectGolden('kitchen-sink/index.html', sites.normalize(run.read('index.html')));
    for (const f of tree.filter((p) => p.startsWith('css/'))) {
      expectGolden(`kitchen-sink/${f}`, sites.normalize(run.read(f)));
    }
  });

  it('resolves every local reference to an existing file', () => {
    const html = run.read('index.html');
    for (const ref of localReferences(html)) expect(run.exists(ref), ref).toBe(true);
    for (const f of run.tree().filter((p) => p.startsWith('css/'))) {
      for (const ref of localReferences(run.read(f))) {
        expect(run.exists(join('css', ref)), `${f}: ${ref}`).toBe(true);
      }
    }
  });

  it('keeps the failed asset as an absolute URL', () => {
    expect(run.read('index.html')).toContain(
      `src="${sites.main.url('/kitchen-sink/img/missing.png')}"`,
    );
  });

  it('strips integrity and crossorigin on localised resources', () => {
    const $ = parseHtml(run.read('index.html'));
    expect($('link[rel=stylesheet][integrity], script[integrity]').length).toBe(0);
    expect($('link[rel=stylesheet][crossorigin], script[src][crossorigin]').length).toBe(0);
  });

  it('removes base, normalises charset and warns about module scripts', () => {
    const $ = parseHtml(run.read('index.html'));
    expect($('base').length).toBe(0);
    expect($('head').children().first().toString()).toBe('<meta charset="utf-8">');
    expect(run.result.summary.warnings).toContain(MODULE_SCRIPT_WARNING);
  });

  it('handles the import cycle and downloads shared assets once', () => {
    expect(sites.main.hits('/kitchen-sink/css/a.css')).toBe(1);
    expect(sites.main.hits('/kitchen-sink/img/logo.png')).toBe(1);
    expect(run.read('css/c.css')).toContain("@import url('./a.css')");
  });
});

describe('I-2 trackers', () => {
  it('removes every listed element when on', async () => {
    const run = await capture(sites.main.url('/trackers/'));
    const html = run.read('index.html');
    const $ = parseHtml(html);
    expect($('#keep').length).toBe(1);
    expect($('script').length).toBe(0);
    expect($('iframe').length).toBe(0);
    expect($('meta').length).toBe(1); // only the inserted charset
    expect($('link').length).toBe(0);
    expect(run.result.summary.warnings).toContain(`Removed ${trackerCount} tracker elements`);
  });

  it('removes nothing when off', async () => {
    const run = await capture(sites.main.url('/trackers/'), { stripTrackers: false });
    const $ = parseHtml(run.read('index.html'));
    expect($('script').length).toBe(
      DEFAULT_SRC_KEYWORDS.filter((_, i) => i % 2).length + DEFAULT_INLINE_KEYWORDS.length + 2 + 1,
    );
    expect($('iframe').length).toBe(DEFAULT_SRC_KEYWORDS.filter((_, i) => i % 2 === 0).length);
    expect(run.result.summary.warnings.some((w) => w.startsWith('Removed'))).toBe(false);
  });
});

describe('I-3 big-page', () => {
  it('saves a 3 MB page and stylesheet completely', async () => {
    const run = await capture(sites.main.url('/big/index.html'));
    expect(run.result.status).toBe('succeeded');
    const html = run.read('index.html');
    expect(html.length).toBeGreaterThan(3 * MiB);
    expect(html).toContain('END-MARKER');
    const css = run.read('css/big.css');
    expect(css.length).toBeGreaterThan(3 * MiB);
    expect(css.trimEnd().endsWith('.end{color:blue}')).toBe(true);
  });
});

describe('I-4 cp1251', () => {
  it('writes UTF-8 with a meta charset and the right text', async () => {
    const run = await capture(sites.main.url('/cp1251/'));
    const html = run.read('index.html');
    const $ = parseHtml(html);
    expect($('#t').text()).toBe('Привет мир');
    expect($('title').text()).toBe('Тест');
    expect($('meta[charset]').length).toBe(1);
    expect($('meta[charset]').attr('charset')).toBe('utf-8');
  });
});

describe('I-5 collisions', () => {
  it('produces unique, sanitised names', async () => {
    const run = await capture(sites.main.url('/collisions/index.html'));
    expect(run.tree()).toEqual(
      [
        'assets/LOGO_2.png',
        'assets/_con.png',
        'assets/file.png',
        'assets/logo.png',
        'assets/logo_1.png',
        'assets/pic.png',
        `assets/${'a'.repeat(96)}.png`,
        'assets/we-ird-name-.png',
        'index.html',
      ].sort(),
    );
    const html = run.read('index.html');
    expect(html).toContain('src="./assets/logo.png"');
    expect(html).toContain('src="./assets/logo_1.png"');
    expect(html).toContain('src="./assets/pic.png#x"');
    expect(run.result.status).toBe('succeeded');
  });
});

describe('I-6 failures', () => {
  it('reports each failure and keeps absolute URLs', async () => {
    const run = await capture(
      sites.main.url('/failures/'),
      {},
      { net: { timeoutMs: 500, maxAssetBytes: MiB } },
    );
    expect(run.result.status).toBe('partial');
    const assets = assetsOf(run.events);
    const a = (p: string) => assets.get(sites.main.url(`/failures/${p}`))!;
    expect(a('a404.png')).toMatchObject({ status: 'failed', httpStatus: 404 });
    expect(a('flaky.png')).toMatchObject({ status: 'downloaded', attempts: 2 });
    expect(a('slow.png').status).toBe('failed');
    expect(a('slow.png').error).toContain('timed out');
    expect(a('huge.bin').status).toBe('failed');
    expect(a('huge.bin').error).toContain('larger than');
    expect(a('broken.css')).toMatchObject({
      status: 'failed',
      httpStatus: 500,
      type: 'stylesheet',
    });
    const html = run.read('index.html');
    for (const p of ['a404.png', 'slow.png', 'huge.bin', 'broken.css']) {
      expect(html).toContain(`"${sites.main.url(`/failures/${p}`)}"`);
    }
    expect(html).toContain('src="./assets/flaky.png"');
    expect(run.tree().some((p) => p.endsWith('.part') || p.includes('.scrapper-tmp'))).toBe(false);
  });
});

describe('I-7 google-fonts-like', () => {
  it('saves css2 as css/css2.css with fonts in fonts/', async () => {
    const run = await capture(sites.main.url('/gf/index.html'));
    expect(run.tree()).toEqual(['css/css2.css', 'fonts/x.woff2', 'index.html']);
    expect(run.read('css/css2.css')).toContain("url('../fonts/x.woff2')");
    expect(run.read('index.html')).toContain('href="./css/css2.css"');
  });
});

describe('I-8 redirects', () => {
  it('names the folder after the final host', async () => {
    const run = await capture(sites.main.url('/redir/start'));
    expect(run.result.status).toBe('succeeded');
    expect(run.dir.replaceAll('\\', '/').split('/').pop()).toBe('localhost_20261221-143005');
    expect(run.result.summary.finalUrl).toBe(
      `http://localhost:${sites.cross.port}/redir/final.html`,
    );
  });
});

describe('I-9 http-error', () => {
  it('saves the page, warns and is partial', async () => {
    const run = await capture(sites.main.url('/http-error/'));
    expect(run.result.status).toBe('partial');
    expect(run.result.summary.httpStatus).toBe(404);
    expect(run.result.summary.warnings).toContain(
      'The page returned HTTP 404. The saved copy contains that response.',
    );
    expect(run.read('index.html')).toContain('Not here');
  });
});

describe('I-10 non-html', () => {
  it('fails with UNSUPPORTED and creates no folder', async () => {
    const run = await capture(sites.main.url('/non-html/'));
    expect(run.result.status).toBe('failed');
    expect(run.result.error).toMatchObject({
      code: 'UNSUPPORTED',
      message: 'The address returned application/pdf, not a web page.',
    });
    expect(run.result.outputDir).toBeUndefined();
    expect(readdirSync(run.outputDir)).toEqual([]);
  });
});

describe('I-11 multi-snapshot', () => {
  it('writes one file per snapshot, sharing assets and resolving per page', async () => {
    const o = sites.main.origin;
    const shared = `/spa/shared.png`;
    const run = await capture(
      `${o}/spa/`,
      {},
      {
        documents: [
          {
            ordinal: 0,
            url: `${o}/spa/#/one`,
            html: `<html><body><img src="${shared}" alt=""><img src="a.png" alt=""></body></html>`,
          },
          {
            ordinal: 1,
            url: `${o}/spa/step/2/`,
            html: `<html><body><img src="${shared}" alt=""><img src="b.png" alt=""></body></html>`,
          },
          {
            ordinal: 2,
            url: `${o}/spa/other/3`,
            html: `<html><body><img src="${shared}" alt=""><img src="a.png" alt=""></body></html>`,
          },
        ],
      },
    );
    expect(run.result.status).toBe('succeeded');
    expect(run.tree()).toEqual([
      'assets/a.png',
      'assets/a_1.png',
      'assets/b.png',
      'assets/shared.png',
      'index.html',
      'index_1.html',
      'index_2.html',
    ]);
    expect(sites.main.hits(shared)).toBe(1);
    expect(sites.main.hits('/spa/step/2/b.png')).toBe(1);
    expect(sites.main.hits('/spa/other/a.png')).toBe(1);
    expect(run.read('index_2.html')).toContain('src="./assets/a_1.png"');
  });
});

describe('I-12 computed styles', () => {
  it('inlines readable rules and keeps unreadable stylesheets, localised', async () => {
    const o = sites.main.origin;
    const crossCss = sites.cross.url('/cross/remote.css');
    const run = await capture(
      `${o}/spa/`,
      { computedStyles: true },
      {
        documents: [
          {
            ordinal: 0,
            url: `${o}/spa/`,
            html: `<html><head><link rel="stylesheet" href="local.css"><link rel="stylesheet" href="${crossCss}"><style>.old{}</style></head><body><div class="hide-when-no-script">x</div><p>ok</p></body></html>`,
            styles: '.css-in-js { color: red; }\n.bg { background: url(/spa/bg.png); }\n',
            unreadableStylesheets: [crossCss],
          },
        ],
      },
    );
    const $ = parseHtml(run.read('index.html'));
    expect($('link[rel=stylesheet]').length).toBe(1);
    expect($('link[rel=stylesheet]').attr('href')).toBe('./css/remote.css');
    expect($('style').length).toBe(1);
    expect($('style').text()).toContain('.css-in-js { color: red; }');
    expect($('style').text()).toContain("url('./assets/bg.png')");
    expect($('.hide-when-no-script').length).toBe(0);
    expect(run.exists('css/remote.css')).toBe(true);
    expect(run.exists('assets/remote-bg.png')).toBe(true);
  });
});

describe('I-13 proxy', () => {
  const mapHost = (h: string) => (h === 'site.test' ? '127.0.0.1' : h);

  it('sends every request through an HTTP proxy with auth and the UA', async () => {
    const proxy = await startHttpProxy({ username: 'u', password: 'pw' }, mapHost);
    try {
      const run = await capture(
        `http://site.test:${sites.main.port}/kitchen-sink/index.html`,
        {},
        {
          net: {
            proxy: {
              enabled: true,
              protocol: 'http',
              host: '127.0.0.1',
              port: proxy.port,
              username: 'u',
              password: 'pw',
            },
          },
        },
      );
      expect(run.result.status).toBe('partial');
      const total = (run.result.summary.assetsTotal ?? 0) + 1;
      expect(proxy.records.length).toBeGreaterThanOrEqual(total);
      for (const r of proxy.records) {
        expect(r.userAgent).toBe('ScrapperTest/1.0');
        expect(r.auth).toBe(`Basic ${Buffer.from('u:pw').toString('base64')}`);
      }
    } finally {
      await proxy.close();
    }
  });

  it('sends every request through a SOCKS5 proxy with auth', async () => {
    const proxy = await startSocks5Proxy({ username: 'u', password: 'pw' }, mapHost);
    try {
      const run = await capture(
        `http://site.test:${sites.main.port}/gf/index.html`,
        {},
        {
          net: {
            proxy: {
              enabled: true,
              protocol: 'socks5',
              host: '127.0.0.1',
              port: proxy.port,
              username: 'u',
              password: 'pw',
            },
          },
        },
      );
      // site.test only resolves inside the proxy, so success proves the route.
      expect(run.result.status).toBe('succeeded');
      expect(run.tree()).toEqual(['css/css2.css', 'fonts/x.woff2', 'index.html']);
      expect(proxy.records.every((r) => r.auth === 'u')).toBe(true);
    } finally {
      await proxy.close();
    }
  });
});

describe('I-14 cancellation', () => {
  it('cancels mid-download within 1 s and removes the folder', async () => {
    const ctl = new AbortController();
    let abortedAt = 0;
    const outputDir = await mkdtemp(join(tmpdir(), 'scrapper-cancel-'));
    const run = await capture(
      sites.main.url('/slow-site/'),
      {},
      {
        signal: ctl.signal,
        outputDir,
        onEvent: (e) => {
          if (!abortedAt && e.type === 'progress' && e.stage === 'downloading') {
            setTimeout(() => {
              abortedAt = Date.now();
              ctl.abort();
            }, 50);
          }
        },
      },
    );
    expect(Date.now() - abortedAt).toBeLessThan(1000);
    expect(run.result.status).toBe('cancelled');
    expect(readdirSync(outputDir)).toEqual([]);
  });
});

describe('progress', () => {
  it('is monotonic', async () => {
    const run = await capture(sites.main.url('/kitchen-sink/index.html'));
    const ratios = run.events.flatMap((e) => (e.type === 'progress' ? [e.ratio] : []));
    expect(ratios.length).toBeGreaterThan(5);
    for (let i = 1; i < ratios.length; i++)
      expect(ratios[i]).toBeGreaterThanOrEqual(ratios[i - 1]!);
    expect(ratios.at(-1)).toBe(1);
    expect(existsSync(run.dir) && statSync(run.dir).isDirectory()).toBe(true);
  });
});

describe('stylesheet edge cases', () => {
  it('stops at import depth 10 and keeps the deeper import remote', async () => {
    for (let i = 1; i <= 12; i++) {
      sites.main.route(
        `/deep/s${i}.css`,
        send(`@import "s${i + 1}.css";\n.s${i}{color:red}`, 'text/css'),
      );
    }
    sites.main.route(
      '/deep/',
      send('<html><head><link rel="stylesheet" href="s1.css"></head><body></body></html>'),
    );
    const run = await capture(sites.main.url('/deep/'));
    expect(sites.main.hits('/deep/s10.css')).toBe(1);
    expect(sites.main.hits('/deep/s11.css')).toBe(0);
    expect(run.read('css/s10.css')).toContain(
      `@import "s11.css"`.replace('"s11.css"', `url('${sites.main.url('/deep/s11.css')}')`),
    );
    expect(
      run.result.summary.warnings.some((w) => w.startsWith('Stylesheet import depth over 10')),
    ).toBe(true);
    expect(run.result.summary.assetsSkipped).toBe(1);
    expect(run.result.status).toBe('succeeded');
  });

  it('marks a stylesheet failed on a network error and keeps the link remote', async () => {
    sites.main.route(
      '/neterr/',
      send(
        '<html><head><link rel="stylesheet" href="http://127.0.0.1:1/x.css"></head><body></body></html>',
      ),
    );
    const run = await capture(sites.main.url('/neterr/'), {}, { net: { retries: 0 } });
    expect(run.result.status).toBe('partial');
    expect(run.read('index.html')).toContain('href="http://127.0.0.1:1/x.css"');
    const asset = assetsOf(run.events).get('http://127.0.0.1:1/x.css');
    expect(asset).toMatchObject({ status: 'failed', type: 'stylesheet', attempts: 1 });
  });

  it('accepts a 2xx stylesheet with a non-CSS content type and replaces links', async () => {
    sites.main.route(
      '/odd/',
      send(
        '<html><head><link rel="stylesheet" href="s.php"></head><body><a href="/x" target="_top">x</a></body></html>',
      ),
    );
    sites.main.route('/odd/s.php', send('.a{background:url(i.png)}', 'text/html'));
    const run = await capture(sites.main.url('/odd/'), {
      replaceLinks: true,
      linkPlaceholder: '{offer}',
    });
    expect(run.tree()).toEqual(['assets/i.png', 'css/s.php.css', 'index.html']);
    expect(run.read('index.html')).toContain('<a href="{offer}">x</a>');
  });
});
