import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TransformFlags } from '@scrapper/contracts';
import * as fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ALPHABET,
  HOMOGLYPH_PAIRS,
  MAX_BATCH_ENTRIES,
  PREFIXES,
  SALT_CLASS_RE,
  batchEntries,
  isAllowedEndpoint,
  jitterStyle,
  parseHtml,
  planOutputs,
  protectPhp,
  restorePhp,
  seededRng,
  serializeHtml,
  setVersionParam,
  shiftColor,
  swapHomoglyphs,
  transformDocument,
  uniqueName,
  validateHtmlFiles,
} from '../../src';

const ALL_OFF: TransformFlags = {
  ogMeta: false,
  dataAttr: false,
  imgAlt: false,
  cacheBust: false,
  colorJitter: false,
  classSalt: false,
  hiddenDivs: false,
  consoleMarker: false,
  replaceLinks: false,
  homoglyphs: false,
  textRewrite: false,
};
const only = (f: Partial<TransformFlags>): TransformFlags => ({ ...ALL_OFF, ...f });

async function run(html: string, flags: TransformFlags, seed = 1) {
  const $ = parseHtml(html);
  const r = await transformDocument($, { flags, linkPlaceholder: '{offer}', rng: seededRng(seed) });
  return { $, html: serializeHtml($), R: r.R };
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
    expect(r.chars(12, ALPHABET)).toMatch(/^[A-Za-z0-9]{12}$/);
    expect(() => r.pick([])).toThrow();
  });
});

describe('T1 ogMeta', () => {
  it('sets content = R only for the listed properties', async () => {
    const { $, R } = await run(
      '<meta property="og:title" content="t"><meta property="og:site_name" content="s"><meta property="og:image">',
      only({ ogMeta: true }),
    );
    expect($('meta[property="og:title"]').attr('content')).toBe(R);
    expect($('meta[property="og:site_name"]').attr('content')).toBe('s');
    expect($('meta[property="og:image"]').attr('content')).toBeUndefined();
  });
});

describe('T2 dataAttr', () => {
  it('adds one data attribute = R except on excluded tags, replacing older ones', async () => {
    const { $, R } = await run(
      '<html><head><meta name="a"><link rel="x"></head><body><div data-updated="1" data-changed="2">x</div><img src="a"></body></html>',
      only({ dataAttr: true }),
    );
    const div = $('div')[0]!;
    const attrs = Object.keys(
      (div as unknown as { attribs: Record<string, string> }).attribs,
    ).filter((a) => /^data-(changed|modified|updated)$/.test(a));
    expect(attrs).toHaveLength(1);
    expect($('div').attr(attrs[0]!)).toBe(R);
    for (const sel of ['html', 'head', 'body', 'meta', 'link', 'img']) {
      expect($(sel).is('[data-changed],[data-modified],[data-updated]')).toBe(false);
    }
  });
});

describe('T3 imgAlt', () => {
  it('sets alt = R on every image, adding it when absent', async () => {
    const { $, R } = await run('<img src="a" alt="x"><img src="b">', only({ imgAlt: true }));
    expect(
      $('img')
        .map((_, e) => $(e).attr('alt'))
        .get(),
    ).toEqual([R, R]);
  });
});

