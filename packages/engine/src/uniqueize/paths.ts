import type { CheerioAPI } from 'cheerio';
import type { Element, Text } from 'domhandler';
import { OUR_SUFFIX_RE } from './constants';
import type { Rng } from './rng';
import { randomSuffix } from './tokens';

/** Thrown for an archive or folder that can't be processed safely; nothing is written. */
export class ArchiveProcessingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ArchiveProcessingError';
  }
}

export interface PathConfig {
  /** Normalized: no leading/trailing `/`, no empties. */
  excludedFolders: readonly string[];
  /** Lower case, no leading dots. */
  renameFileExtensions: ReadonlySet<string>;
  /** Lower case. */
  keepFilenames: ReadonlySet<string>;
}

// ── path helpers (§5.5) ────────────────────────────────────────────────────

export const parentOf = (p: string): string => {
  const i = p.lastIndexOf('/');
  return i === -1 ? '' : p.slice(0, i);
};
export const joinPath = (dir: string, name: string): string =>
  dir === '' ? name : `${dir}/${name}`;
export const leafOf = (p: string): string => p.slice(p.lastIndexOf('/') + 1);

/** `images-coz-123` → `images`. */
export const stripDirSuffix = (name: string): string => name.replace(OUR_SUFFIX_RE, '');

/** `[base, ext]` where ext includes the dot; no extension for dotfiles or names without a dot. */
export function splitFileExt(name: string): [string, string] {
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return [name, ''];
  return [name.slice(0, dot), name.slice(dot)];
}

/** `logo-coz-123.png` → `logo.png`. */
export function stripFileSuffix(name: string): string {
  const [base, ext] = splitFileExt(name);
  return base.replace(OUR_SUFFIX_RE, '') + ext;
}

/** `path === e` or `path` is inside `e`, for any excluded folder. */
export function isExcluded(path: string, excluded: readonly string[]): boolean {
  return excluded.some((e) => path === e || path.startsWith(`${e}/`));
}

/** Allowlisted media and fonts only; never pages, styles, scripts or dotfiles. */
export function isRenameable(path: string, cfg: PathConfig): boolean {
  const name = leafOf(path).toLowerCase();
  if (cfg.keepFilenames.has(name)) return false;
  if (name.startsWith('.') || name.endsWith('.')) return false;
  const [, ext] = splitFileExt(name);
  if (!ext) return false;
  return cfg.renameFileExtensions.has(ext.slice(1));
}

const AMBIGUOUS = Symbol('ambiguous');
type BaseIndex = Map<string, string | typeof AMBIGUOUS>;

function indexBase(map: BaseIndex, key: string, real: string): void {
  const prev = map.get(key);
  if (prev === undefined) map.set(key, real);
  else if (prev !== real) map.set(key, AMBIGUOUS);
}

const lookup = (map: BaseIndex, key: string): string | null => {
  const v = map.get(key);
  return v === undefined || v === AMBIGUOUS ? null : v;
};

const SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

function decodeSegment(seg: string): string {
  try {
    return decodeURIComponent(seg);
  } catch {
    return seg;
  }
}

export const URL_ATTRS = [
  'src',
  'href',
  'poster',
  'content',
  'data-lazy-src',
  'data-src',
  'data-original',
  'data-bg',
  'xlink:href',
] as const;
export const SRCSET_ATTRS = ['srcset', 'data-lazy-srcset', 'data-srcset'] as const;

/**
 * PathRewriter (§5.2–§5.5): random suffixes for every folder and allowlisted asset, and the
 * rewriting of references to them. Only segment names change; the structure stays the same.
 */
export class PathRewriter {
  readonly files: ReadonlySet<string>;
  readonly dirs: ReadonlySet<string>;
  readonly dirRename = new Map<string, string>();
  readonly fileRename = new Map<string, string>();
  private readonly dirByBase: BaseIndex = new Map();
  private readonly fileByBase: BaseIndex = new Map();

