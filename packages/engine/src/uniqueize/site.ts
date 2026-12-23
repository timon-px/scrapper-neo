import type { UniqueizeAdvanced, UniqueizeTransforms } from '@scrapper/contracts';
import { BACKUP_FILE, BACKUP_RE, INDEX_FILE } from './constants';
import { modifyDocument } from './modifier';
import {
  ArchiveProcessingError,
  isExcluded,
  leafOf,
  parentOf,
  PathRewriter,
  type PathConfig,
} from './paths';
import type { Rng } from './rng';
import { cloneHtml, editCss, editHtml, openHtml, saveHtml, type HtmlDoc } from './text';

/** A site as an insertion-ordered map: entry name → bytes, `null` for a directory entry. */
export type SiteEntries = Map<string, Uint8Array | null>;

export interface SiteStats {
  htmlModified: number;
  backupsRemoved: number;
  foldersRenamed: number;
  filesRenamed: number;
}

export interface SiteResult {
  entries: SiteEntries;
  /** False when a step halted: callers must not save the result and show `reason` instead. */
  uniqueized: boolean;
  reason: string | null;
  stats: SiteStats;
  warnings: string[];
}

export interface SiteConfig extends PathConfig {
  randomAttrProbability: number;
  colorJitter: boolean;
  homoglyphs: boolean;
}

/** Normalizes the options as §2 describes (trim, slashes, case, dots). */
export function siteConfig(
  advanced: UniqueizeAdvanced,
  transforms: UniqueizeTransforms,
): SiteConfig {
  const clean = (items: readonly string[], f: (s: string) => string) =>
    items.map((s) => f(s.trim())).filter((s) => s !== '');
  return {
    excludedFolders: clean(advanced.excludedFolders, (s) =>
      s.replaceAll('\\', '/').replace(/^\/+|\/+$/g, ''),
    ),
    renameFileExtensions: new Set(
      clean(advanced.renameFileExtensions, (s) => s.toLowerCase().replace(/^\.+/, '')),
    ),
    keepFilenames: new Set(clean(advanced.keepFilenames, (s) => s.toLowerCase())),
    randomAttrProbability: advanced.randomAttrProbability,
    colorJitter: transforms.colorJitter,
    homoglyphs: transforms.homoglyphs,
  };
}

/** The shared state of the steps (§1). */
export class TransformContext {
  halted = false;
  haltReason: string | null = null;
  readonly stats: SiteStats = {
    htmlModified: 0,
    backupsRemoved: 0,
    foldersRenamed: 0,
    filesRenamed: 0,
  };
  readonly warnings: string[] = [];
  /**
   * Pages a step changed but hasn't written back yet, by entry name: the next step edits the
   * parsed copy instead of parsing it again. Their bytes in `entries` are stale until saved.
   */
  readonly docs = new Map<string, HtmlDoc>();
  /** Pages parsed but unchanged (their bytes in `entries` are current): a step may edit them. */
  readonly parsed = new Map<string, HtmlDoc>();

  constructor(
    public entries: SiteEntries,
    readonly config: SiteConfig,
    readonly rng: Rng,
  ) {}

  halt(reason: string): void {
    this.halted = true;
    this.haltReason = reason;
  }

  warn(message: string): void {
    this.warnings.push(message);
  }
}

export interface Step {
  name: string;
  transform(ctx: TransformContext): void;
}

const dirOf = (name: string): string => {
  const i = name.lastIndexOf('/');
  return i === -1 ? '' : name.slice(0, i + 1);
};
const isIndex = (name: string) => name === INDEX_FILE || name.endsWith(`/${INDEX_FILE}`);
const backupOrder = (name: string): number | null => {
  const m = BACKUP_RE.exec(leafOf(name));
  if (!m) return null;
  return m[1] === undefined ? 0 : Number(m[1]);
};

/** Puts an entry, refusing a name that is already taken (a random name may collide). */
function put(out: SiteEntries, name: string, value: Uint8Array | null): void {
  if (out.has(name)) throw new ArchiveProcessingError(`duplicate entry: ${name}`);
  out.set(name, value);
}

