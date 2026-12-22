import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { access, mkdir, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { EngineError } from '../errors';

/** Writes a file atomically: write to a temp file in the same folder, then rename. */
export async function writeFileAtomic(path: string, data: string | Uint8Array): Promise<void> {
  const tmp = `${path}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(tmp, data);
    await rename(tmp, path);
  } catch (e) {
    await unlink(tmp).catch(() => undefined);
    throw new EngineError('FS_ERROR', `Couldn't write ${path}.`, {
      cause: e instanceof Error ? e.message : String(e),
    });
  }
}

export async function ensureDir(path: string): Promise<void> {
  await mkdir(path, { recursive: true });
}

export async function removeQuietly(path: string): Promise<void> {
  await rm(path, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
}

export async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

/** SCR-IN-2: exists, is a directory, and is writable (create and delete a temp file). */
export async function checkDirectory(
  path: string,
): Promise<{ exists: boolean; writable: boolean }> {
  try {
    const s = await stat(path);
    if (!s.isDirectory()) return { exists: false, writable: false };
  } catch {
    return { exists: false, writable: false };
  }
  const probe = resolve(path, `.scrapper-write-test-${randomBytes(4).toString('hex')}`);
  try {
    await access(path, constants.W_OK);
    await writeFile(probe, '');
    await unlink(probe);
    return { exists: true, writable: true };
  } catch {
    await unlink(probe).catch(() => undefined);
    return { exists: true, writable: false };
  }
}

/** True when `child` is `root` itself or inside it. */
export function isInside(root: string, child: string): boolean {
  const rel = relative(resolve(root), resolve(child));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel) && !rel.startsWith(`..${sep}`));
}

/** Joins path segments under `root` and refuses any result that escapes it. */
export function safeJoin(root: string, ...segments: string[]): string {
  const full = resolve(root, ...segments);
  if (!isInside(root, full)) {
    throw new EngineError('PERMISSION_DENIED', 'A file name tried to escape the output folder.', {
      root,
      segments,
    });
  }
  return full;
}
