import { realpath, stat } from 'node:fs/promises';
import { extname, isAbsolute, relative } from 'node:path';
import type { SiteCheck, SiteProblem } from '@scrapper/contracts';
import { inspectFolder, inspectZip, SITE_MESSAGES, SiteSourceError } from './archive';

const caseInsensitive = process.platform === 'win32' || process.platform === 'darwin';
const key = (p: string) => (caseInsensitive ? p.toLowerCase() : p);

/** True when `child` is `parent` or inside it. */
export function isInsidePath(parent: string, child: string): boolean {
  const rel = relative(key(parent), key(child));
  return (
    rel === '' ||
    (rel !== '..' && !rel.startsWith('..\\') && !rel.startsWith('../') && !isAbsolute(rel))
  );
}

const problem = (path: string, reason: SiteProblem, extra: Partial<SiteCheck> = {}): SiteCheck => ({
  path,
  ok: false,
  reason,
  error: SITE_MESSAGES[reason],
  ...extra,
});

interface Checked extends SiteCheck {
  realPath?: string;
}

const OTHER_ARCHIVES = new Set(['.rar', '.7z', '.tar', '.gz', '.tgz', '.bz2', '.xz']);

/** One folder (with an index.html somewhere inside) or one .zip archive. */
export async function checkSiteSource(path: string): Promise<Checked> {
  let s;
  try {
    s = await stat(path);
  } catch {
    return problem(path, 'missing');
  }
  const kind = s.isDirectory() ? 'folder' : 'zip';
  if (!s.isDirectory()) {
    if (!s.isFile()) return problem(path, 'unsupported');
    const ext = extname(path).toLowerCase();
    if (ext !== '.zip') return problem(path, OTHER_ARCHIVES.has(ext) ? 'not-zip' : 'unsupported');
  }
  try {
    const summary = kind === 'folder' ? await inspectFolder(path) : await inspectZip(path);
    const info = { kind, size: summary.size, files: summary.files, pages: summary.pages } as const;
    if (summary.pages === 0) return problem(path, 'no-index', info);
    let real = path;
    try {
      real = await realpath(path);
    } catch {
      /* keep path */
    }
    return { path, ok: true, ...info, realPath: real };
  } catch (e) {
    if (e instanceof SiteSourceError) {
      return { ...problem(path, e.reason, { kind }), error: e.message };
    }
    return problem(path, 'unreadable', { kind });
  }
}

/**
 * Checks a list in order. A later entry with the same real path is a duplicate; a site inside
 * another listed folder is refused too, since its result would land inside that site.
 */
export async function validateSiteSources(paths: readonly string[]): Promise<SiteCheck[]> {
  const results = await Promise.all(paths.map((p) => checkSiteSource(p)));
  const seen = new Set<string>();
  return results.map(({ realPath, ...r }) => {
    if (!r.ok || !realPath) return r;
    if (seen.has(key(realPath))) return problem(r.path, 'duplicate', { kind: r.kind! });
    const outer = results.some(
      (o) =>
        o.ok &&
        o.kind === 'folder' &&
        o.realPath !== undefined &&
        key(o.realPath) !== key(realPath) &&
        isInsidePath(o.realPath, realPath),
    );
    if (outer) return problem(r.path, 'nested', { kind: r.kind! });
    seen.add(key(realPath));
    return r;
  });
}
