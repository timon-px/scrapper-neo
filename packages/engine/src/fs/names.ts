import type { AssetType } from '@scrapper/contracts';
import mime from 'mime-types';

export const MAX_FILE_NAME = 100;
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const EXT_RE = /^[A-Za-z0-9]{1,10}$/;

/** Splits a file name into base and extension (the last `.` segment, 1–10 alphanumerics). */
export function splitExt(name: string): { base: string; ext: string } {
  const dot = name.lastIndexOf('.');
  if (dot > 0) {
    const ext = name.slice(dot + 1);
    if (EXT_RE.test(ext)) return { base: name.slice(0, dot), ext };
  }
  return { base: name, ext: '' };
}

/** Replaces unsafe characters, collapses dashes and trims `-`/`.` from both ends. */
export function sanitizeSegment(segment: string): string {
  const cleaned = segment
    .replace(/[^A-Za-z0-9._-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '');
  return cleaned || 'file';
}

function lastPathSegment(url: string): string {
  let pathname: string;
  try {
    pathname = new URL(url).pathname;
  } catch {
    pathname = url;
  }
  const raw = pathname.slice(pathname.lastIndexOf('/') + 1);
  if (!raw) return '';
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function extensionFromContentType(contentType: string | undefined): string {
  if (!contentType) return '';
  const ext = mime.extension(contentType.split(';')[0]!.trim().toLowerCase());
  return ext || '';
}

/** SCR-ASSET-4: derives a safe file name from an asset URL. */
export function fileNameFromUrl(url: string, type: AssetType, contentType?: string): string {
  const segment = lastPathSegment(url);
  const sanitized = segment ? sanitizeSegment(segment) : 'file';
  let { base, ext } = splitExt(sanitized);

  if (!ext) {
    if (type === 'stylesheet') ext = 'css';
    else if (type === 'script') ext = 'js';
    else ext = extensionFromContentType(contentType);
  }

  if (type === 'stylesheet' && ext.toLowerCase() !== 'css') {
    base = ext ? `${base}.${ext}` : base;
    ext = 'css';
  }

  const extPart = ext ? `.${ext}` : '';
  const maxBase = Math.max(1, MAX_FILE_NAME - extPart.length);
  if (base.length > maxBase) base = base.slice(0, maxBase).replace(/[-.]+$/, '') || 'file';

  if (RESERVED.test(base)) base = `_${base}`;
  return `${base}${extPart}`;
}

/**
 * Allocates names that are unique per folder, case-insensitively (SCR-ASSET-3).
 * On a collision it uses `base_1.ext`, `base_2.ext`, …
 */
export class NameAllocator {
  private readonly used = new Map<string, Set<string>>();

  reserve(folder: string, name: string): string {
    let set = this.used.get(folder);
    if (!set) {
      set = new Set();
      this.used.set(folder, set);
    }
    if (!set.has(name.toLowerCase())) {
      set.add(name.toLowerCase());
      return name;
    }
    const { base, ext } = splitExt(name);
    const extPart = ext ? `.${ext}` : '';
    for (let i = 1; ; i++) {
      const candidate = `${base}_${i}${extPart}`;
      if (!set.has(candidate.toLowerCase())) {
        set.add(candidate.toLowerCase());
        return candidate;
      }
    }
  }
}
