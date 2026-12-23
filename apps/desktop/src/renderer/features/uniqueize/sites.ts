import { MAX_SITE_SOURCES, type SiteCheck, type SiteProblem } from '@scrapper/contracts';
import type { Tone } from '../../components/ui/badge';

/** Sites per job. */
export const MAX_SITES = MAX_SITE_SOURCES;
/** PART 9 §6.4: a duplicate is tagged for 3 s, then removed. */
export const DUPLICATE_MS = 3000;

export interface SiteRow {
  /** Stable key: the path, or a unique id for transient duplicate rows. */
  id: string;
  path: string;
  name: string;
  folder: string;
  /** Known after the check; guessed from the extension while checking. */
  kind: 'folder' | 'zip';
  state: 'checking' | 'ok' | 'invalid' | 'duplicate';
  size?: number;
  files?: number;
  pages?: number;
  reason?: SiteProblem;
  /** The row-level message. */
  error?: string;
}

/** Splits a path on `/` or `\` into the last name and its folder. */
export function splitPath(path: string): { name: string; folder: string } {
  const trimmed = path.length > 1 ? path.replace(/[\\/]+$/, '') : path;
  const i = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  if (i < 0) return { name: trimmed, folder: '' };
  const folder = trimmed.slice(0, i);
  // Keep the root separator: "C:\" or "/".
  return {
    name: trimmed.slice(i + 1),
    folder: folder === '' || /^[A-Za-z]:$/.test(folder) ? trimmed.slice(0, i + 1) : folder,
  };
}

export const guessKind = (path: string): SiteRow['kind'] =>
  /\.zip$/i.test(path) ? 'zip' : 'folder';

/** The engine's naming: `landing` → `landing-unique`, `offer.zip` → `offer-unique.zip`. */
export function uniqueName(name: string, kind: SiteRow['kind']): string {
  const ext = kind === 'zip' && /\.zip$/i.test(name) ? name.slice(-4) : '';
  const base = (ext ? name.slice(0, -4) : name).replace(/-unique(?:-\d+)?$/, '');
  return `${base}-unique${ext}`;
}

/** Path comparison key: case-insensitive on Windows and macOS (like the engine's checks). */
export function pathKey(path: string, platform: string): string {
  return platform === 'win32' || platform === 'darwin' ? path.toLowerCase() : path;
}

/** Short status labels; the row's second line carries the full sentence. */
const REASON_LABEL: Record<SiteProblem, string> = {
  missing: 'Missing',
  unreadable: 'Unreadable',
  unsupported: 'Not a site',
  'not-zip': 'Not a .zip',
  'no-index': 'No index.html',
  'too-large': 'Too large',
  'too-many-files': 'Too many files',
  damaged: 'Damaged',
  encrypted: 'Password',
  'unsafe-path': 'Unsafe',
  link: 'Has links',
  duplicate: 'Duplicate',
  nested: 'Nested',
};

const DANGER: ReadonlySet<SiteProblem> = new Set([
  'missing',
  'unreadable',
  'damaged',
  'unsafe-path',
]);

/** The status pill of a row. */
export function rowStatus(row: SiteRow): { label: string; tone: Tone } | null {
  switch (row.state) {
    case 'checking':
      return null;
    case 'ok':
      return { label: 'Ready', tone: 'success' };
    case 'duplicate':
      return { label: 'Duplicate', tone: 'neutral' };
    default:
      return {
        label: row.reason ? REASON_LABEL[row.reason] : 'Invalid',
        tone: row.reason && DANGER.has(row.reason) ? 'danger' : 'warning',
      };
  }
}

/** "2 pages · 148 files": what a ready site holds. */
export function contentsText(row: Pick<SiteRow, 'files' | 'pages'>): string {
  if (row.files === undefined) return '';
  const pages = row.pages ?? 0;
  const files = row.files;
  return `${pages} ${pages === 1 ? 'page' : 'pages'} · ${files} ${files === 1 ? 'file' : 'files'}`;
}

/** Applies a check result to its row. */
export function applyCheck(row: SiteRow, r: SiteCheck): SiteRow {
  const info = {
    ...(r.kind ? { kind: r.kind } : {}),
    ...(r.size !== undefined ? { size: r.size } : {}),
    ...(r.files !== undefined ? { files: r.files } : {}),
    ...(r.pages !== undefined ? { pages: r.pages } : {}),
  };
  if (r.ok) return { ...row, ...info, state: 'ok' };
  return {
    ...row,
    ...info,
    state: r.reason === 'duplicate' ? 'duplicate' : 'invalid',
    ...(r.reason ? { reason: r.reason } : {}),
    ...(r.error ? { error: r.error } : {}),
  };
}

/** Splits newly added paths into new ones and ones already listed (or repeated in the batch). */
export function partitionNew(
  existing: readonly SiteRow[],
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
