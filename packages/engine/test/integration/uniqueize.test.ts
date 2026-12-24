import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { UniqueizeOptions, type EngineEvent, type UniqueizeInput } from '@scrapper/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_NET_SETTINGS,
  OUR_CLASS_RE,
  parseHtml,
  processIndexHtml,
  readFolder,
  readZip,
  runUniqueize,
  seededRng,
  siteConfig,
  uniqueizeSite,
  validateSiteSources,
  type SiteEntries,
} from '../../src';
import {
  markEncrypted,
  patchName,
  readSite,
  understateSizes,
  writeSite,
  writeZip,
  zipBytes,
  type SiteFiles,
} from '../helpers/site';

const DEFAULTS = UniqueizeOptions.parse({});
const CONFIG = siteConfig(DEFAULTS.advanced, DEFAULTS.transforms);
const SUFFIX = '(?:coz|moz|loz|taz|kaz)-\\d{3}';
const OUR_ATTR = /^data-(coz|moz|loz|taz|kaz)$/;

const INDEX = `<!DOCTYPE html>
<html><head>
<link rel="stylesheet" href="css/style.css">
<style>.hero{background:url("img/logo.png")}</style>
</head>
<body>
  <div class="wrap main"><img src="./img/logo.png?v=2#x" srcset="img/logo.png 1x, img/logo.png 2x"><p style="background:url('img/logo.png')">Hi</p></div>
  <a href="https://cdn.test/x.png">cdn</a><a href="//cdn.test/y.png">p</a><img src="data:image/gif;base64,R0lGOD">
  <a href="mailto:a@b.c">m</a><a href="#anchor">a</a><img src="../../outside.png">
  <script src="js/app.js"></script>
</body></html>`;

const BASIC: SiteFiles = {
  'index.html': INDEX,
  'css/style.css': '.a{background:url(../img/logo.png)} .b{background:url("../img/logo.png")}',
  'img/logo.png': Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]),
  'js/app.js': 'console.log("img/logo.png")',
  'favicon.ico': Buffer.from([0, 0, 1, 0]),
};

let dir: string;
let n = 0;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'scrapper-unq-site-'));
});
afterAll(() => rm(dir, { recursive: true, force: true }));
const fresh = () => join(dir, `case-${++n}`);

const text = (e: SiteEntries, name: string) => Buffer.from(e.get(name)!).toString('utf8');
const toEntries = async (files: SiteFiles) =>
  readZip(await writeZip(join(fresh(), 's.zip'), files));
const find = (e: SiteEntries, re: RegExp) => [...e.keys()].find((k) => re.test(k));

