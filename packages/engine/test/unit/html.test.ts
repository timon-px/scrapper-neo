import { describe, expect, it } from 'vitest';
import {
  AssetRegistry,
  applyComputedStyles,
  applyFilters,
  canonicalEncoding,
  charsetFromContentType,
  decodeCss,
  decodeHtml,
  discoverHtml,
  effectiveBaseUrl,
  normalizeCharsetMeta,
  parseHtml,
  parseSrcset,
  prescanMetaCharset,
  removeBase,
  replaceLinks,
  rewriteHtml,
  serializeHtml,
  serializeSrcset,
} from '../../src';

describe('srcset (HTML spec parsing)', () => {
  it('parses candidates with descriptors', () => {
    expect(parseSrcset('a.png 1x, b.png 2x')).toEqual([
      { url: 'a.png', descriptor: '1x' },
      { url: 'b.png', descriptor: '2x' },
    ]);
    expect(parseSrcset('  small.jpg 320w,large.jpg   640w ')).toEqual([
      { url: 'small.jpg', descriptor: '320w' },
      { url: 'large.jpg', descriptor: '640w' },
    ]);
  });

  it('keeps commas inside URLs', () => {
    expect(parseSrcset('https://x.test/img,w_100/a.png 1x, b.png 2x')).toEqual([
      { url: 'https://x.test/img,w_100/a.png', descriptor: '1x' },
      { url: 'b.png', descriptor: '2x' },
    ]);
  });

  it('handles URLs without descriptors and trailing commas', () => {
    expect(parseSrcset('a.png, b.png')).toEqual([
      { url: 'a.png', descriptor: '' },
      { url: 'b.png', descriptor: '' },
    ]);
    expect(parseSrcset('a.png,')).toEqual([{ url: 'a.png', descriptor: '' }]);
  });

  it('serialises back', () => {
    expect(serializeSrcset(parseSrcset('a.png 1x,b.png'))).toBe('a.png 1x, b.png');
  });
});

describe('charset decoding', () => {
  const cp1251 = Buffer.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]); // Привет

  it('prefers the BOM', () => {
    const bytes = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('héllo')]);
    expect(decodeHtml(bytes, 'text/html; charset=windows-1251')).toMatchObject({
      text: 'héllo',
      source: 'bom',
    });
  });

  it('uses the Content-Type charset, then the meta prescan', () => {
    expect(decodeHtml(cp1251, 'text/html; charset=windows-1251').text).toBe('Привет');
    const doc = Buffer.concat([Buffer.from('<meta charset="windows-1251">'), cp1251]);
    expect(decodeHtml(doc, 'text/html')).toMatchObject({
      source: 'meta',
      encoding: 'windows-1251',
    });
    const equiv = Buffer.from(
      '<meta http-equiv="Content-Type" content="text/html; charset=koi8-r">',
    );
    expect(prescanMetaCharset(equiv)).toBe('koi8-r');
  });

  it('falls back to UTF-8 with a warning for unknown labels', () => {
    const r = decodeHtml(Buffer.from('ok'), 'text/html; charset=bogus-enc');
    expect(r).toMatchObject({
      text: 'ok',
      encoding: 'utf-8',
      warning: 'Unknown encoding bogus-enc; decoded as UTF-8',
    });
  });

  it('decodes CSS with @charset', () => {
    const css = Buffer.concat([
      Buffer.from('@charset "windows-1251";\n.a{content:"'),
      cp1251,
      Buffer.from('"}'),
    ]);
    expect(decodeCss(css).text).toContain('Привет');
  });

  it('helpers', () => {
    expect(charsetFromContentType('text/html; charset="UTF-8"')).toBe('UTF-8');
    expect(charsetFromContentType('text/html')).toBeUndefined();
    expect(canonicalEncoding('latin1')).toBe('windows-1252');
    expect(canonicalEncoding('nope')).toBeNull();
  });
});

describe('filters (FLT-1…3)', () => {
  const filters = {
    elementSelectors: ['meta[name="description"]', 'not a [valid selector'],
    srcKeywords: ['tracker.test'],
    inlineKeywords: ['myTracker('],
  };

  it('removes matching elements case-insensitively and warns about bad selectors', () => {
    const $ = parseHtml(`<html><head><meta name="description" content="d"></head><body>
      <script src="https://TRACKER.test/x.js"></script><iframe src="/frame?ref=tracker.test"></iframe>
      <script>MYTRACKER('x')</script><script>keep()</script></body></html>`);
    const out = applyFilters($, filters, 'https://site.test/');
    expect(out.removed).toBe(4);
    expect(out.warnings).toContain('Invalid filter selector: not a [valid selector');
    expect(out.warnings).toContain('Removed 4 tracker elements');
    expect(out.logs).toContain('Removed tracker: meta[name="description"]');
    expect($('script').length).toBe(1);
  });
});

