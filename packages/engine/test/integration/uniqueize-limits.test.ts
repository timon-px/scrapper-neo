import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  entryPath,
  extractZip,
  inspectFolder,
  inspectZip,
  readFolder,
  readZip,
  writeFolder,
  writeZip,
} from '../../src/uniqueize/archive';
import { markEncrypted, patchName, writeSite, writeZip as zipTo, zipBytes } from '../helpers/site';

// Small limits, so every limit can be crossed with a few bytes.
vi.mock('../../src/uniqueize/constants', async (original) => ({
  ...(await original<object>()),
  MAX_SITE_FILES: 3,
  MAX_SITE_BYTES: 100,
  MAX_ARCHIVE_BYTES: 2000,
}));

let dir: string;
let n = 0;
const fresh = () => join(dir, `t${++n}`);

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'scrapper-unq-limits-'));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

const reason = (r: string) => expect.objectContaining({ reason: r });

describe('site limits', () => {
  it('refuses archives with too many files, too many bytes or too large a file', async () => {
    const many = await zipTo(join(fresh(), 'many.zip'), { a: '1', b: '2', c: '3', d: '4' });
    await expect(inspectZip(many)).rejects.toEqual(reason('too-many-files'));
    await expect(readZip(many)).rejects.toEqual(reason('too-many-files'));
    const big = await zipTo(join(fresh(), 'big.zip'), { 'index.html': 'x'.repeat(101) });
    await expect(inspectZip(big)).rejects.toEqual(reason('too-large'));
    await expect(readZip(big)).rejects.toEqual(reason('too-large'));
    const huge = join(fresh(), 'huge.zip');
    await mkdir(join(huge, '..'), { recursive: true });
    await writeFile(huge, Buffer.alloc(2001));
    await expect(inspectZip(huge)).rejects.toEqual(reason('too-large'));
    // The central directory alone can claim more entries than any site may hold.
    const entries = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`d${i}/`, null]));
    const listed = await zipTo(join(fresh(), 'listed.zip'), entries);
    await expect(inspectZip(listed)).rejects.toEqual(reason('too-many-files'));
    await expect(readZip(listed)).rejects.toEqual(reason('too-many-files'));
  });

  it('refuses folders with too many files or bytes', async () => {
    const many = await writeSite(fresh(), { a: '1', b: '2', c: '3', d: '4' });
    await expect(inspectFolder(many)).rejects.toEqual(reason('too-many-files'));
    await expect(readFolder(many)).rejects.toEqual(reason('too-many-files'));
    const big = await writeSite(fresh(), { 'index.html': 'x'.repeat(101) });
    await expect(inspectFolder(big)).rejects.toEqual(reason('too-large'));
    await expect(readFolder(big)).rejects.toEqual(reason('too-large'));
  });
});

describe('reading sources', () => {
  it('tells a missing source from a file or folder of the wrong kind', async () => {
    const site = await writeSite(fresh(), { 'index.html': 'x' });
    const zip = await zipTo(join(fresh(), 's.zip'), { 'index.html': 'x' });
    await expect(inspectZip(join(dir, 'nope.zip'))).rejects.toEqual(reason('missing'));
    await expect(readZip(site)).rejects.toEqual(reason('unsupported'));
    await expect(inspectFolder(join(dir, 'nope'))).rejects.toEqual(reason('missing'));
    await expect(readFolder(zip)).rejects.toEqual(reason('unsupported'));
    const junk = join(fresh(), 'junk.zip');
    await mkdir(join(junk, '..'), { recursive: true });
    await writeFile(junk, 'not a zip at all');
    await expect(inspectZip(junk)).rejects.toEqual(reason('damaged'));
    await expect(readZip(junk)).rejects.toEqual(reason('damaged'));
  });

  it('counts pages and skips folders when inspecting; reads folders as entries', async () => {
    const zip = await zipTo(join(fresh(), 's.zip'), {
      'img/': null,
      'index.html': '<p>x</p>',
      'ru/index.html': 'y',
    });
    expect(await inspectZip(zip)).toEqual({ kind: 'zip', files: 2, size: 9, pages: 2 });
    expect([...(await readZip(zip)).keys()]).toEqual(['img/', 'index.html', 'ru/index.html']);
    const site = await writeSite(fresh(), { 'index.html': 'x', 'img/': null });
    expect([...(await readFolder(site)).keys()]).toEqual(['img/', 'index.html']);
  });

  it('refuses names listed twice, encrypted entries and NUL characters', async () => {
    const twice = join(fresh(), 'twice.zip');
    await mkdir(join(twice, '..'), { recursive: true });
    await writeFile(
      twice,
      patchName(await zipBytes({ 'a.txt': '1', 'b.txt': '2' }), 'b.txt', 'a.txt'),
    );
    await expect(inspectZip(twice)).rejects.toEqual(reason('damaged'));
    await expect(readZip(twice)).rejects.toEqual(reason('damaged'));
    const enc = join(fresh(), 'enc.zip');
    await mkdir(join(enc, '..'), { recursive: true });
    await writeFile(enc, markEncrypted(await zipBytes({ 'index.html': 'x' })));
    await expect(inspectZip(enc)).rejects.toEqual(reason('encrypted'));
    const nul = join(fresh(), 'nul.zip');
    await mkdir(join(nul, '..'), { recursive: true });
    await writeFile(nul, patchName(await zipBytes({ 'ab.txt': '1' }), 'ab.txt', 'a\0.txt'));
    await expect(inspectZip(nul)).rejects.toEqual(reason('unsafe-path'));
  });

  it('stops reading when the job is cancelled', async () => {
    const ctl = new AbortController();
    ctl.abort();
    const zip = await zipTo(join(fresh(), 's.zip'), { 'index.html': 'x' });
    await expect(readZip(zip, ctl.signal)).rejects.toMatchObject({ code: 'CANCELLED' });
    const site = await writeSite(fresh(), { 'index.html': 'x' });
    await expect(readFolder(site, ctl.signal)).rejects.toMatchObject({ code: 'CANCELLED' });
  });
});