/** Step 1 (§4): uniqueized markup in every index.html and exactly one clean backup next to it. */
export const indexHtmlStep: Step = {
  name: 'index-html',
  transform(ctx) {
    const { entries, config } = ctx;
    const excluded = (name: string) => isExcluded(name.replace(/\/$/, ''), config.excludedFolders);
    const indexDirs = new Set<string>();
    for (const [name, value] of entries) {
      if (value !== null && isIndex(name) && !excluded(name)) indexDirs.add(dirOf(name));
    }
    // The earliest backup of each landing folder is its pristine markup.
    const kept = new Map<string, { order: number; bytes: Uint8Array }>();
    for (const [name, value] of entries) {
      const order = backupOrder(name);
      if (value === null || order === null || !indexDirs.has(dirOf(name))) continue;
      const prev = kept.get(dirOf(name));
      if (!prev || order < prev.order) kept.set(dirOf(name), { order, bytes: value });
    }

    const out: SiteEntries = new Map();
    let modified = 0;
    let removed = 0;
    for (const [name, value] of entries) {
      if (value === null || excluded(name)) {
        put(out, name, value);
        continue;
      }
      const dir = dirOf(name);
      if (backupOrder(name) !== null && indexDirs.has(dir)) {
        removed++;
        continue;
      }
      if (isIndex(name)) {
        const backupName = dir + BACKUP_FILE;
        put(out, backupName, kept.get(dir)?.bytes ?? value);
        const doc = openHtml(value, (m) => ctx.warn(`${name}: ${m}`));
        // A backup made from this page reuses its parse in the next step.
        if (!kept.has(dir)) ctx.parsed.set(backupName, cloneHtml(doc));
        modifyDocument(doc.$, { rng: ctx.rng, ...config });
        ctx.docs.set(name, doc);
        put(out, name, value);
        modified++;
        continue;
      }
      put(out, name, value);
    }
    ctx.stats.htmlModified = modified;
    ctx.stats.backupsRemoved = removed - kept.size;
    ctx.entries = out;
    if (modified === 0) ctx.halt('no index.html found in archive');
  },
};

const isHtmlName = (name: string) => /\.html?$/i.test(name);
const isCssName = (name: string) => /\.css$/i.test(name);

/** Step 2 (§5): folders and allowlisted assets get random suffixes; HTML and CSS follow them. */
export const pathUniqueizeStep: Step = {
  name: 'path-uniqueize',
  transform(ctx) {
    const { entries } = ctx;
    if (entries.size === 0) return;
    const rw = new PathRewriter(entries.keys(), ctx.config, ctx.rng);
    const out: SiteEntries = new Map();
    for (const [name, value] of entries) {
      const next = rw.renameEntry(name);
      if (value === null || rw.isExcluded(name)) {
        put(out, next, value);
        continue;
      }
      const fileDir = parentOf(name);
      let content: Uint8Array = value;
      const warn = (m: string) => ctx.warn(`${name}: ${m}`);
      const doc = ctx.docs.get(name);
      const clean = ctx.parsed.get(name);
      if (doc) {
        rw.rewriteDocument(doc.$, fileDir);
        content = saveHtml(doc, warn);
        ctx.docs.delete(name);
      } else if (clean) {
        // Unchanged links keep the page byte-identical, as editHtml does.
        if (rw.rewriteDocument(clean.$, fileDir)) content = saveHtml(clean, warn);
        ctx.parsed.delete(name);
      } else if (isHtmlName(name)) {
        content = editHtml(value, ($) => rw.rewriteDocument($, fileDir), warn) ?? value;
      } else if (isCssName(name)) {
        content = editCss(value, (css) => rw.rewriteCss(css, fileDir)) ?? value;
      }
      put(out, next, content);
    }
    ctx.stats.foldersRenamed = rw.dirRename.size;
    ctx.stats.filesRenamed = rw.fileRename.size;
    ctx.entries = out;
  },
};

/** The full pipeline: markup and backup first, then renaming (order matters). */
export const SITE_STEPS: readonly Step[] = [indexHtmlStep, pathUniqueizeStep];

function run(entries: SiteEntries, config: SiteConfig, rng: Rng, steps: readonly Step[]) {
  const ctx = new TransformContext(entries, config, rng);
  for (const step of steps) {
    if (ctx.halted) break;
    step.transform(ctx);
  }
  for (const [name, doc] of ctx.docs) {
    ctx.entries.set(
      name,
      saveHtml(doc, (m) => ctx.warn(`${name}: ${m}`)),
    );
  }
  ctx.docs.clear();
  ctx.parsed.clear();
  return {
    entries: ctx.entries,
    uniqueized: !ctx.halted,
    reason: ctx.haltReason,
    stats: ctx.stats,
    warnings: ctx.warnings,
  } satisfies SiteResult;
}

/** Uniqueizes a site: both steps. */
export function uniqueizeSite(entries: SiteEntries, config: SiteConfig, rng: Rng): SiteResult {
  return run(entries, config, rng, SITE_STEPS);
}

/** The lighter entry point: markup and backup only, nothing renamed. */
export function processIndexHtml(entries: SiteEntries, config: SiteConfig, rng: Rng): SiteResult {
  return run(entries, config, rng, [indexHtmlStep]);
}
