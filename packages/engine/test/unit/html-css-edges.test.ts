// Edge cases of HTML and CSS discovery, decoding and rewriting that the main suites do not reach.
import { describe, expect, it } from 'vitest';
import {
  AssetRegistry,
  EngineError,
  applyComputedStyles,
  applyFilters,
  decodeCss,
  decodeHtml,
  discoverCss,
  discoverHtml,
  isValidSelector,
  loadStylesheets,
  normalizeCharsetMeta,
  parseCss,
  parseHtml,
  parseImportParams,
  parseSrcset,
  parseStyleAttr,
  prescanMetaCharset,
  rewriteCssRefs,
  rewriteHtml,
  serializeHtml,
  stringifyStyleAttr,
  type AssetEntry,
  type LoaderContext,
  type NetClient,
} from '../../src';

const enc = (s: string) => new TextEncoder().encode(s);

describe('charset edge cases', () => {
  it('honours UTF-16 byte-order marks in HTML and CSS', () => {
    const le = Uint8Array.from([0xff, 0xfe, 0x41, 0x00, 0x42, 0x00]);
    const be = Uint8Array.from([0xfe, 0xff, 0x00, 0x41, 0x00, 0x42]);
    expect(decodeHtml(le)).toMatchObject({ text: 'AB', encoding: 'utf-16le', source: 'bom' });
    expect(decodeHtml(be)).toMatchObject({ text: 'AB', encoding: 'utf-16be', source: 'bom' });
    const utf8 = Uint8Array.from([0xef, 0xbb, 0xbf, ...enc('a{}')]);
    expect(decodeCss(utf8)).toMatchObject({ text: 'a{}', encoding: 'utf-8', source: 'bom' });
  });

  it('reads http-equiv content in single quotes or unquoted', () => {
    expect(
      prescanMetaCharset(
        enc(`<meta http-equiv='Content-Type' content='text/html; charset=koi8-r'>`),
      ),
    ).toBe('koi8-r');
    expect(
      prescanMetaCharset(enc('<meta http-equiv=content-type content=text/html;charset=gbk>')),
    ).toBe('gbk');
    expect(prescanMetaCharset(enc('<meta http-equiv="refresh" content="5">'))).toBeUndefined();
  });

  it('treats a meta UTF-16 or x-user-defined declaration per the HTML spec', () => {
    expect(decodeHtml(enc('<meta charset="utf-16"><p>x'))).toMatchObject({
      encoding: 'utf-8',
      source: 'meta',
    });
    expect(decodeHtml(enc('<meta charset="x-user-defined"><p>x'))).toMatchObject({
      encoding: 'windows-1252',
      source: 'meta',
    });
  });

  it('decodes CSS by @charset and warns about unknown labels', () => {
    expect(decodeCss(enc('@charset "windows-1251";a{}'))).toMatchObject({
      encoding: 'windows-1251',
      source: 'css-charset',
    });
    expect(decodeCss(enc('a{}'), 'text/css; charset=nope-9')).toMatchObject({
      encoding: 'utf-8',
      warning: 'Unknown encoding nope-9; decoded as UTF-8',
    });
  });
});

describe('style attribute serialisation fallbacks', () => {
  it('falls back to the declarations or the text', () => {
    expect(stringifyStyleAttr(parseCss('a{color:red;margin:0}'))).toBe('color:red;margin:0');
    expect(stringifyStyleAttr(parseCss('@media print{}'))).toBe('@media print{}');
    expect(stringifyStyleAttr(parseCss(''))).toBe('');
    expect(stringifyStyleAttr(parseStyleAttr('color:red'))).toBe('color:red');
  });
});