  constructor(
    entryNames: Iterable<string>,
    private readonly cfg: PathConfig,
    rng: Rng,
  ) {
    const files = new Set<string>();
    const dirs = new Set<string>();
    for (const name of entryNames) {
      const isDir = name.endsWith('/');
      const path = isDir ? name.slice(0, -1) : name;
      if (!isDir) files.add(path);
      // Zips often have no directory entries: every ancestor is a folder too.
      for (let d = isDir ? path : parentOf(path); d !== ''; d = parentOf(d)) dirs.add(d);
    }
    this.files = files;
    this.dirs = dirs;

    for (const dir of dirs) {
      const base = stripDirSuffix(leafOf(dir));
      indexBase(this.dirByBase, joinPath(parentOf(dir), base), dir);
      if (isExcluded(dir, cfg.excludedFolders)) continue;
      this.dirRename.set(dir, base + randomSuffix(rng));
    }
    for (const file of files) {
      const stripped = stripFileSuffix(leafOf(file));
      indexBase(this.fileByBase, joinPath(parentOf(file), stripped), file);
      if (isExcluded(file, cfg.excludedFolders) || !isRenameable(file, cfg)) continue;
      const [base, ext] = splitFileExt(stripped);
      this.fileRename.set(file, base + randomSuffix(rng) + ext);
    }
  }

  isExcluded(path: string): boolean {
    return isExcluded(path, this.cfg.excludedFolders);
  }

  /** §5.3: the new name of an entry (a trailing `/` marks a directory entry). */
  renameEntry(name: string): string {
    const isDir = name.endsWith('/');
    const segs = (isDir ? name.slice(0, -1) : name).split('/');
    const out: string[] = [];
    let old = '';
    segs.forEach((seg, i) => {
      old = joinPath(old, seg);
      const last = i === segs.length - 1;
      out.push(
        last && !isDir ? (this.fileRename.get(old) ?? seg) : (this.dirRename.get(old) ?? seg),
      );
    });
    return out.join('/') + (isDir ? '/' : '');
  }

  private resolveDir(parent: string, seg: string): string | null {
    for (const s of new Set([seg, decodeSegment(seg)])) {
      const exact = joinPath(parent, s);
      if (this.dirs.has(exact)) return exact;
      const found = lookup(this.dirByBase, joinPath(parent, stripDirSuffix(s)));
      if (found) return found;
    }
    return null;
  }

  private resolveFile(parent: string, seg: string): string | null {
    for (const s of new Set([seg, decodeSegment(seg)])) {
      const exact = joinPath(parent, s);
      if (this.files.has(exact)) return exact;
      const found = lookup(this.fileByBase, joinPath(parent, stripFileSuffix(s)));
      if (found) return found;
    }
    return null;
  }

