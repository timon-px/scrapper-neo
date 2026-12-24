import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { extractZip } from '@scrapper/engine';

const INDEX = 'index.html';
const PREFIX = 'scrapper-preview-';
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
  const dir = await mkdtemp(join(tempRoot, PREFIX));
  try {
    await extractZip(zip, join(dir, 'site'));
    return join(dir, 'site');
  } catch (e) {
    await removePreviewDir(dir);
    throw e;
  }
}

/**
 * Removes preview folders a crash or a forced quit left in `tempRoot`. Only those older than
 * `minAgeMs`, so a preview open in another copy of the app (a dev build) is left alone.
 */
export async function removeStalePreviewDirs(
  tempRoot: string,
  minAgeMs = 60 * 60 * 1000,
  now = Date.now(),
): Promise<number> {
  let names: string[];
  try {
    names = (await readdir(tempRoot)).filter((n) => n.startsWith(PREFIX));
  } catch {
    return 0;
  }
  let removed = 0;
  for (const name of names) {
    const dir = join(tempRoot, name);
    const s = await stat(dir).catch(() => null);
    if (!s?.isDirectory() || now - s.mtimeMs < minAgeMs) continue;
    await removePreviewDir(dir);
    removed++;
  }
  return removed;
}

/** Removes a temporary preview folder (the parent of the unpacked site). */
export async function removePreviewDir(dir: string): Promise<void> {
  await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
}
