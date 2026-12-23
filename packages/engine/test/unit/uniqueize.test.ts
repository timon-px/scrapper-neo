import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { UniqueizeOptions } from '@scrapper/contracts';
import * as fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  HOMOGLYPH_PAIRS,
  OUR_CLASS_RE,
  PathRewriter,
  isRenameable,
  jitterStyle,
  modifyDocument,
  parseHtml,
  planOutputs,
  protectPhp,
  replaceOrAddClass,
  restorePhp,
  seededRng,
  serializeHtml,
  shiftColor,
  siteConfig,
  stripDirSuffix,
  stripFileSuffix,
  swapHomoglyphs,
  uniqueName,
  type RuleContext,
} from '../../src';
import { cloneHtml, openHtml, saveHtml } from '../../src/uniqueize/text';

const DEFAULTS = UniqueizeOptions.parse({});
const config = siteConfig(DEFAULTS.advanced, DEFAULTS.transforms);
const ctx = (over: Partial<RuleContext> = {}, seed = 1): RuleContext => ({
  rng: seededRng(seed),
  randomAttrProbability: 0.3,
  colorJitter: false,
  homoglyphs: false,
  ...over,
});
const OUR_ATTR = /^data-(coz|moz|loz|taz|kaz)$/;
const ourAttrs = (el: unknown) =>
  Object.keys((el as { attribs: Record<string, string> }).attribs).filter((a) => OUR_ATTR.test(a));

function modify(html: string, over: Partial<RuleContext> = {}, seed = 1) {
  const $ = parseHtml(html);
  modifyDocument($, ctx(over, seed));
  return { $, html: serializeHtml($) };
}

describe('RNG (UNQ-RNG)', () => {
  it('is deterministic with a seed and respects ranges', () => {
    const a = seededRng(7);
    const b = seededRng(7);
    expect(a.digits(10)).toBe(b.digits(10));
    const r = seededRng(3);
    for (let i = 0; i < 1000; i++) {
      const n = r.int(1, 3);
      expect(n === 1 || n === 2).toBe(true);
    }
    expect(r.digits(10)).toMatch(/^\d{10}$/);
    expect(r.chars(12, 'abc')).toMatch(/^[abc]{12}$/);
    expect(() => r.pick([])).toThrow();
  });
});

