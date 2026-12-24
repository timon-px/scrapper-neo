import { mkdir, mkdtemp, readdir, readFile, rm, stat, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  extractForPreview,
  findSiteIndex,
  removePreviewDir,
  removeStalePreviewDirs,
} from '../../src/main/preview/sites';
import { writeSite, writeZip } from '../../../../packages/engine/test/helpers/site';

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'scrapper-prev-sites-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('previewing uniqueized copies', () => {
  it('opens on the shallowest index.html, also inside a wrapping folder', async () => {
    const flat = await writeSite(join(root, 'flat'), {
      'index.html': 'top',
      'about/index.html': 'about',
    });
    expect(await findSiteIndex(flat)).toBe(join(flat, 'index.html'));
    const wrapped = await writeSite(join(root, 'wrapped'), {
      '.hidden/index.html': 'no',
      'b/site/index.html': 'deep',
      'a/index.html': 'shallow',
    });
    expect(await findSiteIndex(wrapped)).toBe(join(wrapped, 'a', 'index.html'));
    const none = await writeSite(join(root, 'none'), { 'page.html': 'x' });
    expect(await findSiteIndex(none)).toBeNull();
    expect(await findSiteIndex(join(root, 'missing'))).toBeNull();
  });

  it('unpacks an archive copy into a temporary folder and removes it', async () => {
    const zip = await writeZip(join(root, 'offer-unique.zip'), {
      'offer/index.html': '<p>Offer</p>',
      'offer/css/site.css': 'p{}',
    });
    const dir = await extractForPreview(zip, root);
    expect(await readFile(join(dir, 'offer', 'index.html'), 'utf8')).toBe('<p>Offer</p>');
    expect(await findSiteIndex(dir)).toBe(join(dir, 'offer', 'index.html'));
    await removePreviewDir(dirname(dir));
    await expect(stat(dirname(dir))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('leaves nothing behind when an archive is unreadable', async () => {
    const bad = join(root, 'bad.zip');
    await writeSite(root, { 'bad.zip': 'not a zip' });
    await expect(extractForPreview(bad, root)).rejects.toThrow();
    const left = await readdir(root);
    expect(left.filter((n) => n.startsWith('scrapper-preview-'))).toEqual([]);
  });

  it('refuses names that differ only in case where the disk cannot tell them apart', async () => {
    const twin = await writeZip(join(root, 'twin.zip'), {
      'index.html': 'x',
      'a.css': '1',
      'A.css': '2',
    });
    if (process.platform === 'win32' || process.platform === 'darwin') {
      await expect(extractForPreview(twin, root)).rejects.toThrow();
    } else {
      await expect(extractForPreview(twin, root)).resolves.toBeTruthy();
    }
  });

  it('clears preview folders left by a crash, but not recent ones', async () => {
    const old = join(root, 'scrapper-preview-old');
    const recent = join(root, 'scrapper-preview-new');
    const other = join(root, 'something-else');
    for (const d of [old, recent, other]) await mkdir(join(d, 'site'), { recursive: true });
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    await utimes(old, dayAgo, dayAgo);
    await utimes(other, dayAgo, dayAgo);
    expect(await removeStalePreviewDirs(root)).toBe(1);
    expect((await readdir(root)).sort()).toEqual(['scrapper-preview-new', 'something-else']);
    expect(await removeStalePreviewDirs(join(root, 'missing'))).toBe(0);
  });
});
