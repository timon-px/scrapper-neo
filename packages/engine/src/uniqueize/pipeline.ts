import { stat } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import type {
  AppError,
  EngineEvent,
  EngineResult,
  ErrorCode,
  JobSummary,
  LogLevel,
  UniqueizeInput,
} from '@scrapper/contracts';
import { EngineError, isCancelled, throwIfAborted } from '../errors';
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
 * `landing` → `landing-unique`, `offer.zip` → `offer-unique.zip`; `-unique-<n>` for n ≥ 2.
 * A source that is itself a result (`landing-unique`) doesn't pile up suffixes.
 */
export function uniqueName(sourcePath: string, kind: SourceKind, n = 1): string {
  const name = basename(sourcePath);
  const ext = kind === 'zip' ? extname(name) : '';
  const base = (ext ? name.slice(0, -ext.length) : name).replace(/-unique(?:-\d+)?$/, '');
  return `${base}-unique${n > 1 ? `-${n}` : ''}${ext}`;
}

const keyOf = (p: string) => (process.platform === 'linux' ? p : p.toLowerCase());

/**
 * Output paths for all sources, in order. A name is never a source itself or a folder that
 * holds a source (replacing it would delete the site); duplicates within the job get
 * `-unique-2`, `-unique-3`, …; with `suffix`, names that exist on disk are skipped too.
 */
export async function planOutputs(
  sources: ReadonlyArray<{ path: string; kind: SourceKind }>,
  outputDir: string,
  onCollision: 'overwrite' | 'suffix',
): Promise<string[]> {
  const taken = new Set<string>();
  const roots = sources.map((s) => resolve(s.path));
  const out: string[] = [];
  for (const source of sources) {
    for (let n = 1; ; n++) {
      const candidate = join(outputDir, uniqueName(source.path, source.kind, n));
      const abs = resolve(candidate);
      if (taken.has(keyOf(abs))) continue;
      if (roots.some((r) => isInsidePath(abs, r))) continue;
      if (onCollision === 'suffix' && (await pathExists(candidate))) continue;
      taken.add(keyOf(abs));
      out.push(candidate);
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
  let firstError: string | undefined;
  let cancelled = false;
  try {
    await ensureDir(input.outputDir);
    const sources: Array<{ path: string; kind: SourceKind }> = [];
    for (const path of input.sources) {
      const s = await stat(path).catch(() => null);
      sources.push({ path, kind: s?.isDirectory() ? 'folder' : 'zip' });
    }
    const outputs = await planOutputs(sources, input.outputDir, input.options.onCollision);
    const folders = sources.filter((s) => s.kind === 'folder').map((s) => resolve(s.path));
    progress(0);

    for (const [i, source] of sources.entries()) {
      if (ctx.signal?.aborted) {
        cancelled = true;
        break;
      }
      const output = outputs[i]!;
      const name = basename(source.path);
      let bytes: number | undefined;
      let error: string | undefined;
      try {
        if (folders.some((f) => isInsidePath(f, resolve(output)))) {
          throw new EngineError('VALIDATION_ERROR', 'The output folder is inside a site folder');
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
    const error: AppError = { code: 'CANCELLED', message: 'The job was cancelled.' };
    return { status: 'cancelled', summary, outputDir: input.outputDir, error };
  }
  if (ok === 0) {
    return {
      status: 'failed',
      summary,
      outputDir: input.outputDir,
      error: {
        code: 'FS_ERROR',
        message: `No site could be uniqueized: ${firstError ?? 'nothing to do'}`,
      },
    };
  }
  return { status: failed === 0 ? 'succeeded' : 'partial', summary, outputDir: input.outputDir };
}
