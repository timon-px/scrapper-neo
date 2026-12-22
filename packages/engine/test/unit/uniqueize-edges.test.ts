// Edge cases of the uniqueize pipeline, file validation, PHP protection and colour jitter.
import { mkdir, mkdtemp, readdir, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { EngineEvent, TransformFlags } from '@scrapper/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_NET_SETTINGS,
  MAX_UNIQUEIZE_BYTES,
  checkHtmlFile,
  restorePhp,
  runUniqueize,
  seededRng,
  shiftColor,
} from '../../src';

const OFF = {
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
} satisfies TransformFlags;

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'scrapper-unq-edges-'));
});
afterAll(() => rm(dir, { recursive: true, force: true }));

function job(files: string[], outputDir: string) {
  return {
    input: {
      files,
      outputDir,
      options: { transforms: OFF, linkPlaceholder: '{offer}', onCollision: 'overwrite' as const },
    },
    net: DEFAULT_NET_SETTINGS,
  };
}

describe('uniqueize pipeline edge cases', () => {
  it('skips a file listed twice and reports decoding warnings', async () => {
    const file = join(dir, 'a.html');
    await writeFile(file, '<meta charset="nope-9"><p>x</p>');
    const events: EngineEvent[] = [];
    const out = join(dir, 'out-dup');
    const r = await runUniqueize(job([file, file], out), {
      rng: seededRng(1),
      emit: (e) => events.push(e),
    });
    expect(r.status).toBe('succeeded');
    expect(r.summary).toMatchObject({ files: 1, filesFailed: 0 });
    expect(r.summary.warnings).toEqual(['a.html: Unknown encoding nope-9; decoded as UTF-8']);
    expect(events).toContainEqual({
      type: 'log',
      level: 'info',
      message: `Skipped duplicate ${file}`,
    });
    expect(await readdir(out)).toEqual(['a-unique.html']);
  });

  it('works without a context (crypto RNG, no events)', async () => {
    const file = join(dir, 'b.html');
    await writeFile(file, '<p>y</p>');
    const r = await runUniqueize(job([file], join(dir, 'out-noctx')));
    expect(r.status).toBe('succeeded');
  });

  it('fails the whole job when the output folder cannot be created', async () => {
    const blocker = join(dir, 'blocker');
    await writeFile(blocker, '');
    const r = await runUniqueize(job([join(dir, 'b.html')], join(blocker, 'out')));
    expect(r.status).toBe('failed');
    expect(r.error?.code).toBe('FS_ERROR');
  });

  it('fails with the first file error when no file can be uniqueized', async () => {
    const r = await runUniqueize(job([join(dir, 'missing.html')], join(dir, 'out-missing')));
    expect(r.status).toBe('failed');
    expect(r.error?.message).toMatch(/^No file could be uniqueized: /);
  });

  it('cancels during a file without writing it', async () => {
    const file = join(dir, 'c.html');
    await writeFile(file, '<p>z</p>');
    const ac = new AbortController();
    const out = join(dir, 'out-cancel');
    const r = await runUniqueize(job([file], out), {
      rng: seededRng(1),
      signal: ac.signal,
      // Abort once the document has been transformed, before it is written.
      emit: (e) => {
        if (e.type === 'progress' && e.ratio > 0) ac.abort();
      },
    });
    expect(r.status).toBe('cancelled');
    expect(await readdir(out)).toEqual([]);
  });
});

describe('file validation edge cases', () => {
  it('rejects folders and files over the size limit', async () => {
    const folder = join(dir, 'folder.html');
    await mkdir(folder);
    expect(await checkHtmlFile(folder)).toMatchObject({ ok: false, reason: 'not-file' });
    const big = join(dir, 'big.html');
    await writeFile(big, '');
    await truncate(big, MAX_UNIQUEIZE_BYTES + 1);
    expect(await checkHtmlFile(big)).toMatchObject({ ok: false, reason: 'too-large' });
  });
});

describe('PHP and colour edge cases', () => {
  it('keeps tokens whose block index is unknown', () => {
    expect(restorePhp('<!--scrapper-php:7-->', ['<?php a ?>'])).toEqual({
      text: '<!--scrapper-php:7-->',
      missing: 1,
    });
  });

  it('shifts colours with alpha and rejects non-colours', () => {
    expect(shiftColor('rgba(0, 0, 0, 0.5)', 2)).toBe('#02020280');
    expect(shiftColor('#ffffff', 3)).toBe('#ffffff');
    expect(shiftColor('nonsense', 1)).toBeNull();
  });
});
