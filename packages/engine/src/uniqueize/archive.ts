import { randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { lstat, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { SiteProblem } from '@scrapper/contracts';
import yauzl, { type Entry, type ZipFile } from 'yauzl';
import yazl from 'yazl';
import { EngineError, message } from '../errors';
import {
  INDEX_FILE,
  MAX_ARCHIVE_BYTES,
  MAX_SITE_BYTES,
  MAX_SITE_FILES,
  STORED_EXTENSIONS,
} from './constants';
import { ArchiveProcessingError, splitFileExt } from './paths';
import type { SiteEntries } from './site';

/** A source that can't be read safely; `reason` is what the Uniqueize screen shows. */
export class SiteSourceError extends ArchiveProcessingError {
  constructor(
    readonly reason: SiteProblem,
    message: string,
  ) {
    super(message);
    this.name = 'SiteSourceError';
  }
}

export const SITE_MESSAGES: Record<SiteProblem, string> = {
  missing: "This folder or file doesn't exist",
  unreadable: "Scrapper can't read it",
  unsupported: 'Choose a folder or a .zip archive',
  'not-zip': 'Only .zip archives are supported',
  'no-index': 'No index.html inside',
  'too-large': 'Larger than 512 MB',
  'too-many-files': 'More than 20,000 files',
  damaged: "This archive is damaged or isn't a zip file",
  encrypted: "Password-protected archives aren't supported",
  'unsafe-path': 'The archive has files that point outside it',
  link: 'Contains a link to another location; links are not followed',
  duplicate: 'Already in the list',
  nested: 'Inside another site in the list',
};

const fail = (reason: SiteProblem, detail?: string): never => {
  throw new SiteSourceError(
    reason,
    detail ? `${SITE_MESSAGES[reason]}: ${detail}` : SITE_MESSAGES[reason],
  );
};

const isIndexName = (name: string) => name === INDEX_FILE || name.endsWith(`/${INDEX_FILE}`);

/** What a source holds, for the list on the Uniqueize screen. */
export interface SiteSummary {
  kind: 'folder' | 'zip';
  files: number;
  size: number;
  pages: number;
}

// ── zip ────────────────────────────────────────────────────────────────────

function openZip(path: string): Promise<ZipFile> {
  return new Promise((res, rej) => {
    yauzl.open(
      path,
      { lazyEntries: true, autoClose: false, validateEntrySizes: true, strictFileNames: false },
      (err, zip) => (err || !zip ? rej(err ?? new Error('no zip')) : res(zip)),
    );
  });
}

/** Maps yauzl's errors: unsafe names, damage and encryption each get their own reason. */
function zipError(e: unknown): SiteSourceError {
  if (e instanceof SiteSourceError) return e;
  const msg = e instanceof Error ? e.message : String(e);
  if (/absolute path|relative path|invalid characters/i.test(msg)) {
    return new SiteSourceError('unsafe-path', SITE_MESSAGES['unsafe-path']);
  }
  if (/encrypted/i.test(msg)) return new SiteSourceError('encrypted', SITE_MESSAGES.encrypted);
  return new SiteSourceError('damaged', SITE_MESSAGES.damaged);
}

/** Walks the central directory; `onEntry` may return a promise (it reads the entry). */
async function eachEntry(
  zip: ZipFile,
  onEntry: (entry: Entry) => Promise<void> | void,
): Promise<void> {
  await new Promise<void>((res, rej) => {
    let failed = false;
    const stop = (e: unknown) => {
      if (failed) return;
      failed = true;
      rej(e);
    };
    zip.on('error', stop);
    zip.on('end', () => res());
    zip.on('entry', (entry: Entry) => {
      Promise.resolve()
        .then(() => onEntry(entry))
        .then(() => zip.readEntry(), stop);
    });
    zip.readEntry();
  });
}

function checkEntryName(name: string, seen: Set<string>): void {
  if (name.includes('\0')) fail('unsafe-path');
  if (seen.has(name)) fail('damaged', `${name} is listed twice`);
  seen.add(name);
}

async function zipFileSize(path: string): Promise<number> {
  let s;
  try {
    s = await stat(path);
  } catch {
    return fail('missing');
  }
  if (!s.isFile()) fail('unsupported');
  if (s.size > MAX_ARCHIVE_BYTES) fail('too-large');
  return s.size;
}

/** Reads the archive's directory only (no data): counts, sizes and whether index.html is there. */
export async function inspectZip(path: string): Promise<SiteSummary> {
  await zipFileSize(path);
  let zip: ZipFile;
  try {
    zip = await openZip(path);
  } catch (e) {
    throw zipError(e);
  }
  const summary: SiteSummary = { kind: 'zip', files: 0, size: 0, pages: 0 };
  const seen = new Set<string>();
  try {
    if (zip.entryCount > MAX_SITE_FILES * 2) fail('too-many-files');
    await eachEntry(zip, (entry) => {
      checkEntryName(entry.fileName, seen);
      if (entry.fileName.endsWith('/')) return;
      if (entry.isEncrypted()) fail('encrypted');
      summary.files++;
      summary.size += entry.uncompressedSize;
      if (isIndexName(entry.fileName)) summary.pages++;
      if (summary.files > MAX_SITE_FILES) fail('too-many-files');
      if (summary.size > MAX_SITE_BYTES) fail('too-large');
    });
  } catch (e) {
    throw zipError(e);
  } finally {
    zip.close();
  }
  return summary;
}

function readEntry(zip: ZipFile, entry: Entry): Promise<Buffer> {
  return new Promise((res, rej) => {
    zip.openReadStream(entry, (err, stream) => {
      if (err || !stream) return rej(err ?? new Error('no stream'));
      const chunks: Buffer[] = [];
      stream.on('data', (c: Buffer) => chunks.push(c));
      stream.on('error', rej);
      stream.on('end', () => res(Buffer.concat(chunks)));
    });
  });
}

/**
 * Reads every entry, in order, into memory. Names are checked by yauzl (no absolute paths, no
 * `..`; backslashes become `/`) and sizes are verified while inflating, so a header that
 * understates a file's size fails instead of filling memory.
 */
export async function readZip(path: string, signal?: AbortSignal): Promise<SiteEntries> {
  await zipFileSize(path);
  let zip: ZipFile;
  try {
    zip = await openZip(path);
  } catch (e) {
    throw zipError(e);
  }
  const entries: SiteEntries = new Map();
  const seen = new Set<string>();
  let files = 0;
  let total = 0;
  try {
    if (zip.entryCount > MAX_SITE_FILES * 2) fail('too-many-files');
    await eachEntry(zip, async (entry) => {
      if (signal?.aborted) throw new EngineError('CANCELLED', message('errors.cancelled'));
      checkEntryName(entry.fileName, seen);
      if (entry.fileName.endsWith('/')) {
        entries.set(entry.fileName, null);
        return;
      }
      if (entry.isEncrypted()) fail('encrypted');
      files++;
      total += entry.uncompressedSize;
      if (files > MAX_SITE_FILES) fail('too-many-files');
      if (total > MAX_SITE_BYTES) fail('too-large');
      entries.set(entry.fileName, await readEntry(zip, entry));
    });
  } catch (e) {
    if (e instanceof EngineError) throw e;
    throw zipError(e);
  } finally {
    zip.close();
  }
  return entries;
}

function openEntry(zip: ZipFile, entry: Entry): Promise<NodeJS.ReadableStream> {
  return new Promise((res, rej) => {
    zip.openReadStream(entry, (err, stream) =>
      err || !stream ? rej(err ?? new Error('no stream')) : res(stream),
    );
  });
}

/**
 * Unpacks the archive into `dest` one entry at a time, with readZip's checks (names, counts,
 * sizes verified while inflating), so memory holds one entry's chunks, never the whole site.
 * For the preview of a zipped copy; `dest` is a new folder the caller removes on failure.
 */
export async function extractZip(path: string, dest: string, signal?: AbortSignal): Promise<void> {
  await zipFileSize(path);
  let zip: ZipFile;
  try {
    zip = await openZip(path);
  } catch (e) {
    throw zipError(e);
  }
  const seen = new Set<string>();
  const folded = new Set<string>();
  let files = 0;
  let total = 0;
  try {
    if (zip.entryCount > MAX_SITE_FILES * 2) fail('too-many-files');
    await mkdir(dest, { recursive: true });
    await eachEntry(zip, async (entry) => {
      if (signal?.aborted) throw new EngineError('CANCELLED', message('engine.previewCancelled'));
      checkEntryName(entry.fileName, seen);
      const target = entryPath(dest, entry.fileName);
      if (entry.fileName.endsWith('/')) {
        await mkdir(target, { recursive: true });
        return;
      }
      if (entry.isEncrypted()) fail('encrypted');
      if (caseInsensitiveFs) {
        const key = entry.fileName.toLowerCase();
        if (folded.has(key)) fail('damaged', `names differ only in case: ${entry.fileName}`);
        folded.add(key);
      }
      files++;
      total += entry.uncompressedSize;
      if (files > MAX_SITE_FILES) fail('too-many-files');
      if (total > MAX_SITE_BYTES) fail('too-large');
      await mkdir(dirname(target), { recursive: true });
      await pipeline(await openEntry(zip, entry), createWriteStream(target));
    });
  } catch (e) {
    if (e instanceof EngineError) throw e;
    throw zipError(e);
  } finally {
    zip.close();
  }
}

const stored = (name: string) =>
  STORED_EXTENSIONS.has(
    splitFileExt(name.slice(name.lastIndexOf('/') + 1))[1]
      .slice(1)
      .toLowerCase(),
  );

/** Writes the entries, in order, to `path` through a temp file, so a failure leaves nothing. */
export async function writeZip(path: string, entries: SiteEntries): Promise<number> {
  const tmp = `${path}.${randomBytes(6).toString('hex')}.tmp`;
  const zip = new yazl.ZipFile();
  const mtime = new Date();
  for (const [name, value] of entries) {
    if (value === null) zip.addEmptyDirectory(name, { mtime });
    else zip.addBuffer(Buffer.from(value), name, { mtime, compress: !stored(name) });
  }
  zip.end();
  try {
    await mkdir(dirname(path), { recursive: true });
    await pipeline(zip.outputStream, createWriteStream(tmp));
    await rename(tmp, path);
  } catch (e) {
    await rm(tmp, { force: true }).catch(() => undefined);
    throw new EngineError('FS_ERROR', message('engine.couldntWrite', { path }), {
      cause: e instanceof Error ? e.message : String(e),
    });
  }
  return (await stat(path)).size;
}

// ── folders ────────────────────────────────────────────────────────────────

/**
 * Walks a site folder in a stable order (names sorted, folders before their contents).
 * Links (symlinks, junctions) are refused rather than followed, so nothing outside the
 * folder is ever read; `visit` gets each file's relative `/` path.
 */
async function walkFolder(
  root: string,
  visit: (rel: string, abs: string, size: number) => Promise<void> | void,
  onDir?: (rel: string) => void,
  signal?: AbortSignal,
): Promise<void> {
  let s;
  try {
    s = await stat(root);
  } catch {
    return fail('missing');
  }
  if (!s.isDirectory()) fail('unsupported');
  const walk = async (dir: string, rel: string): Promise<void> => {
    if (signal?.aborted) throw new EngineError('CANCELLED', message('errors.cancelled'));
    let names: string[];
    try {
      names = (await readdir(dir)).sort();
    } catch {
      return fail('unreadable', rel || '.');
    }
    for (const name of names) {
      const abs = join(dir, name);
      const childRel = rel ? `${rel}/${name}` : name;
      let info;
      try {
        info = await lstat(abs);
      } catch {
        return fail('unreadable', childRel);
      }
      if (info.isSymbolicLink()) fail('link', childRel);
      if (info.isDirectory()) {
        onDir?.(childRel);
        await walk(abs, childRel);
      } else if (info.isFile()) {
        await visit(childRel, abs, info.size);
      } else {
        fail('unsupported', childRel);
      }
    }
  };
  await walk(root, '');
}

export async function inspectFolder(root: string): Promise<SiteSummary> {
  const summary: SiteSummary = { kind: 'folder', files: 0, size: 0, pages: 0 };
  await walkFolder(root, (rel, _abs, size) => {
    summary.files++;
    summary.size += size;
    if (isIndexName(rel)) summary.pages++;
    if (summary.files > MAX_SITE_FILES) fail('too-many-files');
    if (summary.size > MAX_SITE_BYTES) fail('too-large');
  });
  return summary;
}

export async function readFolder(root: string, signal?: AbortSignal): Promise<SiteEntries> {
  const entries: SiteEntries = new Map();
  let files = 0;
  let total = 0;
  await walkFolder(
    root,
    async (rel, abs, size) => {
      files++;
      total += size;
      if (files > MAX_SITE_FILES) fail('too-many-files');
      if (total > MAX_SITE_BYTES) fail('too-large');
      try {
        entries.set(rel, await readFile(abs));
      } catch {
        fail('unreadable', rel);
      }
    },
    (rel) => entries.set(`${rel}/`, null),
    signal,
  );
  return entries;
}

const caseInsensitiveFs = process.platform === 'win32' || process.platform === 'darwin';

/** Joins an entry name under `root`, refusing anything that would land outside it. */
export function entryPath(root: string, name: string): string {
  const target = resolve(root, ...name.split('/').filter((s) => s !== ''));
  const rel = relative(resolve(root), target);
  if (rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new ArchiveProcessingError(`unsafe entry name: ${name}`);
  }
  return target;
}

/**
 * Writes the entries into a temp folder next to `target`, then moves it into place; an
 * existing `target` (only when replacing) is moved aside first and deleted afterwards.
 */
export async function writeFolder(target: string, entries: SiteEntries): Promise<number> {
  if (caseInsensitiveFs) {
    const seen = new Map<string, string>();
    for (const name of entries.keys()) {
      const key = name.replace(/\/$/, '').toLowerCase();
      const prev = seen.get(key);
      if (prev !== undefined && prev !== name.replace(/\/$/, '')) {
        throw new ArchiveProcessingError(`names differ only in case: ${prev} and ${name}`);
      }
      seen.set(key, name.replace(/\/$/, ''));
    }
  }
  const tag = randomBytes(6).toString('hex');
  const parent = dirname(target);
  const base = target.slice(parent.length + 1);
  const tmp = join(parent, `.${base}.${tag}.tmp`);
  const old = join(parent, `.${base}.${tag}.old`);
  let bytes = 0;
  try {
    await mkdir(tmp, { recursive: true });
    for (const [name, value] of entries) {
      const path = entryPath(tmp, name);
      if (value === null) {
        await mkdir(path, { recursive: true });
        continue;
      }
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, value);
      bytes += value.byteLength;
    }
    let replaced = false;
    try {
      await rename(target, old);
      replaced = true;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
    try {
      await rename(tmp, target);
    } catch (e) {
      if (replaced) await rename(old, target).catch(() => undefined);
      throw e;
    }
    if (replaced) await rm(old, { recursive: true, force: true, maxRetries: 3 });
  } catch (e) {
    await rm(tmp, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
    if (e instanceof ArchiveProcessingError) throw e;
    throw new EngineError('FS_ERROR', message('engine.couldntWrite', { path: target }), {
      cause: e instanceof Error ? e.message : String(e),
    });
  }
  return bytes;
}
