import { copyFile, mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { EngineEvent, TransformFlags, UniqueizeInput } from '@scrapper/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_NET_SETTINGS,
  PHP_BLOCK_RE,
  parseHtml,
  runUniqueize,
  seededRng,
  serializeHtml,
  swapHomoglyphs,
  type TextRewriteConfig,
} from '../../src';
import { expectGolden } from '../helpers/golden';
import { startFixtureServer, type FixtureServer } from '../helpers/server';

const FIXTURES = join(import.meta.dirname, '../fixtures/uniqueizer');
const SEED = 20261221;

const DEFAULTS: TransformFlags = {
  ogMeta: true,
  dataAttr: true,
  imgAlt: true,
  cacheBust: true,
  colorJitter: true,
  classSalt: true,
  hiddenDivs: true,
  consoleMarker: true,
  replaceLinks: false,
  homoglyphs: false,
  textRewrite: false,
};
const ALL_ON: TransformFlags = { ...DEFAULTS, replaceLinks: true, homoglyphs: true };
const ALL_OFF = Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, false])) as TransformFlags;

async function tempDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'scrapper-unq-int-'));
}

async function uniqueize(
  files: string[],
  outputDir: string,
  transforms: TransformFlags = DEFAULTS,
  extra: {
    seed?: number;
    onCollision?: 'overwrite' | 'suffix';
    textRewrite?: TextRewriteConfig;
    signal?: AbortSignal;
    onEvent?: (e: EngineEvent) => void;
  } = {},
) {
  const events: EngineEvent[] = [];
  const input: UniqueizeInput = {
    files,
    outputDir,
    options: {
      transforms,
      linkPlaceholder: '{offer}',
      onCollision: extra.onCollision ?? 'overwrite',
    },
  };
  const result = await runUniqueize(
    {
      input,
      net: DEFAULT_NET_SETTINGS,
      ...(extra.textRewrite ? { textRewrite: extra.textRewrite } : {}),
    },
    {
      rng: seededRng(extra.seed ?? SEED),
      emit: (e) => {
        events.push(e);
        extra.onEvent?.(e);
      },
      ...(extra.signal ? { signal: extra.signal } : {}),
    },
  );
  return { result, events };
}

describe('I-15 golden files (seeded)', () => {
  let out: string;
  beforeAll(async () => {
    out = await tempDir();
  });

  for (const [name, flags] of [
    ['default', DEFAULTS],
    ['all-on', ALL_ON],
    ['all-off', ALL_OFF],
  ] as const) {
    it(`landing.html with ${name} transforms`, async () => {
      const dir = join(out, name);
      const { result } = await uniqueize([join(FIXTURES, 'landing.html')], dir, flags);
      expect(result.status).toBe('succeeded');
      expectGolden(
        `uniqueizer/landing.${name}.html`,
        await readFile(join(dir, 'landing-unique.html')),
      );
    });
  }

  it('with all transforms off equals the re-serialised input', async () => {
    const src = await readFile(join(FIXTURES, 'landing.html'), 'utf8');
    const got = await readFile(join(out, 'all-off', 'landing-unique.html'), 'utf8');
    expect(got).toBe(serializeHtml(parseHtml(src)));
  });

  it('page.php, styles.html and cachebust.html with default transforms', async () => {
    const dir = join(out, 'misc');
    const files = ['page.php', 'styles.html', 'cachebust.html'].map((f) => join(FIXTURES, f));
    const { result } = await uniqueize(files, dir);
    expect(result.status).toBe('succeeded');
    expectGolden('uniqueizer/page.default.php', await readFile(join(dir, 'page-unique.php')));
    expectGolden('uniqueizer/styles.default.html', await readFile(join(dir, 'styles-unique.html')));
    expectGolden(
      'uniqueizer/cachebust.default.html',
      await readFile(join(dir, 'cachebust-unique.html')),
    );
  });
});

describe('PHP (AC 4)', () => {
  it('keeps every PHP block byte-identical when replaceLinks is off', async () => {
    const dir = await tempDir();
    const { result } = await uniqueize([join(FIXTURES, 'page.php')], dir);
    expect(result.summary.warnings).toEqual([]);
    const src = await readFile(join(FIXTURES, 'page.php'), 'utf8');
    const got = await readFile(join(dir, 'page-unique.php'), 'utf8');
    const blocks = src.match(PHP_BLOCK_RE)!;
    expect(blocks.length).toBe(9);
    for (const b of blocks) expect(got).toContain(b);
    expect(got.indexOf('<?php\nrequire')).toBe(0);
  });

  it('warns when link replacement overwrote PHP blocks', async () => {
    const dir = await tempDir();
    const { result } = await uniqueize([join(FIXTURES, 'page.php')], dir, {
      ...DEFAULTS,
      replaceLinks: true,
    });
    expect(result.status).toBe('succeeded');
    expect(result.summary.warnings).toEqual(['page.php: 1 PHP blocks were replaced by transforms']);
  });
});

