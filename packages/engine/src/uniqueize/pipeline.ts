import { stat } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import type {
  AppError,
  EngineEvent,
  EngineResult,
  ErrorCode,
  JobSummary,
  LogLevel,
  UniqueizeInput,
} from '@scrapper/contracts';
import {
  appErrorOf,
  cancelledError,
  EngineError,
  isCancelled,
  message,
  throwIfAborted,
} from '../errors';
import { ensureDir, pathExists } from '../fs/atomic';
import type { NetDeps } from '../net/client';
import type { EngineNetSettings } from '../net/types';
import { readFolder, readZip, writeFolder, writeZip } from './archive';
import { ArchiveProcessingError } from './paths';
import { cryptoRng, type Rng } from './rng';
import { siteConfig, uniqueizeSite, type SiteStats } from './site';
import { isInsidePath } from './validate';

export interface UniqueizeJob {
  input: UniqueizeInput;
  net: EngineNetSettings;
}

export interface UniqueizeContext {
  signal?: AbortSignal;
  emit?: (e: EngineEvent) => void;
  rng?: Rng;
  netDeps?: NetDeps;
}

export type SourceKind = 'folder' | 'zip';

/**
 * The result's name: `landing` → `landing-unique`, `offer.zip` → `offer-unique.zip`, or the
 * chosen `name` (an archive keeps its extension); `-<n>` is added for n ≥ 2. The suffix is only
 * ever added, never stripped: `landing-unique-2` → `landing-unique-2-unique`, so a result never
 * takes the name of another one.
 */
export function uniqueName(sourcePath: string, kind: SourceKind, n = 1, name?: string): string {
  const leaf = basename(sourcePath);
  const ext = kind === 'zip' ? extname(leaf) : '';
  const base = name ?? `${ext ? leaf.slice(0, -ext.length) : leaf}-unique`;
  return `${base}${n > 1 ? `-${n}` : ''}${ext}`;
}

const keyOf = (p: string) => (process.platform === 'linux' ? p : p.toLowerCase());

export interface PlannedOutput {
  path: string;
  /** Set when a chosen name can't be used; the site is then skipped. */
  error?: string;
}

/**
 * Output paths for all sources, in order. A path is never a source itself or a folder that
 * holds a source (replacing it would delete the site). Default names that repeat within the job
 * get `-2`, `-3`, …; with `suffix`, names that exist on disk are skipped too. A chosen name is
 * used as given (numbered only by `suffix`): if a site or another result already has it, that
 * site fails with the reason instead of quietly getting another name.
 */
export async function planOutputs(
  sources: ReadonlyArray<{ path: string; kind: SourceKind; name?: string; dir?: string }>,
  outputDir: string,
  onCollision: 'overwrite' | 'suffix',
): Promise<PlannedOutput[]> {
  /** A source's own folder (copies saved next to their sites), else the output folder. */
  const dirOf = (s: { dir?: string }) => s.dir ?? outputDir;
  const taken = new Set<string>();
  const roots = sources.map((s) => resolve(s.path));
  // Chosen names are claimed first, so a default name never takes one.
  for (const s of sources) {
    if (s.name !== undefined)
      taken.add(keyOf(resolve(join(dirOf(s), uniqueName(s.path, s.kind, 1, s.name)))));
  }
  const claimed = new Set<string>();
  const out: PlannedOutput[] = [];
  for (const source of sources) {
    for (let n = 1; ; n++) {
      const candidate = join(dirOf(source), uniqueName(source.path, source.kind, n, source.name));
      const key = keyOf(resolve(candidate));
      const holdsSite = roots.some((r) => isInsidePath(resolve(candidate), r));
      if (source.name !== undefined) {
        if (n === 1 && (holdsSite || claimed.has(key))) {
          out.push({
            path: candidate,
            error: holdsSite
              ? `“${basename(candidate)}” is a site in this job; choose another name`
              : `Another site in this job is also saved as “${basename(candidate)}”`,
          });
          break;
        }
        if (n > 1 && (taken.has(key) || holdsSite)) continue;
      } else if (taken.has(key) || holdsSite) continue;
      if (onCollision === 'suffix' && (await pathExists(candidate))) continue;
      taken.add(key);
      claimed.add(key);
      out.push({ path: candidate });
      break;
    }
  }
  return out;
}

const yieldToLoop = () => new Promise<void>((r) => setImmediate(r));

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "1 page changed · 6 folders and 23 files renamed · 2 old backups removed". */
export function describeStats(s: SiteStats): string {
  const parts = [`${plural(s.htmlModified, 'page')} changed`];
  if (s.foldersRenamed || s.filesRenamed) {
    parts.push(
      `${plural(s.foldersRenamed, 'folder')} and ${plural(s.filesRenamed, 'file')} renamed`,
    );
  }
  if (s.backupsRemoved > 0) parts.push(`${plural(s.backupsRemoved, 'old backup')} removed`);
  return parts.join(' · ');
}

/** Turns the spec's halt reason into the sentence the job page shows. */
function haltMessage(reason: string | null): string {
  return reason === 'no index.html found in archive'
    ? 'No index.html found, so nothing was changed'
    : (reason ?? 'The site could not be uniqueized');
}

