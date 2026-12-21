import type { Tone } from '../../components/ui/badge';

/** UNQ-IO-1: at most 500 files per job. */
export const MAX_FILES = 500;
/** PART 9 §6.4: a duplicate is tagged for 3 s, then removed. */
export const DUPLICATE_MS = 3000;

export interface FileRow {
  /** Stable key: the path, or a unique id for transient duplicate rows. */
  id: string;
  path: string;
  name: string;
  folder: string;
  size?: number;
  state: 'checking' | 'ok' | 'invalid' | 'duplicate';
  /** UNQ-IO-1 reason code from `validate.htmlFiles`. */
  reason?: string;
  /** The row-level message. */
  error?: string;
}

/** Splits a path on `/` or `\` into the file name and its folder. */
export function splitPath(path: string): { name: string; folder: string } {
  const i = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  if (i < 0) return { name: path, folder: '' };
  const folder = path.slice(0, i);
  // Keep the root separator: "C:\" or "/".
  return {
    name: path.slice(i + 1),
    folder: folder === '' || /^[A-Za-z]:$/.test(folder) ? path.slice(0, i + 1) : folder,
  };
}

/** UNQ-IO-5 naming (parity): `<base>-unique.<ext>`, extension case kept. */
export function uniqueName(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return `${name}-unique`;
  return `${name.slice(0, dot)}-unique${name.slice(dot)}`;
}

/** Path comparison key: case-insensitive on Windows and macOS (like the engine's duplicate check). */
export function pathKey(path: string, platform: string): string {
  return platform === 'win32' || platform === 'darwin' ? path.toLowerCase() : path;
}

const REASON_LABEL: Record<string, string> = {
  missing: 'Missing',
  'not-file': 'Not HTML',
  extension: 'Not HTML',
  binary: 'Not HTML',
  'too-large': 'Too large',
  unreadable: 'Unreadable',
  duplicate: 'Duplicate',
};

/** The status pill of a file row (PART 9 §6.4: Ready, Not HTML, Missing, Too large, Duplicate). */
export function rowStatus(row: FileRow): { label: string; tone: Tone } | null {
  switch (row.state) {
    case 'checking':
      return null;
    case 'ok':
      return { label: 'Ready', tone: 'success' };
    case 'duplicate':
      return { label: 'Duplicate', tone: 'neutral' };
    default:
      return {
        label: REASON_LABEL[row.reason ?? ''] ?? 'Invalid',
        tone: row.reason === 'missing' || row.reason === 'unreadable' ? 'danger' : 'warning',
      };
  }
}

/** Splits newly added paths into new ones and ones already listed (or repeated in the batch). */
export function partitionNew(
  existing: readonly FileRow[],
  paths: readonly string[],
  platform: string,
): { fresh: string[]; duplicates: string[] } {
  const seen = new Set(
    existing.filter((r) => r.state !== 'duplicate').map((r) => pathKey(r.path, platform)),
  );
  const fresh: string[] = [];
  const duplicates: string[] = [];
  for (const p of paths) {
    if (!p) continue;
    const key = pathKey(p, platform);
    if (seen.has(key)) duplicates.push(p);
    else {
      seen.add(key);
      fresh.push(p);
    }
  }
  return { fresh, duplicates };
}
