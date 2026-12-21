import { readFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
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
import { ensureDir, pathExists, writeFileAtomic } from '../fs/atomic';
import { decodeHtml } from '../html/charset';
import { parseHtml } from '../html/parse';
import { normalizeCharsetMeta } from '../html/post';
import { serializeHtml } from '../html/serialize';
import { rewriteTexts, type TextRewriteConfig } from '../integrations/textRewrite';
import { NetClient, type NetDeps } from '../net/client';
import type { EngineNetSettings } from '../net/types';
import { protectPhp, restorePhp } from './php';
import { cryptoRng, type Rng } from './rng';
import { transformDocument } from './transform';
import { checkHtmlFile } from './validate';

export interface UniqueizeJob {
  input: UniqueizeInput;
  net: EngineNetSettings;
  /** Present only when Experimental → text rewrite is enabled in settings. */
  textRewrite?: TextRewriteConfig;
}

export interface UniqueizeContext {
  signal?: AbortSignal;
  emit?: (e: EngineEvent) => void;
  rng?: Rng;
  netDeps?: NetDeps;
}

export interface FileResult {
  input: string;
  output: string;
  ok: boolean;
  error?: string;
  warnings: string[];
  bytes?: number;
}

/** `<base>-unique.<ext>` (extension case kept); `-unique-<n>` for n ≥ 2. */
export function uniqueName(inputPath: string, n = 1): string {
  const name = basename(inputPath);
  const ext = extname(name);
  const base = ext ? name.slice(0, -ext.length) : name;
  return `${base}-unique${n > 1 ? `-${n}` : ''}${ext}`;
}

/**
 * UNQ-IO-5: output paths for all inputs, in input order. Duplicates within the batch always get
 * `-unique-2`, `-unique-3`, …; with `suffix`, names that exist on disk are skipped too.
 */
export async function planOutputs(
  files: readonly string[],
  outputDir: string,
  onCollision: 'overwrite' | 'suffix',
): Promise<string[]> {
  const taken = new Set<string>();
  const keyOf = (p: string) => (process.platform === 'linux' ? p : p.toLowerCase());
  const out: string[] = [];
  for (const file of files) {
    for (let n = 1; ; n++) {
      const candidate = join(outputDir, uniqueName(file, n));
      if (taken.has(keyOf(candidate))) continue;
      if (onCollision === 'suffix' && (await pathExists(candidate))) continue;
      taken.add(keyOf(candidate));
      out.push(candidate);
      break;
    }
  }
  return out;
}

const yieldToLoop = () => new Promise<void>((resolve) => setImmediate(resolve));

/** P3: uniqueizes files sequentially; one failing file never aborts the others. */
export async function runUniqueize(
  job: UniqueizeJob,
  ctx: UniqueizeContext = {},
): Promise<EngineResult> {
  const started = Date.now();
  const emit = ctx.emit ?? (() => undefined);
  const log = (level: LogLevel, message: string) => emit({ type: 'log', level, message });
  const rng = ctx.rng ?? cryptoRng();
  const { input } = job;
  const warnings: string[] = [];
  const summary: JobSummary = { durationMs: 0, warnings, files: 0, filesFailed: 0 };
  const total = input.files.length;
  let ratio = 0;
  let filesDone = 0;
  const progress = (fraction: number, stage: 'rewriting' | 'saving' | 'done' = 'rewriting') => {
    ratio = Math.max(ratio, Math.min(1, (filesDone + fraction) / Math.max(1, total)));
    emit({
      type: 'progress',
      stage,
      ratio,
      counters: { assetsDone: 0, assetsTotal: 0, assetsFailed: 0, filesDone, filesTotal: total },
    });
  };

  const textRewriteOn = input.options.transforms.textRewrite && job.textRewrite !== undefined;
  const net = textRewriteOn ? new NetClient(job.net, ctx.netDeps) : undefined;
  const results: FileResult[] = [];
  let cancelled = false;

  try {
    await ensureDir(input.outputDir);
    const outputs = await planOutputs(input.files, input.outputDir, input.options.onCollision);
    const seenReal = new Set<string>();
    progress(0);

    for (const [i, file] of input.files.entries()) {
      if (ctx.signal?.aborted) {
        cancelled = true;
        break;
      }
      const output = outputs[i]!;
      const result: FileResult = { input: file, output, ok: false, warnings: [] };
      try {
        const check = await checkHtmlFile(file);
        if (!check.ok) throw new EngineError('VALIDATION_ERROR', check.error ?? 'Invalid file');
        const realKey = (check.realPath ?? file).toLowerCase();
        if (seenReal.has(realKey)) {
          log('info', `Skipped duplicate ${file}`);
          filesDone++;
          continue;
        }
        seenReal.add(realKey);

        const bytes = await readFile(file);
        const decoded = decodeHtml(bytes);
        if (decoded.warning) result.warnings.push(decoded.warning);
        const isPhp = extname(file).toLowerCase() === '.php';
        const prot = isPhp ? protectPhp(decoded.text) : { text: decoded.text, blocks: [] };

        const $ = parseHtml(prot.text);
        const tr = await transformDocument($, {
          flags: input.options.transforms,
          linkPlaceholder: input.options.linkPlaceholder,
          rng,
          ...(textRewriteOn
            ? {
                rewrite: (texts: string[]) =>
                  rewriteTexts(texts, job.textRewrite!, net!, ctx.signal),
              }
            : {}),
          onPhase: (phase) => progress(phase === 'traversed' ? 0.8 : 0.95),
        });
        result.warnings.push(...tr.warnings);
        if (decoded.encoding !== 'utf-8') normalizeCharsetMeta($);

        let html = serializeHtml($);
        if (prot.blocks.length) {
          const restored = restorePhp(html, prot.blocks);
          html = restored.text;
          if (restored.missing > 0) {
            result.warnings.push(`${restored.missing} PHP blocks were replaced by transforms`);
          }
        }
        throwIfAborted(ctx.signal);
        await writeFileAtomic(output, html);
        result.ok = true;
        result.bytes = Buffer.byteLength(html);
        log('info', `Wrote ${output}`);
      } catch (e) {
        if (isCancelled(e)) {
          cancelled = true;
          break;
        }
        result.error = e instanceof Error ? e.message : String(e);
        log('error', `${file}: ${result.error}`);
      }
      for (const w of result.warnings) {
        const line = `${basename(file)}: ${w}`;
        warnings.push(line);
        log('warn', line);
      }
      results.push(result);
      emit({
        type: 'output',
        output: {
          kind: 'uniqueized',
          ordinal: i,
          path: output,
          source: file,
          status: result.ok ? 'ok' : 'failed',
          ...(result.bytes !== undefined ? { bytes: result.bytes } : {}),
          ...(result.error ? { error: result.error } : {}),
        },
      });
      filesDone++;
      progress(0, 'saving');
      await yieldToLoop();
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    const code: ErrorCode = e instanceof EngineError ? e.code : 'FS_ERROR';
    summary.durationMs = Date.now() - started;
    return { status: 'failed', summary, outputDir: input.outputDir, error: { code, message } };
  } finally {
    await net?.close();
  }

  const okCount = results.filter((r) => r.ok).length;
  summary.files = okCount;
  summary.filesFailed = results.length - okCount;
  summary.durationMs = Date.now() - started;
  emit({
    type: 'progress',
    stage: 'done',
    ratio: cancelled ? ratio : 1,
    counters: { assetsDone: 0, assetsTotal: 0, assetsFailed: 0, filesDone, filesTotal: total },
  });

  if (cancelled) {
    const error: AppError = { code: 'CANCELLED', message: 'The job was cancelled.' };
    return { status: 'cancelled', summary, outputDir: input.outputDir, error };
  }
  if (okCount === 0) {
    const first = results.find((r) => r.error)?.error ?? 'No file could be uniqueized.';
    return {
      status: 'failed',
      summary,
      outputDir: input.outputDir,
      error: { code: 'FS_ERROR', message: `No file could be uniqueized: ${first}` },
    };
  }
  return {
    status: okCount === results.length ? 'succeeded' : 'partial',
    summary,
    outputDir: input.outputDir,
  };
}
