import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  ASSET_FOLDERS,
  type AppError,
  type AssetType,
  type EngineResult,
  type JobAsset,
  type JobSummary,
  type LogLevel,
} from '@scrapper/contracts';
import type { CheerioAPI } from 'cheerio';
import { downloadAssets, finalizeAssets } from '../assets/download';
import { AssetRegistry, type AssetEntry } from '../assets/registry';
import type { TypeHint } from '../assets/classify';
import { discoverCss, type CssRef } from '../css/discover';
import { loadStylesheets } from '../css/loader';
import { parseCss, stringifyStyleAttr } from '../css/parse';
import { rewriteCssRefs } from '../css/rewrite';
import { isCancelled, throwIfAborted, toAppError } from '../errors';
import { removeQuietly, safeJoin, writeFileAtomic } from '../fs/atomic';
import { NameAllocator } from '../fs/names';
import { discoverHtml, type HtmlRef } from '../html/discover';
import { parseHtml } from '../html/parse';
import { cssTargetFn, rewriteTarget } from '../html/rewrite';
import { serializeHtml } from '../html/serialize';
import { serializeSrcset } from '../html/srcset';
import { NetClient } from '../net/client';
import type { EngineNetSettings } from '../net/types';
import { ProgressTracker } from './progress';
import type { ScrapeContext } from './pipeline';

/** HIS-4 input: the job folder, its saved pages and every recorded asset. */
export interface RetryJob {
  jobDir: string;
  pages: ReadonlyArray<{ ordinal: number; path: string; url: string }>;
  assets: ReadonlyArray<Pick<JobAsset, 'url' | 'type' | 'status' | 'localPath' | 'referencedBy'>>;
  net: EngineNetSettings;
}

const HINTS: Record<AssetType, TypeHint> = {
  stylesheet: 'stylesheet',
  script: 'script',
  font: 'font',
  image: 'image',
  video: 'video',
  audio: 'audio',
  asset: undefined,
};

/** Only references written as an absolute URL are rewritten (failed assets were kept absolute). */
function isAbsolute(raw: string): boolean {
  return /^\s*(?:https?:)?\/\//i.test(raw);
}

/**
 * HIS-4 Retry failed assets: re-downloads the failed assets with the current network settings,
 * then rewrites the saved pages and stylesheets whose references equal a recovered asset's
 * absolute URL to the local path (SCR-REWRITE) and saves them atomically. Everything else in
 * the saved files is left as it is.
 */