describe('re-run behaviour (AC 5, AC 8)', () => {
  it('homoglyphs applied in two jobs restore the original text', async () => {
    const a = await tempDir();
    const b = await tempDir();
    await uniqueize([join(FIXTURES, 'landing.html')], a, { ...ALL_OFF, homoglyphs: true });
    await uniqueize([join(a, 'landing-unique.html')], b, { ...ALL_OFF, homoglyphs: true });
    const first = parseHtml(await readFile(join(a, 'landing-unique.html'), 'utf8'));
    const twice = parseHtml(await readFile(join(b, 'landing-unique-unique.html'), 'utf8'));
    const original = parseHtml(await readFile(join(FIXTURES, 'landing.html'), 'utf8'));
    expect(first('h1').text()).toBe(swapHomoglyphs('Big headline'));
    expect(twice('body').text()).toBe(original('body').text());
  });

  it('a second run keeps one salt class and one data attribute per element', async () => {
    const a = await tempDir();
    const b = await tempDir();
    await uniqueize([join(FIXTURES, 'twice.html')], a, DEFAULTS, { seed: 1 });
    await uniqueize([join(a, 'twice-unique.html')], b, DEFAULTS, { seed: 2 });
    const $ = parseHtml(await readFile(join(b, 'twice-unique-unique.html'), 'utf8'));
    expect($('[class]').length).toBeGreaterThan(0);
    $('[class]').each((_, el) => {
      const salts = ($(el).attr('class') ?? '')
        .split(/\s+/)
        .filter((c) => /^(coz|moz|loz|taz|kaz)-/.test(c));
      expect(salts).toHaveLength(1);
    });
    $('div:not([style]), section, span, p').each((_, el) => {
      if (['script', 'style', 'img', 'link', 'meta'].includes((el as { name: string }).name))
        return;
      const n = Object.keys((el as unknown as { attribs: Record<string, string> }).attribs).filter(
        (k) => /^data-(changed|modified|updated)$/.test(k),
      ).length;
      expect(n).toBe(1);
    });
    expect($('p').attr('class')?.split(' ').slice(0, 2)).toEqual(['mozilla-x', 'keep']);
    expect($('link').attr('href')).toMatch(/^s\.css\?v=\d{10}$/);
    // T7 and T8 add more nodes on each run.
    expect($('body > script').length).toBe(2);
  });
});

describe('I-16 batches', () => {
  it('suffixes duplicate names and continues past an unreadable file (AC 6, AC 7)', async () => {
    const src = await tempDir();
    await mkdir(join(src, 'a'));
    await mkdir(join(src, 'b'));
    await copyFile(join(FIXTURES, 'twice.html'), join(src, 'a', 'index.html'));
    await copyFile(join(FIXTURES, 'twice.html'), join(src, 'b', 'index.html'));
    const out = await tempDir();
    const { result, events } = await uniqueize(
      [join(src, 'a', 'index.html'), join(src, 'missing.html'), join(src, 'b', 'index.html')],
      out,
    );
    expect(result.status).toBe('partial');
    expect(result.summary).toMatchObject({ files: 2, filesFailed: 1 });
    expect((await readdir(out)).sort()).toEqual(['index-unique-2.html', 'index-unique.html']);
    const outputs = events.flatMap((e) => (e.type === 'output' ? [e.output] : []));
    expect(outputs.map((o) => o.status)).toEqual(['ok', 'failed', 'ok']);
    expect(outputs[1]!.error).toBe('File not found');
  });

  it('overwrites by default and adds a number with the suffix policy', async () => {
    const out = await tempDir();
    await writeFile(join(out, 'twice-unique.html'), 'old');
    await uniqueize([join(FIXTURES, 'twice.html')], out);
    expect(await readFile(join(out, 'twice-unique.html'), 'utf8')).not.toBe('old');
    await uniqueize([join(FIXTURES, 'twice.html')], out, DEFAULTS, { onCollision: 'suffix' });
    expect((await readdir(out)).sort()).toEqual(['twice-unique-2.html', 'twice-unique.html']);
  });

  it('fails when no file could be processed', async () => {
    const out = await tempDir();
    const { result } = await uniqueize([join(out, 'nope.html')], out);
    expect(result.status).toBe('failed');
    expect(result.error?.message).toContain('File not found');
  });

  it('reports monotonic progress up to 1', async () => {
    const out = await tempDir();
    const { events } = await uniqueize(
      ['landing.html', 'twice.html', 'styles.html'].map((f) => join(FIXTURES, f)),
      out,
    );
    const ratios = events.flatMap((e) => (e.type === 'progress' ? [e.ratio] : []));
    for (let i = 1; i < ratios.length; i++)
      expect(ratios[i]).toBeGreaterThanOrEqual(ratios[i - 1]!);
    expect(ratios.at(-1)).toBe(1);
  });

  it('keeps completed files when cancelled', async () => {
    const out = await tempDir();
    const ctl = new AbortController();
    const files = Array.from({ length: 5 }, () => join(FIXTURES, 'landing.html'));
    const { result, events } = await uniqueize(files, out, DEFAULTS, {
      signal: ctl.signal,
      onEvent: (e) => {
        if (e.type === 'output') ctl.abort();
      },
    });
    expect(result.status).toBe('cancelled');
    expect(events.filter((e) => e.type === 'output')).toHaveLength(1);
    expect(await readdir(out)).toEqual(['landing-unique.html']);
  });

  it('writes UTF-8 and updates the charset when the source was not UTF-8', async () => {
    const src = await tempDir();
    const bytes = Buffer.concat([
      Buffer.from('<html><head><meta charset="windows-1251"></head><body><p>'),
      Buffer.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]),
      Buffer.from('</p></body></html>'),
    ]);
    await writeFile(join(src, 'cp.html'), bytes);
    await uniqueize([join(src, 'cp.html')], src, ALL_OFF);
    const out = await readFile(join(src, 'cp-unique.html'), 'utf8');
    expect(out).toContain('<head><meta charset="utf-8"></head>');
    expect(out).toContain('<p>Привет</p>');
  });
});

