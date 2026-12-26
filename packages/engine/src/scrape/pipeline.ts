import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type {
  AppError,
  DocInput,
  EngineEvent,
  EngineResult,
  FilterSnapshot,
  JobSummary,
  LogLevel,
  ScrapeOptions,
} from '@scrapper/contracts';
import type { CheerioAPI } from 'cheerio';
import { finalizeAssets, downloadAssets } from '../assets/download';
import { AssetRegistry, type AssetEntry } from '../assets/registry';
import { loadStylesheets } from '../css/loader';
import { rewriteCssRefs } from '../css/rewrite';
import {
  appErrorOf,
  cancelledError,
  EngineError,
  isCancelled,
  message,
  throwIfAborted,
  toAppError,
} from '../errors';
import { removeQuietly, safeJoin, writeFileAtomic } from '../fs/atomic';
import { NameAllocator } from '../fs/names';
import { decodeHtml } from '../html/charset';
import { applyComputedStyles } from '../html/computed';
import { discoverHtml, effectiveBaseUrl, type HtmlRef } from '../html/discover';
import { applyFilters } from '../html/filters';
import { parseHtml } from '../html/parse';
import { normalizeCharsetMeta, removeBase, replaceLinks } from '../html/post';
import { cssTargetFn, rewriteHtml } from '../html/rewrite';
import { serializeHtml } from '../html/serialize';
import { NetClient, type NetDeps } from '../net/client';
import type { EngineNetSettings } from '../net/types';
import { normalizeUrl, stripFragment } from '../url/normalize';
import { ProgressTracker } from './progress';

export interface ScrapeJob {
  input: { url: string; outputDir: string; options: ScrapeOptions };
  /** null = static fetch; otherwise interactive snapshots. */
  documents: DocInput[] | null;
  filters: FilterSnapshot;
  net: EngineNetSettings;
}

export interface ScrapeContext {
  signal?: AbortSignal;
  emit?: (e: EngineEvent) => void;
  /** Clock for the folder timestamp (tests). */
  now?: () => Date;
  netDeps?: NetDeps;
}

interface PageState {
  ordinal: number;
  url: string;
  httpStatus?: number;
  $: CheerioAPI;
  refs: HtmlRef[];
}

export const MODULE_SCRIPT_WARNING =
  'Module scripts may not run when opened from disk; use a local web server or the in-app preview.';

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** `YYYYMMDD-HHmmss` in local time. */
export function folderTimestamp(d: Date): string {
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function folderHost(url: string): string {
  const host = new URL(url).hostname;
  return (
    host
      .replace(/[^A-Za-z0-9.-]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^[-.]+|[-.]+$/g, '') || 'page'
  );
}

/** SCR-OUT-1: `<outputDir>/<hostname>_<YYYYMMDD-HHmmss>`, with `-2`, `-3`, … on collision. */
export async function createJobFolder(outputDir: string, host: string, now: Date): Promise<string> {
  await mkdir(outputDir, { recursive: true });
  const base = `${host}_${folderTimestamp(now)}`;
  for (let i = 1; ; i++) {
    const path = join(outputDir, i === 1 ? base : `${base}-${i}`);
    try {
      await mkdir(path);
      return path;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') {
        throw new EngineError('FS_ERROR', message('errors.cantWriteFolder'), {
          path: outputDir,
          cause: (e as Error).message,
        });
      }
    }
  }
}