export async function retryFailedAssets(
  job: RetryJob,
  ctx: ScrapeContext = {},
): Promise<EngineResult> {
  const started = Date.now();
  const emit = ctx.emit ?? (() => undefined);
  const signal = ctx.signal;
  const warnings: string[] = [];
  const log = (level: LogLevel, message: string) => emit({ type: 'log', level, message });
  const warn = (m: string) => {
    if (!warnings.includes(m)) warnings.push(m);
    log('warn', m);
  };
  const progress = new ProgressTracker(emit);
  const net = new NetClient(job.net, ctx.netDeps);
  const summary: JobSummary = { durationMs: 0, warnings };
  const tmpDir = join(job.jobDir, '.scrapper-tmp');

  const finish = (status: EngineResult['status'], error?: AppError): EngineResult => {
    summary.durationMs = Date.now() - started;
    progress.update('done');
    return { status, summary, outputDir: job.jobDir, ...(error ? { error } : {}) };
  };

  try {
    // ---- Known state: local assets keep their names; names on disk are reserved.
    const registry = new AssetRegistry();
    const allocator = new NameAllocator();
    for (const folder of new Set(Object.values(ASSET_FOLDERS))) {
      try {
        for (const name of await readdir(join(job.jobDir, folder))) allocator.reserve(folder, name);
      } catch {
        /* the folder does not exist */
      }
    }
    const pageUrl = (ref: number | string | undefined) =>
      typeof ref === 'string' ? ref : (job.pages.find((p) => p.ordinal === ref)?.url ?? '');

    for (const a of job.assets) {
      if (a.status !== 'downloaded' || !a.localPath) continue;
      const entry = registry.register(a.url, HINTS[a.type], a.referencedBy[0] ?? 0, '');
      const slash = a.localPath.lastIndexOf('/');
      entry.status = 'downloaded';
      entry.type = a.type;
      entry.folder = a.localPath.slice(0, slash);
      entry.name = a.localPath.slice(slash + 1);
      allocator.reserve(entry.folder, entry.name);
    }
    const known = registry.size;
    const failed = job.assets.filter((a) => a.status === 'failed');
    for (const a of failed) {
      const entry = registry.register(
        a.url,
        HINTS[a.type],
        a.referencedBy[0] ?? 0,
        pageUrl(a.referencedBy[0]),
        a.type === 'stylesheet' ? 1 : 0,
      );
      for (const r of a.referencedBy.slice(1)) entry.referencedBy.add(r);
    }
    log('info', `Retrying ${failed.length} failed asset${failed.length === 1 ? '' : 's'}`);

    // ---- Download
    const counters = progress.counters;
    const fresh = () => registry.all().slice(known);
    const done = (entry: AssetEntry) => {
      counters.assetsTotal = registry.size - known;
      counters.assetsDone++;
      if (entry.status === 'failed') counters.assetsFailed++;
      emit({ type: 'asset', asset: AssetRegistry.toUpsert(entry) });
    };
    counters.assetsTotal = failed.length;
    progress.update('downloading', 0);
    await loadStylesheets(fresh(), {
      net,
      registry,
      ...(signal ? { signal } : {}),
      log,
      warn,
      onEntryDone: done,
    });
    await downloadAssets(fresh(), {
      net,
      tmpDir,
      ...(signal ? { signal } : {}),
      onDone: (entry) => {
        done(entry);
        if (entry.status === 'failed')
          log('warn', `Asset failed again: ${entry.url} (${entry.error ?? 'error'})`);
        progress.update('downloading', counters.assetsDone / Math.max(1, counters.assetsTotal));
      },
    });
    throwIfAborted(signal);
    await finalizeAssets(fresh(), job.jobDir, allocator);
    await removeQuietly(tmpDir);

    // ---- Rewrite: new stylesheets fully, saved files only where a recovered URL is written out.
    progress.update('rewriting', 0);
    const recovered = new Set(fresh().filter((e) => e.status === 'downloaded'));
    const isRecovered = (absUrl: string) => {
      const e = registry.get(absUrl);
      return e !== undefined && recovered.has(e);
    };
    const target = (context: 'html' | 'inline-css' | 'sheet') => (ref: CssRef) =>
      isAbsolute(ref.raw) && isRecovered(ref.absUrl)
        ? rewriteTarget(registry, ref.absUrl, context, ref.kind === 'css-import').value
        : null;

    let bytes = 0;
    const newSheets = fresh().filter((e) => e.isStylesheet && e.status === 'downloaded' && e.sheet);
    for (const s of newSheets) {
      rewriteCssRefs(s.sheet!.refs, cssTargetFn(registry, 'sheet'));
      const css = s.sheet!.root.toString();
      await writeFileAtomic(safeJoin(job.jobDir, s.folder!, s.name!), css);
      s.bytes = Buffer.byteLength(css);
    }
    // Final state with local paths (the download events came before the names were set).
    for (const e of fresh()) emit({ type: 'asset', asset: AssetRegistry.toUpsert(e) });

    let filesChanged = 0;
    if (recovered.size > 0) {
      const oldSheets = registry
        .all()
        .slice(0, known)
        .filter((e) => e.type === 'stylesheet' && e.folder && e.name);
      for (const s of oldSheets) {
        const path = safeJoin(job.jobDir, s.folder!, s.name!);
        let text: string;
        try {
          text = await readFile(path, 'utf8');
        } catch {
          continue;
        }
        const root = parseCss(text);
        if (rewriteCssRefs(discoverCss(root, s.url), target('sheet'))) {
          await writeFileAtomic(path, root.toString());
          filesChanged++;
        }
      }
      for (const [i, p] of job.pages.entries()) {
        let html: string;
        try {
          html = await readFile(p.path, 'utf8');
        } catch {
          warn(`Couldn't open ${p.path}; its references were not updated`);
          continue;
        }
        const $ = parseHtml(html);
        if (localize($, discoverHtml($, p.url), isRecovered, registry, target)) {
          await writeFileAtomic(p.path, serializeHtml($));
          filesChanged++;
        }
        progress.update('rewriting', (i + 1) / job.pages.length);
      }
    }
    progress.update('saving', 1);

    const now = fresh();
    const stillFailed = now.filter((e) => e.status === 'failed').length;
    for (const e of recovered) bytes += e.bytes ?? 0;
    Object.assign(summary, {
      assetsTotal: now.length,
      assetsDownloaded: recovered.size,
      assetsFailed: stillFailed,
      bytes,
    });
    log(
      'info',
      `Retry done: ${recovered.size} downloaded, ${stillFailed} still failing, ${filesChanged} file${filesChanged === 1 ? '' : 's'} updated`,
    );
    return finish(stillFailed > 0 ? 'partial' : 'succeeded');
  } catch (e) {
    await removeQuietly(tmpDir);
    if (isCancelled(e) || signal?.aborted) {
      log('info', 'Cancelled');
      return finish('cancelled', { code: 'CANCELLED', message: 'The job was cancelled.' });
    }
    const error = toAppError(e);
    log('error', error.message);
    return finish('failed', error);
  } finally {
    await net.close();
  }
}

/** Rewrites one parsed page; returns true when anything changed. */
function localize(
  $: CheerioAPI,
  refs: HtmlRef[],
  isRecovered: (absUrl: string) => boolean,
  registry: AssetRegistry,
  target: (context: 'html' | 'inline-css' | 'sheet') => (ref: CssRef) => string | null,
): boolean {
  let changed = false;
  for (const ref of refs) {
    if (ref.kind === 'html-attr') {
      if (!isAbsolute(ref.raw) || !isRecovered(ref.absUrl)) continue;
      ref.el.attribs[ref.attr] = rewriteTarget(registry, ref.absUrl, 'html').value;
      if (ref.typeHint === 'stylesheet' || ref.el.name === 'script') {
        delete ref.el.attribs.integrity;
        delete ref.el.attribs.crossorigin;
      }
      changed = true;
    } else if (ref.kind === 'srcset') {
      let touched = false;
      const candidates = ref.candidates.map(({ candidate, absUrl }) => {
        if (!absUrl || !isAbsolute(candidate.url) || !isRecovered(absUrl)) return candidate;
        touched = true;
        return { ...candidate, url: rewriteTarget(registry, absUrl, 'html').value };
      });
      if (touched) {
        ref.el.attribs[ref.attr] = serializeSrcset(candidates);
        changed = true;
      }
    } else if (rewriteCssRefs(ref.refs, target('inline-css'))) {
      if (ref.attr === 'style') ref.el.attribs.style = stringifyStyleAttr(ref.root);
      else $(ref.el).text(ref.root.toString());
      changed = true;
    }
  }
  return changed;
}