describe('unpacking for the preview', () => {
  it('writes the files one by one, with the same limits and checks as reading', async () => {
    const zip = await zipTo(join(fresh(), 's.zip'), {
      'img/': null,
      'index.html': 'hi',
      'ru/index.html': 'ru',
    });
    const out = fresh();
    await extractZip(zip, out);
    expect(await readFile(join(out, 'ru', 'index.html'), 'utf8')).toBe('ru');
    expect((await readdir(out)).sort()).toEqual(['img', 'index.html', 'ru']);
    const many = await zipTo(join(fresh(), 'many.zip'), { a: '1', b: '2', c: '3', d: '4' });
    await expect(extractZip(many, fresh())).rejects.toEqual(reason('too-many-files'));
    const big = await zipTo(join(fresh(), 'big.zip'), { 'index.html': 'x'.repeat(101) });
    await expect(extractZip(big, fresh())).rejects.toEqual(reason('too-large'));
    const twice = join(fresh(), 'twice.zip');
    await mkdir(join(twice, '..'), { recursive: true });
    await writeFile(
      twice,
      patchName(await zipBytes({ 'a.txt': '1', 'b.txt': '2' }), 'b.txt', 'a.txt'),
    );
    await expect(extractZip(twice, fresh())).rejects.toEqual(reason('damaged'));
    const enc = join(fresh(), 'enc.zip');
    await mkdir(join(enc, '..'), { recursive: true });
    await writeFile(enc, markEncrypted(await zipBytes({ 'index.html': 'x' })));
    await expect(extractZip(enc, fresh())).rejects.toEqual(reason('encrypted'));
    const ctl = new AbortController();
    ctl.abort();
    await expect(extractZip(zip, fresh(), ctl.signal)).rejects.toMatchObject({ code: 'CANCELLED' });
  });
});

describe('writing results', () => {
  it('keeps every entry inside the target', () => {
    const root = join(dir, 'root');
    expect(entryPath(root, 'a/b.txt')).toBe(join(root, 'a', 'b.txt'));
    for (const bad of ['', '/', '../x', 'a/../../x']) {
      expect(() => entryPath(root, bad)).toThrow(/unsafe entry name/);
    }
  });

  it('replaces an existing folder in one step and leaves no temp folders', async () => {
    const parent = fresh();
    const target = await writeSite(join(parent, 'out'), { 'old.txt': 'old' });
    await writeFolder(target, new Map<string, Buffer | null>([['new.txt', Buffer.from('new')]]));
    expect(await readdir(target)).toEqual(['new.txt']);
    expect(await readdir(parent)).toEqual(['out']);
  });

  it('refuses names that differ only in case where the disk ignores case', async () => {
    if (process.platform !== 'win32' && process.platform !== 'darwin') return;
    const entries = new Map<string, Buffer | null>([
      ['Img/a.png', Buffer.from('A')],
      ['img/a.png', Buffer.from('a')],
    ]);
    await expect(writeFolder(join(fresh(), 'out'), entries)).rejects.toThrow(/differ only in case/);
  });

  it('reports a write that fails and leaves nothing behind', async () => {
    const parent = fresh();
    await mkdir(parent, { recursive: true });
    const blocker = join(parent, 'file');
    await writeFile(blocker, 'x');
    const entries = new Map<string, Buffer | null>([['index.html', Buffer.from('x')]]);
    await expect(writeFolder(join(blocker, 'out'), entries)).rejects.toMatchObject({
      code: 'FS_ERROR',
    });
    await expect(writeZip(join(blocker, 'out.zip'), entries)).rejects.toMatchObject({
      code: 'FS_ERROR',
    });
    expect(await readdir(parent)).toEqual(['file']);
    expect(await readFile(blocker, 'utf8')).toBe('x');
  });
});
