import { constants } from 'node:fs';
import { access, open, realpath, stat } from 'node:fs/promises';
import { extname } from 'node:path';

export const MAX_UNIQUEIZE_BYTES = 50 * 1024 * 1024;
export const ALLOWED_EXTENSIONS = new Set(['.html', '.htm', '.php']);

export type FileProblem =
  'missing' | 'not-file' | 'unreadable' | 'extension' | 'too-large' | 'binary' | 'duplicate';

export const FILE_MESSAGES: Record<FileProblem, string> = {
  missing: 'File not found',
  'not-file': 'This is not a file',
  unreadable: "Scrapper can't read this file",
  extension: 'Only .html, .htm and .php files are supported',
  'too-large': 'File is larger than 50 MB',
  binary: "This doesn't look like a text HTML file",
  duplicate: 'This file is already in the list',
};

export interface FileCheck {
  path: string;
  ok: boolean;
  size?: number;
  reason?: FileProblem;
  error?: string;
  realPath?: string;
}

function problem(path: string, reason: FileProblem, size?: number): FileCheck {
  return {
    path,
    ok: false,
    reason,
    error: FILE_MESSAGES[reason],
    ...(size !== undefined ? { size } : {}),
  };
}

/** UNQ-IO-1 checks for one file. */
export async function checkHtmlFile(path: string): Promise<FileCheck> {
  let s;
  try {
    s = await stat(path);
  } catch {
    return problem(path, 'missing');
  }
  if (!s.isFile()) return problem(path, 'not-file');
  if (!ALLOWED_EXTENSIONS.has(extname(path).toLowerCase()))
    return problem(path, 'extension', s.size);
  try {
    await access(path, constants.R_OK);
  } catch {
    return problem(path, 'unreadable', s.size);
  }
  if (s.size > MAX_UNIQUEIZE_BYTES) return problem(path, 'too-large', s.size);
  try {
    const handle = await open(path, 'r');
    try {
      const buf = Buffer.alloc(8192);
      const { bytesRead } = await handle.read(buf, 0, buf.length, 0);
      if (buf.subarray(0, bytesRead).includes(0)) return problem(path, 'binary', s.size);
    } finally {
      await handle.close();
    }
  } catch {
    return problem(path, 'unreadable', s.size);
  }
  let real = path;
  try {
    real = await realpath(path);
  } catch {
    /* keep path */
  }
  return { path, ok: true, size: s.size, realPath: real };
}

/** Validates a list; later entries with the same real path are reported as duplicates. */
export async function validateHtmlFiles(paths: readonly string[]): Promise<FileCheck[]> {
  const results = await Promise.all(paths.map((p) => checkHtmlFile(p)));
  const seen = new Set<string>();
  return results.map((r) => {
    if (!r.ok || !r.realPath) return r;
    const key =
      process.platform === 'win32' || process.platform === 'darwin'
        ? r.realPath.toLowerCase()
        : r.realPath;
    if (seen.has(key)) return problem(r.path, 'duplicate', r.size);
    seen.add(key);
    return r;
  });
}