describe('I-17 text rewrite', () => {
  let server: FixtureServer;
  const readJson = (req: IncomingMessage) =>
    new Promise<{ html: Array<{ key: string; value: string }>; lang: string }>((resolve) => {
      let body = '';
      req.on('data', (c: Buffer) => (body += c.toString()));
      req.on('end', () => resolve(JSON.parse(body)));
    });

  beforeAll(async () => {
    server = await startFixtureServer({
      '/upper': async (req, res) => {
        const body = await readJson(req);
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            html: body.html.map((e) => ({ key: e.key, value: e.value.toUpperCase() })),
            lang: body.lang,
          }),
        );
      },
      '/short': async (req, res) => {
        const body = await readJson(req);
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ html: body.html.slice(1) }));
      },
      '/error': (_req, res) => {
        res.writeHead(500);
        res.end('boom');
      },
      '/badjson': (_req, res) => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{not json');
      },
      '/slow': (_req, res) => {
        const t = setTimeout(() => res.end('{}'), 5000);
        res.on('close', () => clearTimeout(t));
      },
    });
  });
  afterAll(async () => {
    await server.close();
  });

  const cfg = (path: string, timeoutMs = 5000): TextRewriteConfig => ({
    endpoint: `http://localhost:${server.port}${path}`,
    lang: 'en',
    timeoutMs,
    authHeaderName: 'X-Api-Key',
    authToken: 'tok',
  });
  const flags = { ...ALL_OFF, textRewrite: true };

  it('replaces texts with the service response (AC 1)', async () => {
    const out = await tempDir();
    const { result } = await uniqueize([join(FIXTURES, 'landing.html')], out, flags, {
      textRewrite: cfg('/upper'),
    });
    expect(result.status).toBe('succeeded');
    const $ = parseHtml(await readFile(join(out, 'landing-unique.html'), 'utf8'));
    expect($('h1').text()).toBe('BIG HEADLINE');
    expect($('title').text()).toBe('SUPER OFFER');
    expect($('main script').html()).toBe('var note = "Text inside script stays";');
    const req = server.requests.find((r) => r.path === '/upper')!;
    expect(req.headers['x-api-key']).toBe('tok');
    expect(req.headers['content-type']).toBe('application/json');
  });

  it('runs homoglyphs on the rewritten text', async () => {
    const out = await tempDir();
    await uniqueize(
      [join(FIXTURES, 'landing.html')],
      out,
      { ...flags, homoglyphs: true },
      { textRewrite: cfg('/upper') },
    );
    const $ = parseHtml(await readFile(join(out, 'landing-unique.html'), 'utf8'));
    expect($('h1').text()).toBe(swapHomoglyphs('BIG HEADLINE'));
  });

  for (const [path, reason, timeout] of [
    ['/short', 'expected', 5000],
    ['/error', 'HTTP 500', 5000],
    ['/badjson', 'not valid JSON', 5000],
    ['/slow', 'timed out', 300],
  ] as const) {
    it(`keeps the originals and warns on ${path} (AC 2)`, async () => {
      const out = await tempDir();
      const { result } = await uniqueize([join(FIXTURES, 'landing.html')], out, flags, {
        textRewrite: cfg(path, timeout),
      });
      expect(result.status).toBe('succeeded');
      expect(result.summary.warnings).toHaveLength(1);
      expect(result.summary.warnings[0]).toMatch(
        new RegExp(`^landing\\.html: Text rewrite skipped: .*${reason}`),
      );
      const $ = parseHtml(await readFile(join(out, 'landing-unique.html'), 'utf8'));
      expect($('h1').text()).toBe('Big headline');
    });
  }

  it('makes no request when the setting is disabled (AC 3)', async () => {
    const before = server.requests.length;
    const out = await tempDir();
    await uniqueize([join(FIXTURES, 'landing.html')], out, flags);
    expect(server.requests.length).toBe(before);
  });
});
