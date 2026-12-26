import {
  MAX_SITE_SOURCES,
  outputNameError,
  type SiteCheck,
  type SiteProblem,
} from '@scrapper/contracts';
import type { Tone } from '../../components/ui/badge';
import { i18n, issueText } from '../../lib/i18n';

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
  /** The result name the user chose, without an archive's `.zip` (unset: `<name>-unique`). */
  customName?: string;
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

/** An archive's extension as written (`.zip`, `.ZIP`), or '' for a folder. */
export const extOf = (name: string, kind: SiteRow['kind']): string =>
  kind === 'zip' && /\.zip$/i.test(name) ? name.slice(-4) : '';

/** The default result name without the extension: `landing` → `landing-unique`. */
export function defaultBase(name: string, kind: SiteRow['kind']): string {
  const ext = extOf(name, kind);
  return `${ext ? name.slice(0, -ext.length) : name}-unique`;
}

/**
 * The engine's naming: `landing` → `landing-unique`, `offer.zip` → `offer-unique.zip`. The
 * suffix is only added, never stripped (`landing-unique-2` → `landing-unique-2-unique`).
 */
export function uniqueName(name: string, kind: SiteRow['kind']): string {
  return defaultBase(name, kind) + extOf(name, kind);
}

export interface PlannedName {
  /** The result's name as it will be written (with an archive's extension). */
  name: string;
  /** Where it will be written. */
  path: string;
  /** Why the chosen name can't be used. */
  error?: string;
}

/**
 * The names the engine will give the ready rows' results in `dir` (planOutputs without the
 * disk checks): chosen names are claimed first; default names that repeat, or that would be a
 * listed site, get `-2`, `-3`, …; a chosen name that is invalid, repeated or a listed site is
 * an error.
 */
export function planNames(
  rows: readonly SiteRow[],
  /** The chosen output folder, or null when each copy goes next to its own site. */
  dir: string | null,
  platform: string,
): Map<string, PlannedName> {
  const sep = platform === 'win32' ? '\\' : '/';
  const join = (row: SiteRow, name: string) => {
    const d = dir ?? row.folder;
    return /[\\/]$/.test(d) ? d + name : d + sep + name;
  };
  const ready = rows.filter((r) => r.state === 'ok');
  const sites = new Set(ready.map((r) => pathKey(r.path.replace(/[\\/]+$/, ''), platform)));
  const key = (row: SiteRow, name: string) => pathKey(join(row, name), platform);
  const chosenCount = new Map<string, number>();
  for (const r of ready) {
    if (r.customName === undefined) continue;
    const k = key(r, r.customName + extOf(r.name, r.kind));
    chosenCount.set(k, (chosenCount.get(k) ?? 0) + 1);
  }
  const taken = new Set(chosenCount.keys());
  const out = new Map<string, PlannedName>();
  for (const r of ready) {
    const ext = extOf(r.name, r.kind);
    if (r.customName !== undefined) {
      const name = r.customName + ext;
      const error =
        nameError(r.customName) ??
        (sites.has(key(r, name))
          ? i18n.t('sites.nameIsSite')
          : (chosenCount.get(key(r, name)) ?? 0) > 1
            ? i18n.t('sites.nameRepeated')
            : undefined);
      const path = join(r, name);
      out.set(r.id, error ? { name, path, error } : { name, path });
      continue;
    }
    const base = defaultBase(r.name, r.kind);
    for (let n = 1; ; n++) {
      const name = `${base}${n > 1 ? `-${n}` : ''}${ext}`;
      if (taken.has(key(r, name)) || sites.has(key(r, name))) continue;
      taken.add(key(r, name));
      out.set(r.id, { name, path: join(r, name) });
      break;
    }
  }
  return out;
}

/** Path comparison key: case-insensitive on Windows and macOS (like the engine's checks). */
export function pathKey(path: string, platform: string): string {
  return platform === 'win32' || platform === 'darwin' ? path.toLowerCase() : path;
}

/** Why a chosen result name can't be used, in the interface language. */
function nameError(name: string): string | null {
  const error = outputNameError(name);
  return error ? issueText(error) : null;
}

/** Short status labels (`sites.reasons.*`); the row's second line carries the full sentence. */
const reasonLabel = (reason: SiteProblem) => i18n.t(`sites.reasons.${reason}`);

/**
 * A site problem from the engine in the interface language: its English sentence (`sites.problems`)
 * swapped for the translation, keeping any detail after it (a file name).
 */
export function siteErrorText(reason: SiteProblem | undefined, error: string): string {
  if (!reason) return issueText(error);
  const english = i18n.getFixedT('en')(`sites.problems.${reason}`);
  return error.startsWith(english)
    ? i18n.t(`sites.problems.${reason}`) + error.slice(english.length)
    : error;
}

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
      return { label: i18n.t('sites.ready'), tone: 'success' };
    case 'duplicate':
      return { label: reasonLabel('duplicate'), tone: 'neutral' };
    default:
      return {
        label: row.reason ? reasonLabel(row.reason) : i18n.t('sites.invalid'),
        tone: row.reason && DANGER.has(row.reason) ? 'danger' : 'warning',
      };
  }
}

/** "2 pages · 148 files": what a ready site holds. */
export function contentsText(row: Pick<SiteRow, 'files' | 'pages'>): string {
  if (row.files === undefined) return '';
  const pages = row.pages ?? 0;
  const files = row.files;
  return `${i18n.t('sites.pages', { count: pages })} · ${i18n.t('sites.files', { count: files })}`;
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
    ...(r.error ? { error: siteErrorText(r.reason, r.error) } : {}),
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