describe('T4 cacheBust', () => {
  it('sets v=R without disturbing other parameters (AC 3)', () => {
    expect(setVersionParam('a.css?x=1', 'R')).toBe('a.css?x=1&v=R');
    expect(setVersionParam('a.css?v=1&x=2', 'R')).toBe('a.css?v=R&x=2');
    expect(setVersionParam('a.css', 'R')).toBe('a.css?v=R');
    expect(setVersionParam('a.css?', 'R')).toBe('a.css?v=R');
    expect(setVersionParam('https://c.test/b.css?v=old#frag', 'R')).toBe(
      'https://c.test/b.css?v=R#frag',
    );
    expect(setVersionParam('//c.test/x.js', 'R')).toBe('//c.test/x.js?v=R');
  });

  it('targets stylesheet links with .css and scripts', async () => {
    const { $, R } = await run(
      `<link rel="stylesheet" href="a.css"><link rel="Alternate Stylesheet" href="b.css"><link rel="stylesheet" href="/css2?family=X">
       <link rel="preload" href="p.css"><script src="s.js"></script><script data-rocket-src="r.js"></script><script>inline()</script>`,
      only({ cacheBust: true }),
    );
    const hrefs = $('link')
      .map((_, e) => $(e).attr('href'))
      .get();
    expect(hrefs).toEqual([`a.css?v=${R}`, `b.css?v=${R}`, '/css2?family=X', 'p.css']);
    expect($('script[src]').attr('src')).toBe(`s.js?v=${R}`);
    expect($('script[data-rocket-src]').attr('data-rocket-src')).toBe(`r.js?v=${R}`);
  });
});

describe('T5 colorJitter', () => {
  it('changes only colours, keeping order, URLs and duplicates (AC 2)', () => {
    const style = 'color: red; background: url(https://x.test/a.png) no-repeat; color: blue';
    const out = jitterStyle(style, seededRng(5))!;
    const m =
      /^color: (#[0-9a-f]{6}); background: url\(https:\/\/x\.test\/a\.png\) no-repeat; color: (#[0-9a-f]{6})$/.exec(
        out,
      );
    expect(m).not.toBeNull();
    expect(['#ff0101', '#ff0202']).toContain(m![1]);
    expect(['#0101ff', '#0202ff']).toContain(m![2]);
  });

  it('keeps !important and leaves colour-free styles byte-identical', () => {
    expect(jitterStyle('color: green !important; padding: 2px', seededRng(1))).toMatch(
      /^color: #0([12])8(?:\1)0\1 !important; padding: 2px$/,
    );
    expect(jitterStyle('margin: 0;   padding:1px', seededRng(1))).toBeNull();
    expect(
      jitterStyle(
        'color: transparent; background: currentColor; border-color: inherit',
        seededRng(1),
      ),
    ).toBeNull();
  });

  it('handles colour functions, alpha and clamping', () => {
    expect(shiftColor('rgb( 1 , 2 , 3 )', 2)).toBe('#030405');
    expect(shiftColor('#FFFFFF', 1)).toBe('#ffffff');
    expect(shiftColor('rgba(0, 0, 0, 0.5)', 1)).toBe('#01010180');
    expect(shiftColor('hsl(120deg 100% 25% / 0.5)', 1)).toBe('#01810180');
    expect(shiftColor('not-a-colour', 1)).toBeNull();
  });

  it('does not touch data: URIs or values inside url()', () => {
    const out = jitterStyle(
      'background: url(data:image/png;base64,iVBORw0KGgo=) red',
      seededRng(2),
    )!;
    expect(out.startsWith('background: url(data:image/png;base64,iVBORw0KGgo=) #ff0')).toBe(true);
  });
});

describe('T9 replaceLinks', () => {
  it('sets the placeholder and removes target', async () => {
    const { html } = await run(
      '<a href="https://x" target="_blank">x</a><a name="n">n</a>',
      only({ replaceLinks: true }),
    );
    expect(html).toContain('<a href="{offer}">x</a>');
    expect(html).toContain('<a name="n">n</a>');
  });
});

