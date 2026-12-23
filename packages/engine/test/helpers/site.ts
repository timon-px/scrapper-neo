import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import yazl from 'yazl';

/** A site as `name → text` (a trailing `/` and `null` make a directory entry). */
export type SiteFiles = Record<string, string | Buffer | null>;

/** Builds a zip in memory, entries in the given order. */
export async function zipBytes(files: SiteFiles): Promise<Buffer> {
  const zip = new yazl.ZipFile();
  for (const [name, value] of Object.entries(files)) {
    if (value === null) zip.addEmptyDirectory(name);
    else zip.addBuffer(Buffer.isBuffer(value) ? value : Buffer.from(value, 'utf8'), name);
  }
  zip.end();
  const chunks: Buffer[] = [];
  for await (const c of zip.outputStream) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

export async function writeZip(path: string, files: SiteFiles): Promise<string> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, await zipBytes(files));
  return path;
}

export async function writeSite(dir: string, files: SiteFiles): Promise<string> {
  for (const [name, value] of Object.entries(files)) {
    const path = join(dir, ...name.split('/').filter(Boolean));
    if (value === null || name.endsWith('/')) await mkdir(path, { recursive: true });
    else {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, value);
    }
  }
  return dir;
}

/** Every file under `dir` as `relative/path → text`. */
export async function readSite(dir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const walk = async (d: string, rel: string) => {
    for (const e of await readdir(d, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) await walk(join(d, e.name), r);
      else out[r] = await readFile(join(d, e.name), 'utf8');
    }
  };
  await walk(dir, '');
  return out;
}

/** Replaces every occurrence of `from` with `to` (same length) in zip bytes: names in both headers. */
export function patchName(zip: Buffer, from: string, to: string): Buffer {
  if (from.length !== to.length) throw new Error('same length only');
  const out = Buffer.from(zip);
  const needle = Buffer.from(from);
  for (let i = out.indexOf(needle); i !== -1; i = out.indexOf(needle, i + 1)) {
    Buffer.from(to).copy(out, i);
  }
  return out;
}

const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

/** Edits every central directory record (and local header, when given). */
export function patchHeaders(
  zip: Buffer,
  central: (buf: Buffer, at: number) => void,
  local?: (buf: Buffer, at: number) => void,
): Buffer {
  const out = Buffer.from(zip);
  for (let i = 0; i + 4 <= out.length; i++) {
    const sig = out.readUInt32LE(i);
    if (sig === CENTRAL) central(out, i);
    else if (sig === LOCAL && local) local(out, i);
  }
  return out;
}

/** Marks every entry as encrypted (general purpose bit 0). */
export const markEncrypted = (zip: Buffer) =>
  patchHeaders(
    zip,
    (b, at) => b.writeUInt16LE(b.readUInt16LE(at + 8) | 1, at + 8),
    (b, at) => b.writeUInt16LE(b.readUInt16LE(at + 6) | 1, at + 6),
  );

/** Claims every entry is 1 byte when inflated (a zip-bomb style lie). */
export const understateSizes = (zip: Buffer) =>
  patchHeaders(zip, (b, at) => b.writeUInt32LE(1, at + 24));