describe('CSS discovery edge cases', () => {
  const BASE = 'https://s.test/css/a.css';

  it('ignores @import preludes without a usable URL', () => {
    expect(parseImportParams('')).toBeNull();
    expect(parseImportParams('   ')).toBeNull();
    expect(parseImportParams('foo')).toBeNull();
    expect(parseImportParams('url()')).toBeNull();
    expect(parseImportParams(`url( 'b.css' ) print`)).toEqual({ raw: 'b.css', rest: 'print' });
    const refs = discoverCss(
      parseCss('@import ;@import url();@import "javascript:x";a{background:url()}'),
      BASE,
    );
    expect(refs).toEqual([]);
  });

  it('skips references that do not resolve and tags fonts', () => {
    const refs = discoverCss(
      parseCss(
        '@font-face{src:url(f.woff2)}a{background:url("data:image/png;base64,AA") , url(#frag), url(b.png)}',
      ),
      BASE,
    );
    expect(refs.map((r) => [r.absUrl, r.kind === 'css-url' ? r.typeHint : 'import'])).toEqual([
      ['https://s.test/css/f.woff2', 'font'],
      ['https://s.test/css/b.png', undefined],
    ]);
  });

  it('adds a space after @import when the original had none', () => {
    const root = parseCss('@import"x.css";');
    const refs = discoverCss(root, BASE);
    expect(rewriteCssRefs(refs, () => './x.css')).toBe(true);
    expect(root.toString()).toBe(`@import url('./x.css');`);
    // Unchanged when the target returns null.
    expect(rewriteCssRefs(discoverCss(parseCss('@import "y.css";'), BASE), () => null)).toBe(false);
  });
});

describe('stylesheet loader edge cases', () => {
  function ctx(fetchBuffer: NetClient['fetchBuffer'], extra: Partial<LoaderContext> = {}) {
    const warnings: string[] = [];
    const logs: string[] = [];
    const registry = new AssetRegistry();
    const c: LoaderContext = {
      net: { fetchBuffer } as NetClient,
      registry,
      log: (_l, m) => logs.push(m),
      warn: (m) => warnings.push(m),
      ...extra,
    };
    return { c, registry, warnings, logs };
  }
  const sheet = (registry: AssetRegistry, url = 'https://s.test/a.css'): AssetEntry =>
    registry.register(url, 'stylesheet', 0, 'https://s.test/');

  it('records a thrown non-engine error with at least one attempt', async () => {
    const { c, registry, logs } = ctx(() => Promise.reject('boom'));
    const e = sheet(registry);
    await loadStylesheets([e], c);
    expect(e).toMatchObject({ status: 'failed', error: 'boom', attempts: 1 });
    expect(logs).toContain('Stylesheet failed: https://s.test/a.css (boom)');
  });

  it('takes the attempt count from an engine error', async () => {
    const { c, registry } = ctx(() =>
      Promise.reject(new EngineError('NETWORK_ERROR', 'down', { attempts: 3 })),
    );
    const e = sheet(registry);
    await loadStylesheets([e], c);
    expect(e).toMatchObject({ status: 'failed', error: 'down', attempts: 3 });
  });

  it('rethrows cancellation', async () => {
    const { c, registry } = ctx(() => Promise.reject(new EngineError('CANCELLED', 'stop')));
    await expect(loadStylesheets([sheet(registry)], c)).rejects.toMatchObject({
      code: 'CANCELLED',
    });
  });

  it('passes the signal, reports decoding warnings and follows imports', async () => {
    const signal = new AbortController().signal;
    const seen: unknown[] = [];
    const { c, registry, warnings } = ctx(
      (url, opts) => {
        seen.push(opts?.signal);
        const body = url.endsWith('a.css') ? '@import "b.css";' : 'b{}';
        return Promise.resolve({
          status: 200,
          body: Buffer.from(body),
          finalUrl: url,
          attempts: 1,
          contentType: 'text/css; charset=nope-9',
          headers: {},
        } as unknown as Awaited<ReturnType<NetClient['fetchBuffer']>>);
      },
      { signal },
    );
    await loadStylesheets([sheet(registry)], c);
    expect(seen).toEqual([signal, signal]);
    expect(warnings).toContain('Unknown encoding nope-9; decoded as UTF-8');
    expect(registry.get('https://s.test/b.css')).toMatchObject({ status: 'downloaded', depth: 1 });
  });
});