function isHtmlLike(contentType: string | undefined, body: Buffer): { ok: boolean; type: string } {
  const type = (contentType ?? '').split(';')[0]!.trim().toLowerCase();
  if (type === 'text/html' || type === 'application/xhtml+xml') return { ok: true, type };
  if (!type || type === 'text/plain') {
    const head = body.subarray(0, 1024).toString('latin1').toLowerCase();
    return {
      ok: head.includes('<html') || head.includes('<!doctype html'),
      type: type || 'an unknown type',
    };
  }
  return { ok: false, type };
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** P1/P2: the full capture pipeline for static and interactive jobs. */
export async function runScrape(job: ScrapeJob, ctx: ScrapeContext = {}): Promise<EngineResult> {
  const started = Date.now();
  const emit = ctx.emit ?? (() => undefined);
  const signal = ctx.signal;
  const warnings: string[] = [];
  const warn = (m: string) => {
    if (!warnings.includes(m)) warnings.push(m);
    emit({ type: 'log', level: 'warn', message: m });
  };
  const log = (level: LogLevel, message: string) => emit({ type: 'log', level, message });
  const progress = new ProgressTracker(emit);
  const net = new NetClient(job.net, ctx.netDeps);
  net.onRetry = (r) =>
    log('debug', `Retrying ${r.url} (attempt ${r.attempt + 1}) in ${r.delayMs} ms: ${r.reason}`);

  const summary: JobSummary = { durationMs: 0, warnings };
  let jobDir: string | undefined;
  let pagesSaved = 0;

  const finish = (status: EngineResult['status'], error?: AppError): EngineResult => {
    summary.durationMs = Date.now() - started;
    progress.update('done');
    return {
      status,
      summary,
      ...(jobDir ? { outputDir: jobDir } : {}),
      ...(error ? { error } : {}),
    };
  };

  try {
    // ---- Fetch (static) or take the snapshots (interactive)
    progress.update('fetching', 0);
    let docs: Array<{
      ordinal: number;
      html: string;
      url: string;
      httpStatus?: number;
      doc?: DocInput;
    }>;
    if (job.documents === null) {
      const norm = normalizeUrl(job.input.url);
      if (!norm.ok)
        throw new EngineError('VALIDATION_ERROR', norm.message, { detail: norm.detail });
      const fetchUrl = stripFragment(norm.normalized);
      log('info', `Fetching ${fetchUrl}`);
      const res = await net.fetchBuffer(fetchUrl, {
        kind: 'document',
        ...(signal ? { signal } : {}),
      });
      const kind = isHtmlLike(res.contentType, res.body);
      if (!kind.ok) {
        throw new EngineError('UNSUPPORTED', message('engine.notWebPage', { type: kind.type }), {
          contentType: res.contentType,
        });
      }
      const decoded = decodeHtml(res.body, res.contentType);
      if (decoded.warning) warn(decoded.warning);
      summary.httpStatus = res.status;
      summary.finalUrl = res.finalUrl;
      if (res.status >= 400) {
        warn(`The page returned HTTP ${res.status}. The saved copy contains that response.`);
      }
      log('info', `Fetched ${res.finalUrl} (HTTP ${res.status}, ${formatBytes(res.body.length)})`);
      docs = [{ ordinal: 0, html: decoded.text, url: res.finalUrl, httpStatus: res.status }];
    } else {
      if (job.documents.length === 0)
        throw new EngineError('VALIDATION_ERROR', message('engine.nothingCaptured'));
      docs = [...job.documents]
        .sort((a, b) => a.ordinal - b.ordinal)
        .map((d, i) => ({ ordinal: i, html: d.html, url: d.url, doc: d }));
      summary.finalUrl = docs[0]!.url;
    }
    progress.update('fetching', 1);
    throwIfAborted(signal);

    // ---- Job folder (created only after a successful fetch)
    jobDir = await createJobFolder(
      job.input.outputDir,
      folderHost(docs[0]!.url),
      ctx.now?.() ?? new Date(),
    );
    log('info', `Saving to ${jobDir}`);
    const tmpDir = join(jobDir, '.scrapper-tmp');

    // ---- Discover
    const registry = new AssetRegistry();
    const opts = job.input.options;
    let trackersRemoved = 0;
    const pages: PageState[] = [];
    const counters = progress.counters;
    const assetDone = (entry: AssetEntry) => {
      counters.assetsDone++;
      if (entry.status === 'failed') counters.assetsFailed++;
      emit({ type: 'asset', asset: AssetRegistry.toUpsert(entry) });
    };

    for (const [i, d] of docs.entries()) {
      progress.update(
        'discovering',
        i / docs.length,
        `Discovering page ${i + 1} of ${docs.length}`,
      );
      const $ = parseHtml(d.html);
      const base = effectiveBaseUrl($, d.url);
      if (d.doc && opts.computedStyles && d.doc.styles != null) {
        applyComputedStyles($, d.doc.styles, d.doc.unreadableStylesheets ?? [], base);
      }
      if (opts.stripTrackers) {
        const f = applyFilters($, job.filters, base);
        trackersRemoved += f.removed;
        for (const l of f.logs) log('info', l);
        for (const w of f.warnings) if (!w.startsWith('Removed ')) warn(w);
      }
      const refs = discoverHtml($, base);
      const before = registry.size;
      for (const ref of refs) {
        if (ref.kind === 'html-attr') {
          registry.register(
            ref.absUrl,
            ref.typeHint,
            d.ordinal,
            d.url,
            ref.typeHint === 'stylesheet' ? 1 : 0,
          );
        } else if (ref.kind === 'srcset') {
          for (const c of ref.candidates)
            if (c.absUrl) registry.register(c.absUrl, 'image', d.ordinal, d.url);
        } else {
          for (const r of ref.refs) {
            registry.register(
              r.absUrl,
              r.kind === 'css-import' ? 'stylesheet' : r.typeHint,
              d.ordinal,
              d.url,
              r.kind === 'css-import' ? 1 : 0,
            );
          }
        }
      }
      counters.assetsTotal = registry.size;
      await loadStylesheets(registry.all().slice(before), {
        net,
        registry,
        ...(signal ? { signal } : {}),
        log,
        warn,
        onEntryDone: (entry) => {
          counters.assetsTotal = registry.size;
          assetDone(entry);
        },
      });
      counters.assetsTotal = registry.size;
      pages.push({
        ordinal: d.ordinal,
        url: d.url,
        ...(d.httpStatus !== undefined ? { httpStatus: d.httpStatus } : {}),
        $,
        refs,
      });
      throwIfAborted(signal);
    }
    if (trackersRemoved > 0) {
      warn(`Removed ${trackersRemoved} tracker element${trackersRemoved === 1 ? '' : 's'}`);
    }
    progress.update('discovering', 1);

    // ---- Download
    const entries = registry.all();
    progress.update(
      'downloading',
      counters.assetsTotal ? counters.assetsDone / counters.assetsTotal : 1,
    );
    await downloadAssets([...entries], {
      net,
      tmpDir,
      ...(signal ? { signal } : {}),
      onDone: (entry) => {
        assetDone(entry);
        if (entry.status === 'failed')
          log('warn', `Asset failed: ${entry.url} (${entry.error ?? 'error'})`);
        progress.update('downloading', counters.assetsDone / Math.max(1, counters.assetsTotal));
      },
    });
    progress.update('downloading', 1);
    throwIfAborted(signal);

    // ---- Finalise names, then rewrite
    await finalizeAssets(entries, jobDir, new NameAllocator());
    await removeQuietly(tmpDir);
    progress.update('rewriting', 0);
    const sheets = entries.filter((e) => e.isStylesheet && e.status === 'downloaded' && e.sheet);
    for (const s of sheets) rewriteCssRefs(s.sheet!.refs, cssTargetFn(registry, 'sheet'));
    let moduleScripts = 0;
    for (const [i, p] of pages.entries()) {
      const r = rewriteHtml(p.$, p.refs, registry);
      moduleScripts += r.moduleScripts;
      removeBase(p.$);
      if (opts.replaceLinks) replaceLinks(p.$, opts.linkPlaceholder);
      normalizeCharsetMeta(p.$);
      progress.update('rewriting', (i + 1) / pages.length);
    }
    if (moduleScripts > 0) warn(MODULE_SCRIPT_WARNING);
    throwIfAborted(signal);

    // ---- Save: stylesheets first, then pages
    progress.update('saving', 0);
    let bytes = 0;
    for (const s of sheets) {
      const css = s.sheet!.root.toString();
      await writeFileAtomic(safeJoin(jobDir, s.folder!, s.name!), css);
      s.bytes = Buffer.byteLength(css);
    }
    let pagesFailed = 0;
    for (const [i, p] of pages.entries()) {
      const name = p.ordinal === 0 ? 'index.html' : `index_${p.ordinal}.html`;
      const path = safeJoin(jobDir, name);
      try {
        const html = serializeHtml(p.$);
        await writeFileAtomic(path, html);
        const size = Buffer.byteLength(html);
        bytes += size;
        pagesSaved++;
        emit({
          type: 'output',
          output: {
            kind: 'page',
            ordinal: p.ordinal,
            path,
            source: p.url,
            status: 'ok',
            bytes: size,
            ...(p.httpStatus !== undefined ? { httpStatus: p.httpStatus } : {}),
          },
        });
      } catch (e) {
        pagesFailed++;
        const message = e instanceof Error ? e.message : String(e);
        log('error', `Couldn't save ${name}: ${message}`);
        emit({
          type: 'output',
          output: {
            kind: 'page',
            ordinal: p.ordinal,
            path,
            source: p.url,
            status: 'failed',
            error: message,
          },
        });
      }
      progress.update('saving', (i + 1) / pages.length);
    }

    // ---- Report
    for (const e of entries) emit({ type: 'asset', asset: AssetRegistry.toUpsert(e) });
    const downloaded = entries.filter((e) => e.status === 'downloaded');
    const failed = entries.filter((e) => e.status === 'failed');
    const skipped = entries.filter((e) => e.status === 'skipped');
    for (const e of downloaded) bytes += e.bytes ?? 0;
    Object.assign(summary, {
      pages: pagesSaved,
      pagesFailed,
      assetsTotal: entries.length,
      assetsDownloaded: downloaded.length,
      assetsFailed: failed.length,
      assetsSkipped: skipped.length,
      bytes,
    });
    if (failed.length > 0) {
      warn(
        `${failed.length} asset${failed.length === 1 ? '' : 's'} couldn't be downloaded and still point to the web`,
      );
    }

    if (pagesSaved === 0) {
      return finish('failed', appErrorOf('FS_ERROR', message('engine.noPageSaved')));
    }
    const httpError = pages.some((p) => (p.httpStatus ?? 0) >= 400);
    const partial = failed.length > 0 || httpError || pagesFailed > 0;
    log(
      'info',
      `Done: ${pagesSaved} page(s), ${downloaded.length} assets, ${failed.length} failed`,
    );
    return finish(partial ? 'partial' : 'succeeded');
  } catch (e) {
    if (isCancelled(e) || signal?.aborted) {
      if (jobDir) await removeQuietly(jobDir);
      jobDir = undefined;
      log('info', 'Cancelled');
      return finish('cancelled', cancelledError());
    }
    const error = toAppError(e);
    log('error', error.message);
    if (jobDir && pagesSaved === 0) {
      await removeQuietly(jobDir);
      jobDir = undefined;
    }
    return finish('failed', error);
  } finally {
    await net.close();
  }
}
