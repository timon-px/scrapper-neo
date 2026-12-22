import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as fc from 'fast-check';
import { afterAll, describe, expect, it } from 'vitest';
import {
  NameAllocator,
  checkDirectory,
  prepareOutputDirectory,
  fileNameFromUrl,
  isInside,
  safeJoin,
  sanitizeSegment,
  splitExt,
  writeFileAtomic,
} from '../../src';

describe('fileNameFromUrl (SCR-ASSET-4)', () => {
  it('uses the decoded last path segment', () => {
    expect(fileNameFromUrl('https://x.test/img/logo.png', 'image')).toBe('logo.png');
    expect(fileNameFromUrl('https://x.test/img/my%20logo.png', 'image')).toBe('my-logo.png');
    expect(fileNameFromUrl('https://x.test/img/%E0%A4%A.png', 'image')).toBe('E0-A4-A.png');
  });

  it('ignores the query and fragment', () => {
    expect(fileNameFromUrl('https://x.test/a/pic.jpg?v=1#x', 'image')).toBe('pic.jpg');
  });

  it('turns a directory URL into file or file.<ext>', () => {
    expect(fileNameFromUrl('https://x.test/img/', 'asset')).toBe('file');
    expect(fileNameFromUrl('https://x.test/img/', 'image', 'image/png')).toBe('file.png');
  });

  it('sanitises unsafe characters', () => {
    expect(sanitizeSegment('a b**c..')).toBe('a-b-c');
    expect(sanitizeSegment('--..--')).toBe('file');
    expect(fileNameFromUrl('https://x.test/%2E%2E%2Fetc%2Fpasswd', 'asset')).toBe('etc-passwd');
  });

  it('infers missing extensions', () => {
    expect(fileNameFromUrl('https://x.test/css2?family=X', 'stylesheet', 'text/css')).toBe(
      'css2.css',
    );
    expect(fileNameFromUrl('https://x.test/bundle', 'script')).toBe('bundle.js');
    expect(fileNameFromUrl('https://x.test/photo', 'image', 'image/webp; q=1')).toBe('photo.webp');
    expect(fileNameFromUrl('https://x.test/blob', 'asset')).toBe('blob');
  });

  it('enforces .css on stylesheets', () => {
    expect(fileNameFromUrl('https://x.test/style.php', 'stylesheet')).toBe('style.php.css');
    expect(fileNameFromUrl('https://x.test/style.CSS', 'stylesheet')).toBe('style.CSS');
  });

  it('truncates to 100 characters', () => {
    const name = fileNameFromUrl(`https://x.test/${'a'.repeat(150)}.png`, 'image');
    expect(name.length).toBe(100);
    expect(name.endsWith('.png')).toBe(true);
  });

  it('prefixes Windows reserved names', () => {
    expect(fileNameFromUrl('https://x.test/con.png', 'image')).toBe('_con.png');
    expect(fileNameFromUrl('https://x.test/LPT1', 'asset')).toBe('_LPT1');
    expect(fileNameFromUrl('https://x.test/console.png', 'image')).toBe('console.png');
  });

  it('splits extensions of 1–10 alphanumerics only', () => {
    expect(splitExt('a.tar.gz')).toEqual({ base: 'a.tar', ext: 'gz' });
    expect(splitExt('a.verylongextension')).toEqual({ base: 'a.verylongextension', ext: '' });
    expect(splitExt('.htaccess')).toEqual({ base: '.htaccess', ext: '' });
  });
});

describe('NameAllocator (SCR-ASSET-3)', () => {
  it('is unique per folder, case-insensitively, with _n suffixes', () => {
    const a = new NameAllocator();
    expect(a.reserve('assets', 'logo.png')).toBe('logo.png');
    expect(a.reserve('assets', 'LOGO.png')).toBe('LOGO_1.png');
    expect(a.reserve('assets', 'logo.png')).toBe('logo_2.png');
    expect(a.reserve('fonts', 'logo.png')).toBe('logo.png');
    expect(a.reserve('assets', 'file')).toBe('file');
    expect(a.reserve('assets', 'file')).toBe('file_1');
  });
});

describe('fs helpers', () => {
  const dirs: string[] = [];
  afterAll(async () => {
    await Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true })));
  });

  it('writes atomically and leaves no temp files', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'scrapper-'));
    dirs.push(dir);
    const target = join(dir, 'sub', 'index.html');
    await writeFileAtomic(target, 'one');
    await writeFileAtomic(target, 'two');
    expect(await readFile(target, 'utf8')).toBe('two');
    expect(await readdir(join(dir, 'sub'))).toEqual(['index.html']);
  });

  it('checks that a directory exists and is writable', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'scrapper-'));
    dirs.push(dir);
    expect(await checkDirectory(dir)).toEqual({ exists: true, writable: true, creatable: true });
    // Missing, under a writable folder: the app may create it (also several levels deep).
    expect(await checkDirectory(join(dir, 'missing'))).toEqual({
      exists: false,
      writable: false,
      creatable: true,
    });
    expect((await checkDirectory(join(dir, 'a', 'b', 'c'))).creatable).toBe(true);
    // Relative or empty paths are never created.
    expect((await checkDirectory('relative/folder')).creatable).toBe(false);
    expect((await checkDirectory('  ')).creatable).toBe(false);
  });

  it('creates a missing output folder only when it is creatable', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'scrapper-'));
    dirs.push(dir);
    const target = join(dir, 'new', 'deeper');
    expect(await prepareOutputDirectory(target)).toEqual({
      exists: true,
      writable: true,
      created: true,
    });
    expect((await stat(target)).isDirectory()).toBe(true);
    // Already there: nothing is created.
    expect((await prepareOutputDirectory(target)).created).toBe(false);
    // Under a file: refused, nothing is created.
    const file = join(dir, 'a-file');
    await writeFile(file, '');
    expect(await prepareOutputDirectory(join(file, 'x'))).toEqual({
      exists: false,
      writable: false,
      created: false,
    });
  });

  it('never lets a URL-derived name escape the root (property)', () => {
    const root = join(tmpdir(), 'job-root');
    fc.assert(
      fc.property(
        fc.string(),
        fc.constantFrom('image', 'stylesheet', 'script', 'asset', 'font'),
        (s, type) => {
          const name = fileNameFromUrl(`https://x.test/${encodeURIComponent(s)}`, type);
          const full = safeJoin(root, 'assets', name);
          return (
            isInside(root, full) &&
            !name.includes('/') &&
            !name.includes('\\') &&
            name.length <= 100
          );
        },
      ),
    );
  });

  it('safeJoin refuses traversal', () => {
    expect(() => safeJoin('/root', '..', 'etc')).toThrow();
  });
});