/** Every relative src/href/url() in HTML and CSS resolves to an entry. */
function brokenReferences(e: SiteEntries): string[] {
  const names = new Set([...e.keys()].map((k) => k.replace(/\/$/, '')));
  const broken: string[] = [];
  const check = (ref: string, from: string) => {
    const path = ref.split(/[?#]/)[0]!;
    if (!path || ref.startsWith('<?') || /^[a-z][a-z0-9+.-]*:|^\/\/|^#/i.test(ref)) return;
    if (/\s/.test(path)) return;
    const parts = from.split('/').slice(0, -1);
    for (const seg of path.split('/')) {
      if (seg === '..') {
        if (!parts.length) return;
        parts.pop();
      } else if (seg && seg !== '.') parts.push(seg);
    }
    if (!names.has(parts.join('/'))) broken.push(`${from}: ${ref}`);
  };
  for (const [name, value] of e) {
    if (!value) continue;
    const t = Buffer.from(value).toString('utf8');
    if (name.endsWith('.html')) {
      const $ = parseHtml(t);
      $('[src],[href]').each((_, el) => check($(el).attr('src') ?? $(el).attr('href')!, name));
    }
    for (const m of t.matchAll(/url\(\s*['"]?([^'")\s]+)/g)) check(m[1]!, name);
  }
  return broken;
}

describe('acceptance checks (§7)', () => {
  it('1. refuses a site without index.html and renames nothing', async () => {
    const r = uniqueizeSite(
      await toEntries({ 'index.php': '<?php echo 1;', 'img/a.png': 'x' }),
      CONFIG,
      seededRng(1),
    );
    expect(r).toMatchObject({ uniqueized: false, reason: 'no index.html found in archive' });
    expect([...r.entries.keys()]).toEqual(['index.php', 'img/a.png']);
  });

  it('2. renames folders and media and rewrites every reference', async () => {
    const r = uniqueizeSite(await toEntries(BASIC), CONFIG, seededRng(2));
    expect(r.uniqueized).toBe(true);
    const names = [...r.entries.keys()];
    const css = find(r.entries, new RegExp(`^css-${SUFFIX}/style\\.css$`))!;
    const logo = find(r.entries, new RegExp(`^img-${SUFFIX}/logo-${SUFFIX}\\.png$`))!;
    expect(css).toBeDefined();
    expect(logo).toBeDefined();
    expect(names).toContainEqual(expect.stringMatching(new RegExp(`^js-${SUFFIX}/app\\.js$`)));
    expect(names).toEqual(
      expect.arrayContaining(['index.html', 'index-original.html', 'favicon.ico']),
    );
    expect(r.stats).toMatchObject({ htmlModified: 1, foldersRenamed: 3, filesRenamed: 1 });

    const html = text(r.entries, 'index.html');
    expect(html).toContain(`href="${css}"`);
    expect(html).toContain(`src="./${logo}?v=2#x"`);
    expect(html).toContain(`srcset="${logo} 1x, ${logo} 2x"`);
    expect(html).toContain(`url('${logo}')`);
    expect(html).toContain(`.hero{background:url("${logo}")}`);
    for (const kept of [
      'https://cdn.test/x.png',
      '//cdn.test/y.png',
      'data:image/gif;base64,R0lGOD',
      'mailto:a@b.c',
      '#anchor',
      '../../outside.png',
    ]) {
      expect(html).toContain(`"${kept}"`);
    }
    const style = text(r.entries, css);
    expect(style).toBe(`.a{background:url(../${logo})} .b{background:url("../${logo}")}`);
    // JS is not parsed (known limitation): its strings stay.
    expect(text(r.entries, find(r.entries, /\/app\.js$/)!)).toBe('console.log("img/logo.png")');

    const original = text(r.entries, 'index-original.html');
    expect(original).not.toMatch(/data-(coz|moz|loz|taz|kaz)/);
    expect(original).toContain(`href="${css}"`);
    expect(original).toContain(`src="./${logo}?v=2#x"`);
    expect(brokenReferences(r.entries)).toEqual([]);
  });

  it('3. marks the markup and keeps the layout', async () => {
    const r = uniqueizeSite(await toEntries(BASIC), CONFIG, seededRng(3));
    const $ = parseHtml(text(r.entries, 'index.html'));
    const ours = (el: unknown) =>
      Object.keys((el as { attribs: Record<string, string> }).attribs).filter((a) =>
        OUR_ATTR.test(a),
      );
    for (const el of $('body *').toArray()) {
      const hasChildElement = $(el).children().length > 0;
      if (!hasChildElement && el.tagName !== 'script') expect(ours(el), el.tagName).toHaveLength(1);
    }
    const classes = $('div').attr('class')!.split(' ');
    expect(classes.filter((c) => OUR_CLASS_RE.test(c))).toHaveLength(1);
    const scripts = $('script')
      .toArray()
      .filter((s) => ours(s).length === 1);
    expect(scripts.length).toBeGreaterThanOrEqual(1);
    expect(scripts.length).toBeLessThanOrEqual(3);
    expect(text(r.entries, 'index.html')).toContain('<body>\n  <div class=');
  });

  it('4. stays tidy when run three more times', async () => {
    let entries = await toEntries(BASIC);
    const first = uniqueizeSite(entries, CONFIG, seededRng(4));
    const firstOriginal = text(first.entries, 'index-original.html');
    entries = first.entries;
    for (let seed = 5; seed < 8; seed++)
      entries = uniqueizeSite(entries, CONFIG, seededRng(seed)).entries;

    const $ = parseHtml(text(entries, 'index.html'));
    for (const el of $('*').toArray()) {
      const attrs = Object.keys($(el).attr() ?? {}).filter((a) => OUR_ATTR.test(a));
      expect(attrs.length).toBeLessThanOrEqual(1);
      const cls = ($(el).attr('class') ?? '').split(/\s+/).filter((c) => OUR_CLASS_RE.test(c));
      expect(cls.length).toBeLessThanOrEqual(1);
    }
    const scripts = $('script')
      .toArray()
      .filter((s) => Object.keys(s.attribs).some((a) => OUR_ATTR.test(a)));
    expect(scripts.length).toBeGreaterThanOrEqual(1);
    expect(scripts.length).toBeLessThanOrEqual(3);
    for (const name of entries.keys()) {
      expect(name).not.toMatch(new RegExp(`-${SUFFIX}-${SUFFIX}`));
    }
    expect([...entries.keys()].filter((k) => k.endsWith('index-original.html'))).toEqual([
      'index-original.html',
    ]);
    const original = text(entries, 'index-original.html');
    expect(original).not.toMatch(/data-(coz|moz|loz|taz|kaz)/);
    // Same clean markup as the first run; only the asset paths moved on.
    const unpath = (s: string) => s.replace(new RegExp(`-${SUFFIX}`, 'g'), '');
    expect(unpath(original)).toBe(unpath(firstOriginal));
    expect(brokenReferences(entries)).toEqual([]);
  });

  it('5. repairs stale references, but never guesses', async () => {
    const r = uniqueizeSite(
      await toEntries({
        'index.html': '<img src="img/logo.png"><img src="pics/a.png">',
        'img/logo-coz-123.png': 'x',
        'pics/a-coz-111.png': '1',
        'pics/a-moz-222.png': '2',
      }),
      CONFIG,
      seededRng(5),
    );
    const html = text(r.entries, 'index.html');
    const logo = find(r.entries, new RegExp(`^img-${SUFFIX}/logo-${SUFFIX}\\.png$`))!;
    expect(html).toContain(`src="${logo}"`);
    const pics = find(r.entries, new RegExp(`^pics-${SUFFIX}/`))!.split('/')[0];
    expect(html).toContain(`src="${pics}/a.png"`);
  });

  it('6. leaves excluded folders byte-identical and keeps references into them', async () => {
    const files: SiteFiles = {
      'index.html':
        '<form action="send/send.php"></form><img src="send/img/x.png"><img src="img/y.png">',
      'send/send.php': '<?php mail(); ?>',
      'send/img/x.png': Buffer.from([1, 2, 3]),
      'send/index.html': '<p>untouched</p>',
      'img/y.png': Buffer.from([4]),
    };
    const r = uniqueizeSite(await toEntries(files), CONFIG, seededRng(6));
    for (const name of ['send/send.php', 'send/img/x.png', 'send/index.html']) {
      expect(Buffer.from(r.entries.get(name)!).equals(Buffer.from(files[name]!))).toBe(true);
    }
    expect(r.entries.has('send/index-original.html')).toBe(false);
    const html = text(r.entries, 'index.html');
    expect(html).toContain('src="send/img/x.png"');
    expect(html).toMatch(new RegExp(`src="img-${SUFFIX}/y-${SUFFIX}\\.png"`));
  });

  it('7. keeps only the earliest backup', async () => {
    const r = uniqueizeSite(
      await toEntries({
        'index-original-2.html': '<p>two</p>',
        'index.html': '<p>now</p>',
        'index-original.html': '<p>first</p>',
        'index-original-1.html': '<p>one</p>',
        'old/index-original-1.html': '<p>no index here</p>',
      }),
      CONFIG,
      seededRng(7),
    );
    const backups = [...r.entries.keys()].filter((k) => /index-original/.test(k));
    expect(backups).toEqual([
      'index-original.html',
      expect.stringMatching(/^old-.*\/index-original-1\.html$/),
    ]);
    expect(text(r.entries, 'index-original.html')).toBe('<p>first</p>');
    expect(r.stats.backupsRemoved).toBe(2);
  });

  it('8. rejects a corrupt zip', async () => {
    const bad = join(fresh(), 'bad.zip');
    await mkdir(join(bad, '..'), { recursive: true });
    await writeFile(bad, 'PK\u0003\u0004 definitely not a zip');
    await expect(readZip(bad)).rejects.toMatchObject({ reason: 'damaged' });
  });

  it('processIndexHtml changes markup and backup only', async () => {
    const r = processIndexHtml(await toEntries(BASIC), CONFIG, seededRng(8));
    expect([...r.entries.keys()].sort()).toEqual(
      [
        'css/style.css',
        'favicon.ico',
        'img/logo.png',
        'index-original.html',
        'index.html',
        'js/app.js',
      ].sort(),
    );
  });

  it('handles nested landings, PHP blocks and non-UTF-8 pages', async () => {
    const cp1251 = Buffer.concat([
      Buffer.from('<html><head><meta charset="windows-1251"></head><body><p>'),
      Buffer.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]), // "Привет"
      Buffer.from('</p><img src="../img/a.png"></body></html>'),
    ]);
    const r = uniqueizeSite(
      await toEntries({
        'index.html':
          '<p><?php echo $x; ?></p><a href="<?= $u ?>">x</a><a href="ru/index.html">ru</a>',
        'ru/index.html': cp1251,
        'img/a.png': 'a',
      }),
      CONFIG,
      seededRng(9),
    );
    const root = text(r.entries, 'index.html');
    expect(root).toContain('<?php echo $x; ?>');
    expect(root).toContain('href="<?= $u ?>"');
    const ru = find(r.entries, new RegExp(`^ru-${SUFFIX}/index\\.html$`))!;
    expect(root).toContain(`href="${ru}"`);
    const page = text(r.entries, ru);
    expect(page).toContain('Привет');
    expect(page).toMatch(/charset="?utf-8/i);
    expect(r.entries.has(ru.replace('index.html', 'index-original.html'))).toBe(true);
    expect(brokenReferences(r.entries)).toEqual([]);
  });
});

describe('reading sources safely', () => {
  it('refuses entries that point outside the archive', async () => {
    const zip = patchName(
      await zipBytes({ 'index.html': 'x', 'aa/evil.txt': 'x' }),
      'aa/evil',
      '../evil',
    );
    const path = join(fresh(), 'slip.zip');
    await mkdir(join(path, '..'), { recursive: true });
    await writeFile(path, zip);
    await expect(readZip(path)).rejects.toMatchObject({ reason: 'unsafe-path' });
    const [check] = await validateSiteSources([path]);
    expect(check).toMatchObject({ ok: false, reason: 'unsafe-path' });
  });

  it('refuses password-protected archives and lying sizes', async () => {
    const base = await zipBytes({ 'index.html': '<p>hello hello hello hello</p>' });
    const enc = join(fresh(), 'enc.zip');
    await mkdir(join(enc, '..'), { recursive: true });
    await writeFile(enc, markEncrypted(base));
    await expect(readZip(enc)).rejects.toMatchObject({ reason: 'encrypted' });
    const bomb = join(fresh(), 'bomb.zip');
    await mkdir(join(bomb, '..'), { recursive: true });
    await writeFile(bomb, understateSizes(base));
    await expect(readZip(bomb)).rejects.toMatchObject({ reason: 'damaged' });
  });

  it('accepts Windows-style backslashes as folder separators', async () => {
    const zip = patchName(
      await zipBytes({ 'index.html': 'x', 'img/a.png': 'a' }),
      'img/a.png',
      'img\\a.png',
    );
    const path = join(fresh(), 'win.zip');
    await mkdir(join(path, '..'), { recursive: true });
    await writeFile(path, zip);
    expect([...(await readZip(path)).keys()]).toEqual(['index.html', 'img/a.png']);
  });

  it('refuses links inside a site folder instead of following them', async () => {
    const site = await writeSite(fresh(), { 'index.html': '<p>x</p>' });
    const outside = await writeSite(fresh(), { 'secret.txt': 'secret' });
    try {
      await symlink(outside, join(site, 'linked'), 'junction');
    } catch {
      return; // no permission to create links here
    }
    await expect(readFolder(site)).rejects.toMatchObject({ reason: 'link' });
    expect((await validateSiteSources([site]))[0]).toMatchObject({ ok: false, reason: 'link' });
  });

  it('validates folders and archives for the list', async () => {
    const site = await writeSite(fresh(), {
      'index.html': 'x',
      'a/index.html': 'y',
      'img/z.png': 'z',
    });
    const empty = await writeSite(fresh(), { 'page.html': 'x' });
    const zip = await writeZip(join(fresh(), 'site.zip'), { 'w/index.html': 'x' });
    const rar = join(fresh(), 'site.rar');
    await mkdir(join(rar, '..'), { recursive: true });
    await writeFile(rar, 'x');
    const txt = join(fresh(), 'notes.txt');
    await mkdir(join(txt, '..'), { recursive: true });
    await writeFile(txt, 'x');
    const results = await validateSiteSources([
      site,
      empty,
      zip,
      rar,
      txt,
      join(dir, 'missing'),
      site,
      join(site, 'a'),
    ]);
    expect(results.map((r) => [r.ok, r.reason ?? r.kind])).toEqual([
      [true, 'folder'],
      [false, 'no-index'],
      [true, 'zip'],
      [false, 'not-zip'],
      [false, 'unsupported'],
      [false, 'missing'],
      [false, 'duplicate'],
      [false, 'nested'],
    ]);
    expect(results[0]).toMatchObject({ files: 3, pages: 2, size: 3 });
    expect(results[2]).toMatchObject({ files: 1, pages: 1 });
  });
});

describe('runUniqueize', () => {
  const input = (
    sources: string[],
    outputDir: string,
    over: Partial<UniqueizeInput['options']> = {},
  ) => ({
    input: { sources, outputDir, options: { ...DEFAULTS, ...over } },
    net: DEFAULT_NET_SETTINGS,
  });

  it('writes a folder next to a folder and an archive next to an archive, never touching the sources', async () => {
    const root = fresh();
    const site = await writeSite(join(root, 'landing'), BASIC);
    const zip = await writeZip(join(root, 'offer.zip'), BASIC);
    const before = await readSite(site);
    const zipBefore = await readFile(zip);
    const events: EngineEvent[] = [];
    const r = await runUniqueize(input([site, zip], root), {
      rng: seededRng(1),
      emit: (e) => events.push(e),
    });
    expect(r).toMatchObject({ status: 'succeeded', summary: { files: 2, filesFailed: 0 } });
    // The total size is what the copies' rows add up to.
    const written = events.flatMap((e) => (e.type === 'output' ? [e.output.bytes ?? 0] : []));
    expect(r.summary.bytes).toBe(written.reduce((a, b) => a + b, 0));
    expect(r.summary.bytes).toBeGreaterThan(0);
    expect(await readSite(site)).toEqual(before);
    expect((await readFile(zip)).equals(zipBefore)).toBe(true);

    const out = await readSite(join(root, 'landing-unique'));
    expect(Object.keys(out)).toContain('index-original.html');
    expect(Object.keys(out)).toContainEqual(
      expect.stringMatching(new RegExp(`^img-${SUFFIX}/logo-${SUFFIX}\\.png$`)),
    );
    const fromZip = await readZip(join(root, 'offer-unique.zip'));
    expect(brokenReferences(fromZip)).toEqual([]);
    expect((await readdir(root)).sort()).toEqual([
      'landing',
      'landing-unique',
      'offer-unique.zip',
      'offer.zip',
    ]);

    const outputs = events.flatMap((e) => (e.type === 'output' ? [e.output] : []));
    expect(outputs.map((o) => [o.status, o.source, o.path])).toEqual([
      ['ok', site, join(root, 'landing-unique')],
      ['ok', zip, join(root, 'offer-unique.zip')],
    ]);
    const logs = events.flatMap((e) => (e.type === 'log' ? [e.message] : []));
    expect(logs).toContain('landing: 1 page changed · 3 folders and 1 file renamed');
    const ratios = events.flatMap((e) => (e.type === 'progress' ? [e.ratio] : []));
    expect(ratios).toEqual([...ratios].sort((a, b) => a - b));
    expect(ratios.at(-1)).toBe(1);
  });

  it('replaces an earlier result or adds a number, as chosen', async () => {
    const root = fresh();
    const site = await writeSite(join(root, 'landing'), BASIC);
    await writeSite(join(root, 'landing-unique'), { 'stale.txt': 'old' });
    await runUniqueize(input([site], root, { onCollision: 'suffix' }), { rng: seededRng(2) });
    expect(Object.keys(await readSite(join(root, 'landing-unique')))).toEqual(['stale.txt']);
    expect(Object.keys(await readSite(join(root, 'landing-unique-2')))).toContain('index.html');
    await runUniqueize(input([site], root, { onCollision: 'overwrite' }), { rng: seededRng(3) });
    expect(Object.keys(await readSite(join(root, 'landing-unique')))).not.toContain('stale.txt');
    expect((await readdir(root)).filter((f) => f.startsWith('.'))).toEqual([]);
  });

  it('saves under chosen names and processes a result again under a longer name', async () => {
    const root = fresh();
    const site = await writeSite(join(root, 'landing'), BASIC);
    const zip = await writeZip(join(root, 'offer.zip'), BASIC);
    const first = await runUniqueize(
      {
        ...input([site, zip], root),
        input: {
          ...input([site, zip], root).input,
          outputNames: { [site]: 'spring sale', [zip]: 'promo' },
        },
      },
      { rng: seededRng(5) },
    );
    expect(first.status).toBe('succeeded');
    expect((await readdir(root)).sort()).toEqual([
      'landing',
      'offer.zip',
      'promo.zip',
      'spring sale',
    ]);
    // A result taken as a source again keeps its name and gets the suffix on top.
    const again = join(root, 'spring sale');
    await runUniqueize(input([again], root), { rng: seededRng(6) });
    expect(await readdir(root)).toContain('spring sale-unique');
    expect(Object.keys(await readSite(again))).toContain('index.html');
  });

  it('saves each copy next to its own site when no folder was chosen', async () => {
    const root = fresh();
    const a = await writeSite(join(root, 'one', 'landing'), BASIC);
    const b = await writeZip(join(root, 'two', 'landing.zip'), BASIC);
    const c = await writeSite(join(root, 'two', 'landing'), BASIC);
    const r = await runUniqueize(
      {
        ...input([a, b, c], join(root, 'one')),
        input: {
          ...input([a, b, c], join(root, 'one')).input,
          nextToSources: true,
          // The same chosen name is fine in two different folders.
          outputNames: { [a]: 'spring', [c]: 'spring' },
        },
      },
      { rng: seededRng(7) },
    );
    expect(r.status).toBe('succeeded');
    expect((await readdir(join(root, 'one'))).sort()).toEqual(['landing', 'spring']);
    expect((await readdir(join(root, 'two'))).sort()).toEqual([
      'landing',
      'landing-unique.zip',
      'landing.zip',
      'spring',
    ]);
  });

  it('reports a site without index.html and carries on with the others', async () => {
    const root = fresh();
    const bad = await writeSite(join(root, 'php-only'), { 'index.php': '<?php ?>' });
    const good = await writeSite(join(root, 'good'), BASIC);
    const events: EngineEvent[] = [];
    const r = await runUniqueize(input([bad, good], root), {
      rng: seededRng(4),
      emit: (e) => events.push(e),
    });
    expect(r.status).toBe('partial');
    const failed = events.flatMap((e) =>
      e.type === 'output' && e.output.status === 'failed' ? [e.output] : [],
    );
    expect(failed).toEqual([
      expect.objectContaining({
        source: bad,
        error: 'No index.html found, so nothing was changed',
      }),
    ]);
    expect((await readdir(root)).sort()).toEqual(['good', 'good-unique', 'php-only']);
  });

  it('fails with the first error when nothing could be uniqueized', async () => {
    const root = fresh();
    const r = await runUniqueize(input([join(root, 'nope')], root), { rng: seededRng(5) });
    expect(r.status).toBe('failed');
    expect(r.error?.message).toMatch(/^No site could be uniqueized: /);
  });

  it('refuses to write inside a site folder', async () => {
    const root = fresh();
    const site = await writeSite(join(root, 'landing'), BASIC);
    const r = await runUniqueize(input([site], join(site, 'out')), { rng: seededRng(6) });
    expect(r.status).toBe('failed');
    expect(r.error?.message).toContain('The output folder is inside a site folder');
  });

  it('stops when cancelled and keeps finished sites', async () => {
    const root = fresh();
    const a = await writeSite(join(root, 'a'), BASIC);
    const b = await writeSite(join(root, 'b'), BASIC);
    const controller = new AbortController();
    const r = await runUniqueize(input([a, b], root), {
      rng: seededRng(7),
      signal: controller.signal,
      emit: (e) => {
        if (e.type === 'output') controller.abort();
      },
    });
    expect(r.status).toBe('cancelled');
    expect((await readdir(root)).sort()).toEqual(['a', 'a-unique', 'b']);
  });

  it('applies the colour shift and look-alike characters only to index.html', async () => {
    const root = fresh();
    const site = await writeSite(join(root, 's'), {
      'index.html': '<p style="color: red">Cat</p>',
      'other.html': '<p style="color: red">Cat</p>',
    });
    await runUniqueize(
      input([site], root, { transforms: { colorJitter: true, homoglyphs: true } }),
      { rng: seededRng(8) },
    );
    const out = await readSite(join(root, 's-unique'));
    expect(out['index.html']).toMatch(/color: #ff0[12]0[12]/);
    expect(out['index.html']).not.toContain('>Cat<');
    expect(out['other.html']).toBe('<p style="color: red">Cat</p>');
    expect(out['index-original.html']).toBe('<p style="color: red">Cat</p>');
  });
});
