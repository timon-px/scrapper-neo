import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { extractForPreview, findSiteIndex, removePreviewDir } from '../../src/main/preview/sites';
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
});