describe('markup rules (§4.1, acceptance 3)', () => {
  const page =
    '<!DOCTYPE html><html><head><title>T</title></head><body>\n  <div class="a b"><p>Hi <b>there</b></p><span></span><img src="x.png"><br></div>\n  <div><nav class="menu"><a href="#">l</a></nav></div>\n  <section class=" "><h1>T</h1></section>\n</body></html>';

  it('gives every leaf element exactly one of our data attributes', () => {
    const { $ } = modify(page);
    for (const sel of ['b', 'span', 'img', 'br', 'a', 'h1']) {
      expect(ourAttrs($(sel)[0]), sel).toHaveLength(1);
    }
    // <p> has a child element: only rule 2 may mark it, never twice.
    expect(ourAttrs($('p')[0]).length).toBeLessThanOrEqual(1);
  });

  it('adds one class to containers that have one; class-less and blank ones get none', () => {
    const { $ } = modify(page);
    const classes = ($('div').first().attr('class') ?? '').split(' ');
    expect(classes.filter((c) => OUR_CLASS_RE.test(c))).toHaveLength(1);
    expect(classes.filter((c) => c === 'a' || c === 'b')).toEqual(['a', 'b']);
    expect($('div').eq(1).attr('class')).toBeUndefined();
    expect($('section').attr('class')).toBe(' ');
    expect(($('nav').attr('class') ?? '').split(' ')).toHaveLength(2);
  });

  it('never marks a div by chance and marks other tags at the configured rate', () => {
    const many = `<body>${'<div><p><i>x</i></p></div>'.repeat(400)}</body>`;
    const { $ } = modify(many, { randomAttrProbability: 0.3 }, 9);
    expect(
      $('div')
        .toArray()
        .every((d) => ourAttrs(d).length === 0),
    ).toBe(true);
    const marked = $('p')
      .toArray()
      .filter((p) => ourAttrs(p).length === 1).length;
    expect(marked / 400).toBeGreaterThan(0.2);
    expect(marked / 400).toBeLessThan(0.4);
    const none = modify(many, { randomAttrProbability: 0 }, 9).$;
    expect(
      none('p')
        .toArray()
        .every((p) => ourAttrs(p).length === 0),
    ).toBe(true);
  });

  it('appends 1–3 marked scripts at the end of body and keeps the formatting', () => {
    const { $, html } = modify(page);
    const ours = $('body > script')
      .toArray()
      .filter((s) => ourAttrs(s).length === 1);
    expect(ours.length).toBeGreaterThanOrEqual(1);
    expect(ours.length).toBeLessThanOrEqual(3);
    expect($('body').children().last()[0]).toBe(ours.at(-1));
    expect(html).toContain('<body>\n  <div class=');
    expect(html).toContain('</div>\n  <div>');
  });

  it('does not pile up markers when run again', () => {
    let html = page;
    for (let seed = 1; seed <= 4; seed++) html = modify(html, {}, seed).html;
    const $ = parseHtml(html);
    for (const el of $('body *').toArray()) {
      expect(ourAttrs(el).length).toBeLessThanOrEqual(1);
      const cls = ($(el).attr('class') ?? '').split(/\s+/);
      expect(cls.filter((c) => OUR_CLASS_RE.test(c)).length).toBeLessThanOrEqual(1);
    }
    const scripts = $('script')
      .toArray()
      .filter((s) => ourAttrs(s).length === 1);
    expect(scripts.length).toBeGreaterThanOrEqual(1);
    expect(scripts.length).toBeLessThanOrEqual(3);
  });

  it('skips script, style and noscript themselves', () => {
    const { $ } = modify(
      '<body><script>var a</script><style>.a{}</style><noscript><p>n</p></noscript></body>',
    );
    expect(ourAttrs($('style')[0])).toHaveLength(0);
    expect(ourAttrs($('noscript')[0])).toHaveLength(0);
    expect(ourAttrs($('script').first()[0])).toHaveLength(0);
  });

  it('inserts our class at any position among the existing ones', () => {
    const seen = new Set<number>();
    for (let seed = 1; seed < 60; seed++) {
      const el = { attribs: { class: 'a b kaz-001' } };
      replaceOrAddClass(el as never, seededRng(seed));
      const parts = el.attribs.class.split(' ');
      expect(parts).toHaveLength(3);
      seen.add(parts.findIndex((c) => OUR_CLASS_RE.test(c)));
    }
    expect([...seen].sort()).toEqual([0, 1, 2]);
  });
});

describe('kept options: colour micro-shift and look-alike characters', () => {
  it('shifts colours in style attributes only when switched on', () => {
    const src = '<body><p style="color: red">x</p></body>';
    expect(modify(src).$('p').attr('style')).toBe('color: red');
    expect(modify(src, { colorJitter: true }).$('p').attr('style')).toMatch(
      /^color: #ff0[12]0[12]$/,
    );
  });

  it('swaps look-alikes in visible text, never in scripts or styles', () => {
    const { $ } = modify('<body><p>Cat</p><style>.Cat{}</style></body>', { homoglyphs: true });
    expect($('p').text()).toBe(swapHomoglyphs('Cat'));
    expect($('style').html()).toBe('.Cat{}');
    expect(
      $('script')
        .toArray()
        .every((s) => !/[а-я]/i.test($(s).html() ?? '')),
    ).toBe(true);
  });

  it('changes only colours, keeping order, URLs and duplicates', () => {
    const style = 'color: red; background: url(https://x.test/a.png) no-repeat; color: blue';
    const out = jitterStyle(style, seededRng(5))!;
    const m =
      /^color: (#[0-9a-f]{6}); background: url\(https:\/\/x\.test\/a\.png\) no-repeat; color: (#[0-9a-f]{6})$/.exec(
        out,
      );
    expect(['#ff0101', '#ff0202']).toContain(m![1]);
    expect(['#0101ff', '#0202ff']).toContain(m![2]);
    expect(jitterStyle('margin: 0;   padding:1px', seededRng(1))).toBeNull();
    expect(jitterStyle('color: transparent; border-color: inherit', seededRng(1))).toBeNull();
  });

  it('handles colour functions, alpha and clamping', () => {
    expect(shiftColor('rgb( 1 , 2 , 3 )', 2)).toBe('#030405');
    expect(shiftColor('#FFFFFF', 1)).toBe('#ffffff');
    expect(shiftColor('rgba(0, 0, 0, 0.5)', 1)).toBe('#01010180');
    expect(shiftColor('hsl(120deg 100% 25% / 0.5)', 1)).toBe('#01810180');
    expect(shiftColor('not-a-colour', 1)).toBeNull();
  });

  it('maps the homoglyph table both ways, as an involution', () => {
    for (const [cyr, lat] of HOMOGLYPH_PAIRS) {
      expect(swapHomoglyphs(lat)).toBe(cyr);
      expect(swapHomoglyphs(cyr)).toBe(lat);
    }
    fc.assert(
      fc.property(fc.string({ unit: 'grapheme' }), (s) => swapHomoglyphs(swapHomoglyphs(s)) === s),
    );
  });
});

