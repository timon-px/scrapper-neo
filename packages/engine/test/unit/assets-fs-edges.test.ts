// Edge cases of asset classification, downloading, the registry, file names and file writes.
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AssetRegistry,
  EngineError,
  checkDirectory,
  downloadAssets,
  fileNameFromUrl,
  removeQuietly,
  typeFromExtension,
  typeFromMime,
  writeFileAtomic,
  type AssetEntry,
  type NetClient,
} from '../../src';

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'scrapper-edges-'));
});
afterAll(() => rm(dir, { recursive: true, force: true }));

describe('classification edge cases', () => {
  it('ignores empty MIME types and unknown extensions', () => {
    expect(typeFromMime(' ; charset=utf-8')).toBeUndefined();
    expect(typeFromMime('application/x-font-ttf')).toBe('font');
    expect(typeFromExtension('https://s.test/file.zzzunknown')).toBeUndefined();
    // Not a URL: the path part before ? and # is used.
    expect(typeFromExtension('img/a.png?v=1#x')).toBe('image');
  });
});

describe('file name edge cases', () => {
  it('handles non-URLs, unknown content types and names that truncate to nothing', () => {
    expect(fileNameFromUrl('not a url/pic.png', 'image')).toBe('pic.png');
    expect(fileNameFromUrl('https://s.test/blob', 'asset', 'application/x-unknown-thing')).toBe(
      'blob',
    );
    // SCR-ASSET-4 trims dashes and dots from both ends before splitting off the extension.
    expect(fileNameFromUrl('https://s.test/---.png', 'image')).toBe('png');
  });
});

describe('registry', () => {
  it('fills in a missing type hint on a later reference', () => {
    const r = new AssetRegistry();
    r.register('https://s.test/a', undefined, 0, 'https://s.test/');
    const e = r.register('https://s.test/a#x', 'image', 1, 'https://s.test/');
    expect(e.typeHint).toBe('image');
    expect([...e.referencedBy]).toEqual([0, 1]);
    expect(r.register('https://s.test/a', 'font', 2, 'https://s.test/').typeHint).toBe('image');
  });
});

describe('download edge cases', () => {
  const entries = () => {
    const r = new AssetRegistry();
    return [
      r.register('https://s.test/a.png', 'image', 0, 'https://s.test/'),
      r.register('https://s.test/b.png', 'image', 0, 'https://s.test/'),
    ];
  };

  it('records thrown errors with their attempt counts', async () => {
    const [a, b] = entries() as [AssetEntry, AssetEntry];
    const done: string[] = [];
    await downloadAssets([a, b], {
      net: {
        download: (url: string) =>
          url.endsWith('a.png')
            ? Promise.reject('plain failure')
            : Promise.reject(new EngineError('NETWORK_ERROR', 'slow')),
      } as unknown as NetClient,
      tmpDir: dir,
      onDone: (e) => done.push(e.url),
    });
    expect(a).toMatchObject({ status: 'failed', error: 'plain failure', attempts: 1 });
    expect(b).toMatchObject({ status: 'failed', error: 'slow', attempts: 1 });
    expect(done).toHaveLength(2);
  });

  it('throws CANCELLED when the signal is aborted, and rethrows cancellation', async () => {
    const ac = new AbortController();
    ac.abort();
    await expect(
      downloadAssets(entries(), {
        net: { download: () => Promise.reject(new Error('x')) } as unknown as NetClient,
        tmpDir: dir,
        signal: ac.signal,
        onDone: () => undefined,
      }),
    ).rejects.toMatchObject({ code: 'CANCELLED' });
    await expect(
      downloadAssets(entries(), {
        net: {
          download: () => Promise.reject(new EngineError('CANCELLED', 'stop')),
        } as unknown as NetClient,
        tmpDir: dir,
        onDone: () => undefined,
      }),
    ).rejects.toMatchObject({ code: 'CANCELLED' });
  });
});

describe('file system edge cases', () => {
  it('reports a failed atomic write as FS_ERROR and leaves no temp file', async () => {
    const file = join(dir, 'plain-file');
    await writeFile(file, 'x');
    // The parent "folder" is a file, so the write cannot succeed.
    await expect(writeFileAtomic(join(file, 'child.txt'), 'y')).rejects.toMatchObject({
      code: 'FS_ERROR',
    });
    const target = join(dir, 'sub', 'dir-target');
    await writeFileAtomic(join(target, 'x.txt'), 'x');
    // Renaming a file over a directory fails.
    await expect(writeFileAtomic(target, 'z')).rejects.toBeInstanceOf(EngineError);
    expect((await readdir(join(dir, 'sub'))).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });

  it('a file is not a usable output folder; removing a missing path is quiet', async () => {
    const file = join(dir, 'not-a-dir');
    await writeFile(file, '');
    expect(await checkDirectory(file)).toEqual({
      exists: false,
      writable: false,
      creatable: false,
    });
    // Nor is any folder below a file.
    expect((await checkDirectory(join(file, 'sub'))).creatable).toBe(false);
    await expect(removeQuietly(join(dir, 'missing', 'deeper'))).resolves.toBeUndefined();
  });
});