describe('T6 classSalt', () => {
  it('removes old salts, keeps look-alikes and adds one salt', async () => {
    expect(SALT_CLASS_RE.test('moz-abc')).toBe(true);
    expect(SALT_CLASS_RE.test('mozilla-x')).toBe(false);
    const { $ } = await run(
      '<div class="a moz-old mozilla-x">x</div><p class="">y</p><span>z</span>',
      only({ classSalt: true }),
    );
    const cls = ($('div').attr('class') ?? '').split(' ');
    expect(cls.slice(0, 2)).toEqual(['a', 'mozilla-x']);
    expect(cls).toHaveLength(3);
    expect(PREFIXES.some((p) => cls[2]!.startsWith(p))).toBe(true);
    expect(cls[2]).toMatch(/^(coz|moz|loz|taz|kaz)-[A-Za-z0-9]{12}$/);
    expect($('p').attr('class')).toMatch(/^(coz|moz|loz|taz|kaz)-\w{12}$/);
    expect($('span').attr('class')).toBeUndefined();
  });
});

describe('T7 hiddenDivs and T8 consoleMarker', () => {
  it('appends 1–4 hidden divs and one marker script', async () => {
    const counts = new Set<number>();
    for (let seed = 0; seed < 60; seed++) {
      const { $ } = await run(
        '<html><body><p>x</p></body></html>',
        only({ hiddenDivs: true, consoleMarker: true }),
        seed,
      );
      const n = $('body > div[style="display: none;"]').length;
      counts.add(n);
      expect($('body > div').first().text()).toMatch(/^[A-Za-z0-9]{10}$/);
      expect($('body > script').last().html()).toMatch(/^console\.log\('msg: \d{10}'\);$/);
    }
    expect([...counts].sort()).toEqual([1, 2, 3, 4]);
  });
});

describe('T10 homoglyphs', () => {
  it('maps the table in both directions', () => {
    for (const [cyr, lat] of HOMOGLYPH_PAIRS) {
      expect(swapHomoglyphs(lat)).toBe(cyr);
      expect(swapHomoglyphs(cyr)).toBe(lat);
    }
    expect(swapHomoglyphs('zZ 1')).toBe('zZ 1');
  });

  it('is an involution (property)', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'grapheme' }), (s) => swapHomoglyphs(swapHomoglyphs(s)) === s),
    );
    const alphabet = fc.constantFrom(...'aeocxiABEMHOPCTXаеосхіАВЕМНОРСТХ zq'.split(''));
    fc.assert(
      fc.property(
        fc.array(alphabet).map((a) => a.join('')),
        (s) => swapHomoglyphs(swapHomoglyphs(s)) === s,
      ),
    );
  });

  it('skips script and style text', async () => {
    const { $ } = await run(
      '<p>Cat</p><script>var a = "Cat";</script><style>.a{}</style>',
      only({ homoglyphs: true }),
    );
    expect($('p').text()).toBe(swapHomoglyphs('Cat'));
    expect($('script').html()).toBe('var a = "Cat";');
  });
});

describe('toggles off', () => {
  it('changes nothing', async () => {
    const src =
      '<!DOCTYPE html><html><head><meta property="og:title" content="t"><link rel="stylesheet" href="a.css"></head><body><img src="a" alt="b"><div class="x" style="color:red"><a href="h" target="_blank">l</a></div></body></html>';
    expect((await run(src, ALL_OFF)).html).toBe(serializeHtml(parseHtml(src)));
  });
});

describe('PHP protection (UNQ-IO-3)', () => {
  const php = `<?php $a = 1; ?>\n<html><head><title><?php echo $t; ?></title><?php include 'x.php'; ?></head>\n<body class="<?= $c ?>"><p>Hi <?php echo $n ?></p><a href="<?= $u ?>">x</a><?php if ($x): ?><b>y</b><?php endif; ?>\n<?php // unterminated`;

  it('round-trips byte-identically', () => {
    const p = protectPhp(php);
    expect(p.blocks).toHaveLength(9);
    expect(p.text).not.toContain('<?');
    expect(restorePhp(p.text, p.blocks)).toEqual({ text: php, missing: 0 });
  });

  it('survives parsing and serialisation in text, attributes, title and head', () => {
    const p = protectPhp(php);
    const out = restorePhp(serializeHtml(parseHtml(p.text)), p.blocks);
    expect(out.missing).toBe(0);
    for (const b of p.blocks) expect(out.text).toContain(b);
    expect(out.text).toContain('<title><?php echo $t; ?></title>');
    expect(out.text).toContain('<head><title>');
    expect(out.text).toContain(`<?php include 'x.php'; ?></head>`);
  });

  it('counts blocks removed by transforms', () => {
    const p = protectPhp('<a href="<?= $u ?>">x</a>');
    const $ = parseHtml(p.text);
    $('a').attr('href', '{offer}');
    expect(restorePhp(serializeHtml($), p.blocks).missing).toBe(1);
  });

  it('leaves <?xml declarations alone', () => {
    expect(protectPhp('<?xml version="1.0"?><p>x</p>').blocks).toHaveLength(0);
  });
});