/** Uniqueizes sites one by one; a failing site never stops the others. Sources are never changed. */
export async function runUniqueize(
  job: UniqueizeJob,
  ctx: UniqueizeContext = {},
): Promise<EngineResult> {
  const started = Date.now();
  const emit = ctx.emit ?? (() => undefined);
  const log = (level: LogLevel, message: string) => emit({ type: 'log', level, message });
  const rng = ctx.rng ?? cryptoRng();
  const { input } = job;
  const config = siteConfig(input.options.advanced, input.options.transforms);
  const warnings: string[] = [];
  const summary: JobSummary = { durationMs: 0, warnings, files: 0, filesFailed: 0 };
  const total = input.sources.length;
  let ratio = 0;
  let done = 0;
  const progress = (fraction: number, stage: 'rewriting' | 'saving' = 'rewriting') => {
    ratio = Math.max(ratio, Math.min(1, (done + fraction) / Math.max(1, total)));
    emit({
      type: 'progress',
      stage,
      ratio,
      counters: {
        assetsDone: 0,
        assetsTotal: 0,
        assetsFailed: 0,
        filesDone: done,
        filesTotal: total,
      },
    });
  };

  let ok = 0;
  let failed = 0;
  let written = 0;
  let firstError: string | undefined;
  let cancelled = false;
  try {
    if (!input.nextToSources) await ensureDir(input.outputDir);
    const sources: Array<{ path: string; kind: SourceKind; name?: string; dir?: string }> = [];
    for (const path of input.sources) {
      const s = await stat(path).catch(() => null);
      const name = input.outputNames?.[path];
      sources.push({
        path,
        kind: s?.isDirectory() ? 'folder' : 'zip',
        ...(name !== undefined ? { name } : {}),
        ...(input.nextToSources ? { dir: dirname(path) } : {}),
      });
    }
    const outputs = await planOutputs(sources, input.outputDir, input.options.onCollision);
    const folders = sources.filter((s) => s.kind === 'folder').map((s) => resolve(s.path));
    progress(0);

    for (const [i, source] of sources.entries()) {
      if (ctx.signal?.aborted) {
        cancelled = true;
        break;
      }
      const planned = outputs[i]!;
      const output = planned.path;
      const name = basename(source.path);
      let bytes: number | undefined;
      let error: string | undefined;
      try {
        if (planned.error) throw new EngineError('VALIDATION_ERROR', planned.error);
        if (folders.some((f) => isInsidePath(f, resolve(output)))) {
          throw new EngineError('VALIDATION_ERROR', message('engine.outputInsideSite'));
        }
        const entries =
          source.kind === 'folder'
            ? await readFolder(source.path, ctx.signal)
            : await readZip(source.path, ctx.signal);
        progress(0.4);
        throwIfAborted(ctx.signal);
        const result = uniqueizeSite(entries, config, rng);
        for (const w of result.warnings) {
          warnings.push(`${name}: ${w}`);
          log('warn', `${name}: ${w}`);
        }
        if (!result.uniqueized)
          throw new EngineError('VALIDATION_ERROR', haltMessage(result.reason));
        progress(0.7, 'saving');
        throwIfAborted(ctx.signal);
        bytes =
          source.kind === 'folder'
            ? await writeFolder(output, result.entries)
            : await writeZip(output, result.entries);
        log('info', `${name}: ${describeStats(result.stats)}`);
        log('info', `Wrote ${output}`);
        written += bytes;
        ok++;
      } catch (e) {
        if (isCancelled(e)) {
          cancelled = true;
          break;
        }
        error =
          e instanceof ArchiveProcessingError
            ? e.name === 'SiteSourceError'
              ? e.message
              : `The site can't be processed: ${e.message}`
            : e instanceof Error
              ? e.message
              : String(e);
        log('error', `${name}: ${error}`);
        firstError ??= error;
        failed++;
      }
      emit({
        type: 'output',
        output: {
          kind: 'uniqueized',
          ordinal: i,
          path: output,
          source: source.path,
          status: error ? 'failed' : 'ok',
          ...(bytes !== undefined ? { bytes } : {}),
          ...(error ? { error } : {}),
        },
      });
      done++;
      progress(0, 'saving');
      await yieldToLoop();
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    const code: ErrorCode = e instanceof EngineError ? e.code : 'FS_ERROR';
    summary.durationMs = Date.now() - started;
    return { status: 'failed', summary, outputDir: input.outputDir, error: { code, message } };
  }

  summary.files = ok;
  summary.filesFailed = failed;
  summary.bytes = written;
  summary.durationMs = Date.now() - started;
  emit({
    type: 'progress',
    stage: 'done',
    ratio: cancelled ? ratio : 1,
    counters: {
      assetsDone: 0,
      assetsTotal: 0,
      assetsFailed: 0,
      filesDone: done,
      filesTotal: total,
    },
  });

  if (cancelled) {
    const error: AppError = cancelledError();
    return { status: 'cancelled', summary, outputDir: input.outputDir, error };
  }
  if (ok === 0) {
    return {
      status: 'failed',
      summary,
      outputDir: input.outputDir,
      error: firstError
        ? appErrorOf('FS_ERROR', message('engine.noSite', { reason: firstError }))
        : appErrorOf('FS_ERROR', message('engine.noSiteNothing')),
    };
  }
  return { status: failed === 0 ? 'succeeded' : 'partial', summary, outputDir: input.outputDir };
}