  /**
   * §5.5: a reference with only renamed segment names changed. Leading `/`, `./`, `../`,
   * trailing `/`, `?query` and `#fragment` stay; anything outside the site is left alone.
   */
  rewriteReference(ref: string, fileDir: string): string {
    if (!ref || ref.startsWith('#')) return ref;
    const cutAt = ref.search(/[?#]/);
    const pathPart = cutAt === -1 ? ref : ref.slice(0, cutAt);
    const tail = cutAt === -1 ? '' : ref.slice(cutAt);
    if (
      pathPart === '' ||
      pathPart.startsWith('//') ||
      SCHEME_RE.test(pathPart) ||
      /\s/.test(pathPart) ||
      pathPart.includes(';') ||
      pathPart.includes('\\')
    ) {
      return ref;
    }
    const rootAbsolute = pathPart.startsWith('/');
    const endsWithSlash = pathPart.endsWith('/');
    const segs = pathPart.split('/');
    let lastNonEmpty = -1;
    segs.forEach((s, i) => {
      if (s !== '') lastNonEmpty = i;
    });
    let current = rootAbsolute ? '' : fileDir;
    const out: string[] = [];
    for (const [i, seg] of segs.entries()) {
      if (seg === '' || seg === '.') {
        out.push(seg);
        continue;
      }
      if (seg === '..') {
        if (current === '') return ref; // above the site root: not ours to change
        out.push('..');
        current = parentOf(current);
        continue;
      }
      const encoded = decodeSegment(seg) !== seg;
      const emit = (name: string) => out.push(encoded ? encodeURIComponent(name) : name);
      if (i === lastNonEmpty && !endsWithSlash) {
        const real = this.resolveFile(current, seg);
        if (real === null) out.push(seg);
        else emit(this.fileRename.get(real) ?? leafOf(real));
        continue;
      }
      const real = this.resolveDir(current, seg);
      if (real === null) {
        out.push(seg);
        current = joinPath(current, seg);
      } else {
        emit(this.dirRename.get(real) ?? leafOf(real));
        current = real;
      }
    }
    const next = out.join('/');
    return next === pathPart ? ref : next + tail;
  }

  /** `srcset`: each candidate's URL is rewritten, descriptors kept; unchanged sets stay as they are. */
  rewriteSrcset(value: string, fileDir: string): string {
    if (value.includes('data:')) return value;
    let changed = false;
    const items = value
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item !== '')
      .map((item) => {
        const ws = item.search(/\s/);
        const url = ws === -1 ? item : item.slice(0, ws);
        const descriptor = ws === -1 ? '' : item.slice(ws);
        const next = this.rewriteReference(url, fileDir);
        if (next !== url) changed = true;
        return next + descriptor;
      });
    return changed ? items.join(', ') : value;
  }

  /** §5.4 rewriteCss: three passes over `url("…")`, `url(…)` and `@import "…"`. */
  rewriteCss(css: string, fileDir: string): string {
    try {
      return css
        .replace(/url\(\s*(['"])(.*?)\1\s*\)/g, (m, q: string, url: string) =>
          url.startsWith('data:') ? m : `url(${q}${this.rewriteReference(url, fileDir)}${q})`,
        )
        .replace(/url\(\s*([^)'"\s]+)\s*\)/g, (m, url: string) =>
          url.startsWith('data:') ? m : `url(${this.rewriteReference(url, fileDir)})`,
        )
        .replace(
          /@import\s+(['"])(.*?)\1/g,
          (_m, q: string, url: string) => `@import ${q}${this.rewriteReference(url, fileDir)}${q}`,
        );
    } catch (e) {
      throw new ArchiveProcessingError(
        `failed to rewrite CSS paths: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  /** §5.4 rewriteHtml on a parsed document (head included). Returns whether anything changed. */
  rewriteDocument($: CheerioAPI, fileDir: string): boolean {
    let changed = false;
    const set = (el: Element, attr: string, next: string) => {
      if (el.attribs[attr] !== next) {
        el.attribs[attr] = next;
        changed = true;
      }
    };
    try {
      for (const el of $('*').toArray() as Element[]) {
        for (const attr of URL_ATTRS) {
          const v = el.attribs[attr];
          if (v !== undefined) set(el, attr, this.rewriteReference(v, fileDir));
        }
        for (const attr of SRCSET_ATTRS) {
          const v = el.attribs[attr];
          if (v !== undefined) set(el, attr, this.rewriteSrcset(v, fileDir));
        }
        if (el.attribs.style !== undefined) {
          set(el, 'style', this.rewriteCss(el.attribs.style, fileDir));
        }
        if (el.name === 'style') {
          for (const child of el.children) {
            if (child.type !== 'text') continue;
            const t = child as Text;
            const next = this.rewriteCss(t.data, fileDir);
            if (next !== t.data) {
              t.data = next;
              changed = true;
            }
          }
        }
      }
    } catch (e) {
      if (e instanceof ArchiveProcessingError) throw e;
      throw new ArchiveProcessingError(
        `failed to rewrite HTML paths: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
    return changed;
  }
}