describe('PHP protection', () => {
  const php = `<?php $a = 1; ?>\n<html><head><title><?php echo $t; ?></title><?php include 'x.php'; ?></head>\n<body class="<?= $c ?>"><p>Hi <?php echo $n ?></p><a href="<?= $u ?>">x</a>\n<?php // unterminated`;

  it('round-trips byte-identically and survives parsing', () => {
    const p = protectPhp(php);
    expect(p.text).not.toContain('<?');
    expect(restorePhp(p.text, p.blocks)).toEqual({ text: php, missing: 0 });
    const out = restorePhp(serializeHtml(parseHtml(p.text)), p.blocks);
    expect(out.missing).toBe(0);
    for (const b of p.blocks) expect(out.text).toContain(b);
  });

  it('copies a parsed page (PHP included) that writes back the same and changes on its own', () => {
    const doc = openHtml(Buffer.from(php), () => undefined);
    const copy = cloneHtml(doc);
    expect(Buffer.from(saveHtml(copy, () => undefined)).toString()).toBe(
      Buffer.from(saveHtml(doc, () => undefined)).toString(),
    );
    copy.$('p').attr('data-x', '1');
    expect(doc.$('p').attr('data-x')).toBeUndefined();
  });

  it('leaves <?xml declarations alone and reports unknown tokens', () => {
    expect(protectPhp('<?xml version="1.0"?><p>x</p>').blocks).toHaveLength(0);
    expect(restorePhp('<!--scrapper-php:7-->', ['<?php a ?>']).missing).toBe(1);
  });
});

describe('names (§5.2)', () => {
  it('strips only our suffix', () => {
    expect(stripDirSuffix('images-moz-456')).toBe('images');
    expect(stripDirSuffix('images-456')).toBe('images-456');
    expect(stripFileSuffix('logo-coz-123.png')).toBe('logo.png');
    expect(stripFileSuffix('logo-coz-12.png')).toBe('logo-coz-12.png');
    expect(stripFileSuffix('.htaccess')).toBe('.htaccess');
    expect(stripFileSuffix('README')).toBe('README');
  });

  it('renames allowlisted media only, never pages, styles, scripts or dotfiles', () => {
    const r = (p: string) => isRenameable(p, config);
    expect(r('img/logo.png')).toBe(true);
    expect(r('fonts/a.WOFF2')).toBe(true);
    for (const p of [
      'index.html',
      'a.css',
      'a.js',
      'x.php',
      '.htaccess',
      'img/.png',
      'a.',
      'LICENSE',
    ]) {
      expect(r(p), p).toBe(false);
    }
    expect(r('favicon.ico')).toBe(false);
    expect(r('img/FAVICON.ICO')).toBe(false);
    expect(r('img/other.ico')).toBe(true);
  });

  it('normalizes the settings', () => {
    const c = siteConfig(
      {
        excludedFolders: [' /send/ ', 'a\\b', ''],
        randomAttrProbability: 0.5,
        renameFileExtensions: ['.PNG', ' jpg '],
        keepFilenames: ['Logo.PNG'],
      },
      DEFAULTS.transforms,
    );
    expect(c.excludedFolders).toEqual(['send', 'a/b']);
    expect([...c.renameFileExtensions]).toEqual(['png', 'jpg']);
    expect([...c.keepFilenames]).toEqual(['logo.png']);
  });

  it('turns file renaming off with an empty extension list', () => {
    const c = siteConfig({ ...DEFAULTS.advanced, renameFileExtensions: [] }, DEFAULTS.transforms);
    const rw = new PathRewriter(['img/logo.png', 'index.html'], c, seededRng(1));
    expect(rw.fileRename.size).toBe(0);
    expect(rw.dirRename.get('img')).toMatch(/^img-(coz|moz|loz|taz|kaz)-\d{3}$/);
  });
});

