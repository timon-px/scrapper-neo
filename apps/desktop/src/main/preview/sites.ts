import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { readZip, writeFolder } from '@scrapper/engine';

const INDEX = 'index.html';
/** How deep a copy's start page is looked for (an archive often wraps the site in a folder). */
const MAX_DEPTH = 4;

/**
 * The page a uniqueized copy opens on: the shallowest index.html, folders in name order;
 * null when there is none.
 */
export async function findSiteIndex(root: string): Promise<string | null> {
  let level = [root];
  for (let depth = 0; depth <= MAX_DEPTH && level.length; depth++) {
    const next: string[] = [];
    for (const dir of level) {
      let entries;
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      entries.sort((a, b) => a.name.localeCompare(b.name));
      if (entries.some((e) => e.isFile() && e.name === INDEX)) return join(dir, INDEX);
      for (const e of entries) {
        if (e.isDirectory() && !e.name.startsWith('.')) next.push(join(dir, e.name));
      }
    }
    level = next;
  }
  return null;
}

/**
 * Unpacks a uniqueized archive into a new temporary folder for the preview, with the same
 * safe reading as uniqueize (no paths out of the folder, sizes checked). Returns the folder.
 */
export async function extractForPreview(zip: string, tempRoot: string): Promise<string> {
  const dir = await mkdtemp(join(tempRoot, 'scrapper-preview-'));
  try {
    await writeFolder(join(dir, 'site'), await readZip(zip));
    return join(dir, 'site');
  } catch (e) {
    await removePreviewDir(dir);
    throw e;
  }
}

/** Removes a temporary preview folder (the parent of the unpacked site). */
export async function removePreviewDir(dir: string): Promise<void> {
  await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
}