describe('discovery and rewriting', () => {
  it('uses <base> for resolution', () => {
    const $ = parseHtml(
      '<html><head><base href="https://cdn.test/static/"></head><body><img src="a.png"></body></html>',
    );
    const base = effectiveBaseUrl($, 'https://site.test/page');
    expect(base).toBe('https://cdn.test/static/');
    const refs = discoverHtml($, base);
    expect(refs).toHaveLength(1);
    expect(refs[0]).toMatchObject({
      kind: 'html-attr',
      absUrl: 'https://cdn.test/static/a.png',
      typeHint: 'image',
    });
  });

  it('classifies source elements by parent and skips iframes and data URIs', () => {
    const $ = parseHtml(`<video><source src="v.mp4"></video><audio><source src="a.mp3"></audio>
      <picture><source src="p.webp"></picture><iframe src="f.html"></iframe><img src="data:image/png;base64,AA">`);
    const hints = discoverHtml($, 'https://s.test/').map((r) =>
      r.kind === 'html-attr' ? r.typeHint : null,
    );
    expect(hints).toEqual(['video', 'audio', 'image']);
  });

  it('registers link/meta URLs only for media extensions (H7)', () => {
    const $ = parseHtml(`<link rel="icon" href="/fav.ico"><link rel="preload" href="/app.js">
      <meta property="x" content="/img/a.png"><meta name="viewport" content="width=device-width">`);
    const urls = discoverHtml($, 'https://s.test/').map((r) =>
      r.kind === 'html-attr' ? r.absUrl : '',
    );
    expect(urls).toEqual(['https://s.test/fav.ico', 'https://s.test/img/a.png']);
  });

  it('rewrites to local paths and keeps failed references absolute', () => {
    const $ = parseHtml(
      '<link rel="stylesheet" href="s.css" integrity="x" crossorigin><img src="ok.png" srcset="ok.png 1x, bad.png 2x"><div style="background:url(ok.png)"></div>',
    );
    const refs = discoverHtml($, 'https://s.test/');
    const registry = new AssetRegistry();
    for (const u of ['https://s.test/s.css', 'https://s.test/ok.png', 'https://s.test/bad.png']) {
      registry.register(u, undefined, 0, 'https://s.test/');
    }
    Object.assign(registry.get('https://s.test/s.css')!, {
      status: 'downloaded',
      folder: 'css',
      name: 's.css',
    });
    Object.assign(registry.get('https://s.test/ok.png')!, {
      status: 'downloaded',
      folder: 'assets',
      name: 'ok.png',
    });
    Object.assign(registry.get('https://s.test/bad.png')!, { status: 'failed' });
    rewriteHtml($, refs, registry);
    const html = serializeHtml($);
    expect(html).toContain('<link rel="stylesheet" href="./css/s.css">');
    expect(html).toContain('srcset="./assets/ok.png 1x, https://s.test/bad.png 2x"');
    expect(html).toContain(`style="background:url('./assets/ok.png')"`);
  });
});

describe('post-processing (SCR-POST)', () => {
  it('removes base, replaces links and normalises the charset', () => {
    const $ =
      parseHtml(`<!DOCTYPE html><html><head><title>t</title><base href="/x/"><meta http-equiv="Content-Type" content="text/html; charset=windows-1251"><meta charset="cp1251"></head>
      <body><a href="/a" target="_blank">a</a><a>no href</a></body></html>`);
    removeBase($);
    expect(replaceLinks($, '{offer}')).toBe(1);
    normalizeCharsetMeta($);
    const html = serializeHtml($);
    expect(html.startsWith('<!DOCTYPE html><html><head><meta charset="utf-8"><title>')).toBe(true);
    expect(html).not.toContain('<base');
    expect(html).not.toContain('http-equiv');
    expect(html).toContain('<a href="{offer}">a</a>');
  });

  it('does not add a doctype when there was none', () => {
    expect(serializeHtml(parseHtml('<p>x</p>')).startsWith('<html>')).toBe(true);
  });
});

describe('computed styles (CAP-6)', () => {
  it('keeps only unreadable stylesheet links and appends the rules', () => {
    const $ = parseHtml(
      `<head><link rel="stylesheet" href="/a.css"><link rel="stylesheet" href="https://cdn.test/b.css"><style>.x{}</style></head><body><p class="hide-when-no-script">n</p></body>`,
    );
    applyComputedStyles($, '.y{color:red}', ['https://cdn.test/b.css'], 'https://s.test/');
    expect($('link').length).toBe(1);
    expect($('link').attr('href')).toBe('https://cdn.test/b.css');
    expect($('style').text()).toBe('.y{color:red}');
    expect($('.hide-when-no-script').length).toBe(0);
  });
});