describe('rewriteReference (§5.5)', () => {
  const entries = [
    'index.html',
    'css/style.css',
    'img/logo.png',
    'img/icons/a.svg',
    'js/app.js',
    'send/form.php',
    'send/img/x.png',
    'favicon.ico',
  ];
  const rw = new PathRewriter(entries, config, seededRng(3));
  const img = rw.dirRename.get('img')!;
  const logo = rw.fileRename.get('img/logo.png')!;

  it('rewrites only renamed segment names, keeping the shape', () => {
    expect(rw.rewriteReference('img/logo.png', '')).toBe(`${img}/${logo}`);
    expect(rw.rewriteReference('./img/logo.png?v=2#x', '')).toBe(`./${img}/${logo}?v=2#x`);
    expect(rw.rewriteReference('/img/logo.png', 'css')).toBe(`/${img}/${logo}`);
    expect(rw.rewriteReference('../img/logo.png', 'css')).toBe(`../${img}/${logo}`);
    expect(rw.rewriteReference('img/', '')).toBe(`${img}/`);
    expect(rw.rewriteReference('img//logo.png', '')).toBe(`${img}//${logo}`);
    expect(rw.rewriteReference('img/icons/a.svg', '')).toMatch(
      new RegExp(`^${img}/icons-[a-z]{3}-\\d{3}/a-[a-z]{3}-\\d{3}\\.svg$`),
    );
  });

  it('leaves external, special and out-of-site references alone', () => {
    for (const ref of [
      'https://cdn.test/x.png',
      '//cdn.test/x.png',
      'data:image/png;base64,AAA',
      'mailto:a@b.c',
      'tel:+1',
      'javascript:void(0)',
      '#anchor',
      '../../outside.png',
      '../outside.png',
      'width=device-width, initial-scale=1',
      '0; url=img/logo.png',
      '',
      'img\\logo.png',
    ]) {
      expect(rw.rewriteReference(ref, ''), ref).toBe(ref);
    }
  });

  it('keeps references into excluded folders and unknown paths', () => {
    expect(rw.rewriteReference('send/form.php', '')).toBe('send/form.php');
    expect(rw.rewriteReference('send/img/x.png', '')).toBe('send/img/x.png');
    expect(rw.rewriteReference('nope/x.png', '')).toBe('nope/x.png');
    expect(rw.rewriteReference('favicon.ico', '')).toBe('favicon.ico');
    expect(rw.rewriteReference('css/style.css', '')).toBe(`${rw.dirRename.get('css')}/style.css`);
  });

  it('follows percent-encoded names', () => {
    const r = new PathRewriter(['index.html', 'my img/a b.png'], config, seededRng(4));
    expect(r.rewriteReference('my%20img/a%20b.png', '')).toBe(
      `${encodeURIComponent(r.dirRename.get('my img')!)}/${encodeURIComponent(r.fileRename.get('my img/a b.png')!)}`,
    );
  });

  it('rewrites srcset candidates and leaves unchanged or data: sets byte-identical', () => {
    expect(rw.rewriteSrcset('img/logo.png 1x,img/logo.png  2x', '')).toBe(
      `${img}/${logo} 1x, ${img}/${logo}  2x`,
    );
    expect(rw.rewriteSrcset('a.png 1x,b.png 2x', '')).toBe('a.png 1x,b.png 2x');
    expect(rw.rewriteSrcset('data:image/png;base64,AA 1x, img/logo.png 2x', '')).toBe(
      'data:image/png;base64,AA 1x, img/logo.png 2x',
    );
  });

  it('rewrites CSS url() in all forms and @import, never data:', () => {
    const css =
      'a{background:url(\'../img/logo.png\')} b{background:url( ../img/logo.png )} c{background:url(data:image/png;base64,AA)} @import "../css/style.css";';
    expect(rw.rewriteCss(css, 'css')).toBe(
      `a{background:url('../${img}/${logo}')} b{background:url(../${img}/${logo})} c{background:url(data:image/png;base64,AA)} @import "../${rw.dirRename.get('css')}/style.css";`,
    );
    expect(rw.rewriteCss('a{b:url("$&")}', '')).toBe('a{b:url("$&")}');
  });

  it('repairs stale names and refuses to guess between two candidates', () => {
    const healed = new PathRewriter(['index.html', 'img/logo-coz-123.png'], config, seededRng(5));
    const real = healed.fileRename.get('img/logo-coz-123.png')!;
    expect(real).toMatch(/^logo-[a-z]{3}-\d{3}\.png$/);
    const dir = healed.dirRename.get('img')!;
    expect(healed.rewriteReference('img/logo.png', '')).toBe(`${dir}/${real}`);
    expect(healed.rewriteReference('img/logo-taz-999.png', '')).toBe(`${dir}/${real}`);
    const ambiguous = new PathRewriter(
      ['index.html', 'img/logo-coz-111.png', 'img/logo-moz-222.png'],
      config,
      seededRng(5),
    );
    expect(ambiguous.rewriteReference('img/logo.png', '')).toBe(
      `${ambiguous.dirRename.get('img')}/logo.png`,
    );
  });

  it('renames entries segment by segment and keeps directory slashes', () => {
    expect(rw.renameEntry('img/logo.png')).toBe(`${img}/${logo}`);
    expect(rw.renameEntry('img/')).toBe(`${img}/`);
    expect(rw.renameEntry('send/img/x.png')).toBe('send/img/x.png');
    expect(rw.renameEntry('index.html')).toBe('index.html');
  });
});

