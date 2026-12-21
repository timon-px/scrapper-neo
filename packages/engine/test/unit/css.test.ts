import { describe, expect, it } from 'vitest';
import {
  ProgressTracker,
  classifyAsset,
  discoverCss,
  parseCss,
  parseImportParams,
  parseStyleAttr,
  rewriteCssRefs,
  stringifyStyleAttr,
  typeFromMime,
} from '../../src';

const BASE = 'https://s.test/css/main.css';

describe('css discovery', () => {
  it('finds @import in all forms and keeps the remaining params', () => {
    expect(parseImportParams('"a.css"')).toEqual({ raw: 'a.css', rest: '' });
    expect(parseImportParams("url('b.css') screen and (min-width: 1px)")).toEqual({
      raw: 'b.css',
      rest: 'screen and (min-width: 1px)',
    });
    expect(parseImportParams('url(c.css) supports(display: grid) layer(x)')).toEqual({
      raw: 'c.css',
      rest: 'supports(display: grid) layer(x)',
    });
  });

  it('finds url() and image-set strings, skipping data: and #fragments', () => {
    const root = parseCss(`
      @import "imp.css";
      a { background: URL(a.png), url("b.png"), url( 'c.png' ); }
      b { background: url(data:image/png;base64,AA); filter: url(#f); }
      c { background-image: image-set('d.png' 1x, url(e.png) 2x); }
      @font-face { src: url(f.woff2) format('woff2'); }`);
    const refs = discoverCss(root, BASE);
    expect(
      refs.map((r) => [
        r.kind,
        r.absUrl.replace('https://s.test/css/', ''),
        r.kind === 'css-url' ? (r.typeHint ?? '') : 'stylesheet',
      ]),
    ).toEqual([
      ['css-import', 'imp.css', 'stylesheet'],
      ['css-url', 'a.png', ''],
      ['css-url', 'b.png', ''],
      ['css-url', 'c.png', ''],
      ['css-url', 'd.png', ''],
      ['css-url', 'e.png', ''],
      ['css-url', 'f.woff2', 'font'],
    ]);
  });

  it('rewrites only changed declarations and preserves raws', () => {
    const src = `/* c */\n.a  {  color : red ; background:url(a.png) no-repeat !important }\n.b{margin:0}`;
    const root = parseCss(src);
    const refs = discoverCss(root, BASE);
    rewriteCssRefs(refs, () => '../assets/a.png');
    expect(root.toString()).toBe(
      `/* c */\n.a  {  color : red ; background:url('../assets/a.png') no-repeat !important }\n.b{margin:0}`,
    );
  });

  it('leaves CSS byte-identical when nothing changes', () => {
    const src = '.a{background:url(a.png)}';
    const root = parseCss(src);
    expect(rewriteCssRefs(discoverCss(root, BASE), () => null)).toBe(false);
    expect(root.toString()).toBe(src);
  });

  it('rewrites @import with preserved params', () => {
    const root = parseCss('@import url("x.css") print;');
    rewriteCssRefs(discoverCss(root, BASE), () => './x.css');
    expect(root.toString()).toBe("@import url('./x.css') print;");
  });

  it('round-trips style attributes', () => {
    const root = parseStyleAttr("color: red; background: url('a.png')");
    rewriteCssRefs(discoverCss(root, 'https://s.test/'), () => './assets/a.png');
    expect(stringifyStyleAttr(root)).toBe("color: red; background: url('./assets/a.png')");
  });

  it('tolerates broken CSS', () => {
    expect(() => parseCss('a { color: red; background: url(x.png')).not.toThrow();
  });
});

describe('asset classification (SCR-ASSET-2)', () => {
  it('applies the precedence order', () => {
    expect(
      classifyAsset({ typeHint: 'font', contentType: 'image/png', url: 'https://x/a.png' }),
    ).toBe('font');
    expect(
      classifyAsset({ typeHint: 'image', contentType: 'text/css', url: 'https://x/a.png' }),
    ).toBe('stylesheet');
    expect(classifyAsset({ contentType: 'application/octet-stream', url: 'https://x/a.mp4' })).toBe(
      'video',
    );
    expect(classifyAsset({ url: 'https://x/blob', magicMime: 'image/webp' })).toBe('image');
    expect(classifyAsset({ typeHint: 'audio', url: 'https://x/stream' })).toBe('audio');
    expect(classifyAsset({ url: 'https://x/thing' })).toBe('asset');
  });

  it('maps MIME types', () => {
    expect(typeFromMime('application/x-javascript')).toBe('script');
    expect(typeFromMime('text/ecmascript')).toBe('script');
    expect(typeFromMime('application/font-woff')).toBe('font');
    expect(typeFromMime('application/x-font-ttf')).toBe('font');
    expect(typeFromMime('application/vnd.ms-fontobject')).toBe('font');
    expect(typeFromMime('font/woff2')).toBe('font');
    expect(typeFromMime('text/plain')).toBeUndefined();
  });
});

describe('progress tracker (JOB-3)', () => {
  it('maps stages to ranges and never decreases', () => {
    const ratios: number[] = [];
    const p = new ProgressTracker((e) => {
      if (e.type === 'progress') ratios.push(e.ratio);
    });
    p.update('fetching', 1);
    p.update('downloading', 0.5);
    p.update('discovering', 0); // going back in stage does not lower the ratio
    p.update('saving', 1);
    expect(ratios[0]).toBeCloseTo(0.1);
    expect(ratios[1]).toBeCloseTo(0.55);
    expect(ratios[2]).toBeCloseTo(0.55);
    expect(ratios[3]).toBe(1);
  });
});