describe('HTML discovery edge cases', () => {
  const BASE = 'https://s.test/p/';
  const hints = (html: string) =>
    discoverHtml(parseHtml(html), BASE).map((r) =>
      r.kind === 'html-attr' ? `${r.el.name}:${r.attr}:${String(r.typeHint)}` : r.kind,
    );

  it('derives type hints from the element and its parent', () => {
    expect(
      hints(`<input type="image" src="a.png"><input src="b.png"><video src="v.mp4"></video>
        <audio src="a.mp3"></audio><video><source src="v.webm"></video>
        <audio><source src="a.ogg"></audio><picture><source src="p.png"></picture>
        <embed src="e.swf"><link href="x.css">`),
    ).toEqual([
      'input:src:image',
      'input:src:undefined',
      'video:src:video',
      'audio:src:audio',
      'source:src:video',
      'source:src:audio',
      'source:src:image',
      'embed:src:undefined',
    ]);
  });

  it('collects media links and meta URLs with hints from the extension', () => {
    expect(
      hints(`<link rel="preload" href="/f.woff2"><link rel="preload" href="/v.mp4">
        <link rel="preload" href="/a.mp3"><link rel="alternate" href="/feed.xml">
        <meta property="og:image" content="/og.png"><meta name="x" content="hello world">
        <meta name="y" content="pic.jpg"><meta name="z">`),
    ).toEqual([
      'link:href:font',
      'link:href:video',
      'link:href:audio',
      'meta:content:image',
      'meta:content:image',
    ]);
  });

  it('skips lazy attributes on scripts and iframes, and unresolvable srcsets', () => {
    expect(
      hints(`<script data-src="s.js"></script><iframe data-lazy-src="f.html"></iframe>
        <img srcset="javascript:x 1x"><div style="color:red"></div><div style="background:url()"></div>`),
    ).toEqual([]);
  });

  it('removes non-content-type http-equiv metas only when they declare a charset', () => {
    const $ = parseHtml('<head><meta http-equiv="refresh" content="5"><meta http-equiv></head>');
    normalizeCharsetMeta($);
    expect(serializeHtml($)).toContain('<meta charset="utf-8"><meta http-equiv="refresh"');
  });

  it('computed styles keep non-stylesheet links', () => {
    const $ = parseHtml(
      '<head><link rel="icon" href="/i.png"><link rel="stylesheet" href="/a.css"></head>',
    );
    applyComputedStyles($, 'a{}', [], BASE);
    expect($('link').length).toBe(1);
    expect($('link').attr('rel')).toBe('icon');
  });

  it('source filters ignore unresolvable sources', () => {
    const $ = parseHtml('<script src=""></script><iframe src="javascript:void(0)"></iframe>');
    const out = applyFilters(
      $,
      { elementSelectors: [], srcKeywords: ['zzz'], inlineKeywords: [] },
      BASE,
    );
    expect(out.removed).toBe(0);
  });
});

describe('srcset and rewrite edge cases', () => {
  it('parses descriptors with parentheses and trailing separators', () => {
    expect(parseSrcset('a.png (x y) 1x, b.png 2x , ,')).toEqual([
      { url: 'a.png', descriptor: '(x y) 1x' },
      { url: 'b.png', descriptor: '2x' },
    ]);
    // A URL is a run of non-whitespace, so it may contain commas (HTML spec).
    expect(parseSrcset('a.png,b.png 2x')).toEqual([{ url: 'a.png,b.png', descriptor: '2x' }]);
  });

  it('leaves unregistered and already-absolute remote references untouched', () => {
    const $ = parseHtml(
      `<img src="https://cdn.test/x.png" srcset="https://cdn.test/x.png 1x, javascript:y 2x">
       <div style="background:url(https://cdn.test/x.png)"></div><style>a{background:url(https://cdn.test/x.png)}</style>`,
    );
    const refs = discoverHtml($, 'https://s.test/');
    const before = serializeHtml($);
    const out = rewriteHtml($, refs, new AssetRegistry());
    expect(out).toEqual({ localised: 0, remote: 4, moduleScripts: 0 });
    expect(serializeHtml($)).toBe(before);
  });

  it('counts localised module scripts', () => {
    const $ = parseHtml('<script type=" Module " src="m.js" integrity="x"></script>');
    const refs = discoverHtml($, 'https://s.test/');
    const registry = new AssetRegistry();
    Object.assign(registry.register('https://s.test/m.js', 'script', 0, 'https://s.test/'), {
      status: 'downloaded',
      folder: 'js',
      name: 'm.js',
    });
    expect(rewriteHtml($, refs, registry).moduleScripts).toBe(1);
    expect(serializeHtml($)).toContain('<script type=" Module " src="./js/m.js"></script>');
  });
});

describe('selector validation (FLT-EDIT)', () => {
  it('accepts valid selectors and rejects broken ones', () => {
    const $ = parseHtml('<p></p>');
    expect(isValidSelector($, 'meta[name="description"]')).toBe(true);
    expect(isValidSelector($, 'not a [valid selector')).toBe(false);
  });
});