describe('output names', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'scrapper-unq-names-'));
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it('adds -unique to folders and archives, never strips it, and uses a chosen name', () => {
    expect(uniqueName('/x/landing', 'folder')).toBe('landing-unique');
    expect(uniqueName('/x/offer.zip', 'zip')).toBe('offer-unique.zip');
    expect(uniqueName('/x/offer.ZIP', 'zip', 3)).toBe('offer-unique-3.ZIP');
    // A result processed again keeps its whole name, so it never lands on another result.
    expect(uniqueName('/x/landing-unique', 'folder')).toBe('landing-unique-unique');
    expect(uniqueName('/x/landing-unique-2', 'folder')).toBe('landing-unique-2-unique');
    expect(uniqueName('/x/site.v2', 'folder')).toBe('site.v2-unique');
    expect(uniqueName('/x/landing', 'folder', 1, 'spring')).toBe('spring');
    expect(uniqueName('/x/offer.zip', 'zip', 2, 'promo')).toBe('promo-2.zip');
  });

  it('claims chosen names first and refuses one that a site or another result has', async () => {
    const out = join(dir, 'chosen');
    await mkdir(join(out, 'taken'), { recursive: true });
    const plan = await planOutputs(
      [
        { path: join(dir, 'x'), kind: 'folder' },
        { path: join(dir, 'y'), kind: 'folder', name: 'x-unique' },
        { path: join(dir, 'z'), kind: 'folder', name: 'taken' },
        { path: join(out, 'site'), kind: 'folder' },
        { path: join(dir, 'w'), kind: 'folder', name: 'site' },
      ],
      out,
      'suffix',
    );
    expect(plan).toEqual([
      { path: join(out, 'x-unique-2') },
      { path: join(out, 'x-unique') },
      { path: join(out, 'taken-2') },
      { path: join(out, 'site-unique') },
      { path: join(out, 'site'), error: '“site” is a site in this job; choose another name' },
    ]);
    const dup = await planOutputs(
      [
        { path: join(dir, 'p'), kind: 'zip', name: 'same' },
        { path: join(dir, 'q'), kind: 'zip', name: 'same' },
      ],
      out,
      'overwrite',
    );
    expect(dup[1]).toEqual({
      path: join(out, 'same'),
      error: 'Another site in this job is also saved as “same”',
    });
  });

  it('never picks a source, a folder holding a source, or a taken name', async () => {
    const out = join(dir, 'out');
    await mkdir(join(out, 'b-unique'), { recursive: true });
    await writeFile(join(out, 'c-unique.zip'), '');
    const plan = await planOutputs(
      [
        { path: join(dir, 'a'), kind: 'folder' },
        { path: join(out, 'a-unique'), kind: 'folder' },
        { path: join(dir, 'other', 'a'), kind: 'folder' },
        { path: join(dir, 'b'), kind: 'folder' },
        { path: join(dir, 'c.zip'), kind: 'zip' },
      ],
      out,
      'suffix',
    );
    expect(plan.map((p) => p.path)).toEqual([
      join(out, 'a-unique-2'),
      join(out, 'a-unique-unique'),
      join(out, 'a-unique-3'),
      join(out, 'b-unique-2'),
      join(out, 'c-unique-2.zip'),
    ]);
    const replace = await planOutputs([{ path: join(dir, 'b'), kind: 'folder' }], out, 'overwrite');
    expect(replace).toEqual([{ path: join(out, 'b-unique') }]);
  });
});