describe('output names (UNQ-IO-5)', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'scrapper-unq-'));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('builds <base>-unique.<ext>', () => {
    expect(uniqueName('/a/landing.html')).toBe('landing-unique.html');
    expect(uniqueName('/a/Page.PHP')).toBe('Page-unique.PHP');
    expect(uniqueName('/a/README')).toBe('README-unique');
    expect(uniqueName('/a/x.htm', 3)).toBe('x-unique-3.htm');
  });

  it('suffixes duplicates in a batch, and existing files with the suffix policy', async () => {
    const files = ['/a/index.html', '/b/index.html', '/c/index.html'];
    expect(
      (await planOutputs(files, dir, 'overwrite')).map((p) => p.slice(dir.length + 1)),
    ).toEqual(['index-unique.html', 'index-unique-2.html', 'index-unique-3.html']);
    await writeFile(join(dir, 'index-unique.html'), 'x');
    expect((await planOutputs(['/a/index.html'], dir, 'overwrite'))[0]).toBe(
      join(dir, 'index-unique.html'),
    );
    expect((await planOutputs(['/a/index.html'], dir, 'suffix'))[0]).toBe(
      join(dir, 'index-unique-2.html'),
    );
  });

  it('validates files (UNQ-IO-1)', async () => {
    await writeFile(join(dir, 'ok.html'), '<p>ok</p>');
    await writeFile(join(dir, 'bin.html'), Buffer.from([60, 0, 1, 2]));
    await writeFile(join(dir, 'notes.txt'), 'x');
    const r = await validateHtmlFiles([
      join(dir, 'ok.html'),
      join(dir, 'bin.html'),
      join(dir, 'notes.txt'),
      join(dir, 'missing.html'),
      join(dir, '.', 'ok.html'),
      dir,
    ]);
    expect(r.map((x) => x.reason ?? 'ok')).toEqual([
      'ok',
      'binary',
      'extension',
      'missing',
      'duplicate',
      'not-file',
    ]);
    expect(r[2]!.error).toBe('Only .html, .htm and .php files are supported');
    expect(r[1]!.error).toBe("This doesn't look like a text HTML file");
  });
});

describe('text rewrite helpers (INT-TR)', () => {
  it('batches by entry count and size', () => {
    const many = Array.from({ length: MAX_BATCH_ENTRIES + 5 }, (_, i) => ({
      key: String(i),
      value: 'x',
    }));
    expect(batchEntries(many, 'en').map((b) => b.length)).toEqual([MAX_BATCH_ENTRIES, 5]);
    const big = Array.from({ length: 3 }, (_, i) => ({
      key: String(i),
      value: 'y'.repeat(400_000),
    }));
    expect(batchEntries(big, 'en').map((b) => b.length)).toEqual([2, 1]);
  });

  it('requires https except for localhost', () => {
    expect(isAllowedEndpoint('https://api.test/rewrite')).toBe(true);
    expect(isAllowedEndpoint('http://localhost:8080/x')).toBe(true);
    expect(isAllowedEndpoint('http://api.test/x')).toBe(false);
    expect(isAllowedEndpoint('nonsense')).toBe(false);
  });
});
