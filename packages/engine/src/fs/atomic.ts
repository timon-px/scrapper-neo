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

/** A directory accepts new files: create and delete a temp file in it. */
async function canWriteIn(dir: string): Promise<boolean> {
  const probe = resolve(dir, `.scrapper-write-test-${randomBytes(4).toString('hex')}`);
  try {
    await access(dir, constants.W_OK);
    await writeFile(probe, '');
    await unlink(probe);
    return true;
  } catch {
    await unlink(probe).catch(() => undefined);
    return false;
  }
}

async function isDirectory(path: string): Promise<boolean | null> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return null;
  }
}

/**
 * SCR-IN-2: exists, is a directory, and is writable (create and delete a temp file).
 * `creatable`: a missing folder that the app may create before a job starts: the path is
 * absolute and its nearest existing ancestor is a writable directory (not a file, not a
 * missing drive).
 */
export async function checkDirectory(
  path: string,
): Promise<{ exists: boolean; writable: boolean; creatable: boolean }> {
  const self = await isDirectory(path);
  if (self === true) {
    const writable = await canWriteIn(path);
    return { exists: true, writable, creatable: writable };
  }
  if (self === false || !path.trim() || !isAbsolute(path)) {
    return { exists: false, writable: false, creatable: false };
  }
  let ancestor = dirname(resolve(path));
  for (;;) {
    const kind = await isDirectory(ancestor);
    if (kind !== null) {
      const creatable = kind && (await canWriteIn(ancestor));
      return { exists: false, writable: false, creatable };
    }
    const up = dirname(ancestor);
    if (up === ancestor) return { exists: false, writable: false, creatable: false };
    ancestor = up;
  }
}

/**
 * Creates the output folder when it is missing but creatable, then checks it again.
 * Returns the final state, so callers report "doesn't exist" / "can't write" as before.
 */
export async function prepareOutputDirectory(
  path: string,
): Promise<{ exists: boolean; writable: boolean; created: boolean }> {
  const check = await checkDirectory(path);
  if (check.exists || !check.creatable) {
    return { exists: check.exists, writable: check.writable, created: false };
  }
  try {
    await ensureDir(path);
  } catch {
    return { exists: false, writable: false, created: false };
  }
  const after = await checkDirectory(path);
  return { exists: after.exists, writable: after.writable, created: after.exists };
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
