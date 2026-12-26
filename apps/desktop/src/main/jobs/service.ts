import { lstat } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import {
  appError,
  type AppError,
  type AppEvents,
  canTransition,
  type DocInput,
  type FilterSnapshot,
  type JobDTO,
  type JobLog,
  type JobOutput,
  type JobProgress,
  type JobStatus,
  type JobSummary,
  type LogLevel,
  message,
  type ScrapeInput,
  type UniqueizeInput,
  usedProxyLog,
} from '@scrapper/contracts';
import {
  checkDirectory,
  isInsidePath,
  normalizeUrl,
  prepareOutputDirectory,
} from '@scrapper/engine';
import type { HostJob, HostToMain } from '../../engine-host/protocol';
import { fail } from '../errors';
import type { FilterService } from '../services/filters';
import type { SettingsService } from '../services/settings';
import type { EngineHost } from './host';
import type { JobRepository } from './repository';
import {
  ACTIVE_STATUSES,
  FINISHED_STATUSES,
  type AssetQuery,
  type JobListQuery,
} from './repository';
import { Batcher, Throttle } from './throttle';

export const PROGRESS_INTERVAL_MS = 100; // ≤ 10 events per second per job
export const LOG_INTERVAL_MS = 250; // ≤ 4 batches per second per job
export const ASSET_PERSIST_MS = 250;

export const INTERRUPTED_MESSAGE = message('errors.interrupted');
export const CRASHED_MESSAGE = message('errors.engineCrashed');

type Emit = <E extends keyof AppEvents>(event: E, payload: AppEvents[E]) => void;

/** Opens the capture window for an interactive job (Phase 7). */
export interface CaptureOpener {
  open(job: JobDTO): void;
  close(jobId: string): void;
}

export interface JobServiceDeps {
  repo: JobRepository;
  settings: SettingsService;
  filters: FilterService;
  host: EngineHost;
  emit: Emit;
  now?: () => number;
  newId: () => string;
  /** Removes `<userData>/tmp/<jobId>`. */
  removeTempDir?: (jobId: string) => Promise<void>;
  /** Moves a path to the OS trash (HIS-6). */
  trash?: (path: string) => Promise<void>;
  pathExists?: (path: string) => Promise<boolean>;
  capture?: CaptureOpener;
  /** Writes a line to engine.log (already redacted by the logger). */
  engineLog?: (level: LogLevel, jobId: string, message: string) => void;
  /** Called once per finished job (JOB-6 notifications). */
  onFinished?: (job: JobDTO) => void;
  redact?: (text: string) => string;
}

interface Live {
  progress: Throttle<JobProgress>;
  logs: Batcher<{ ts: number; level: LogLevel; message: string }>;
  assets: Batcher<Extract<HostToMain, { kind: 'assets' }>['assets'][number]>;
  ratio: number;
}

/** JOB-1…JOB-5: queue, state machine, persistence, throttled events and recovery. */
export class JobService {
  private readonly queue: string[] = [];
  private readonly running = new Set<string>();
  private readonly live = new Map<string, Live>();
  private readonly documents = new Map<string, DocInput[]>();
  /** Jobs running a HIS-4 retry, with the summary they had before it. */
  private readonly retrying = new Map<string, JobSummary>();
  private readonly now: () => number;

  constructor(private readonly deps: JobServiceDeps) {
    this.now = deps.now ?? Date.now;
    deps.host.onMessage((m) => this.onHostMessage(m));
    deps.host.onCrash((reason) => this.onHostCrash(reason));
  }

  // ── queries ──────────────────────────────────────────────────────────────

  get(id: string): { job: JobDTO; outputs: JobOutput[] } {
    return { job: this.dto(id), outputs: this.deps.repo.outputs(id) };
  }

  list(query?: JobListQuery) {
    return this.deps.repo.list(query);
  }

  assets(id: string, query?: AssetQuery) {
    this.row(id);
    return this.deps.repo.assets(id, query);
  }

  logs(id: string, afterId?: number, limit?: number) {
    this.row(id);
    return { items: this.deps.repo.logs(id, afterId, limit) };
  }

  private row(id: string) {
    const row = this.deps.repo.getRow(id);
    if (!row) fail('NOT_FOUND', message('errors.jobGone'));
    return row;
  }

  private dto(id: string): JobDTO {
    return this.deps.repo.toDTO(this.row(id));
  }

  // ── creation ─────────────────────────────────────────────────────────────

  async createScrape(input: ScrapeInput): Promise<JobDTO> {
    const url = normalizeUrl(input.url);
    if (!url.ok) {
      fail('VALIDATION_ERROR', url.message, { issues: [{ path: ['url'], message: url.detail }] });
    }
    await this.assertWritable(input.outputDir);
    if (input.mode === 'interactive' && !this.deps.capture) {
      fail('UNSUPPORTED', message('errors.interactiveUnavailable'));
    }
    this.deps.settings.assertProxy(input.proxyId);
    const filters = this.deps.filters.snapshot();
    const proxy = this.deps.settings.usedProxy(input.proxyId);
    const stored: ScrapeInput = { ...input, url: url.normalized };
    const job = this.insert({
      type: 'scrape',
      mode: input.mode,
      title: url.host,
      input: stored,
      options: { ...input.options, filters, ...(proxy ? { proxy } : {}) },
      outputDir: null,
      presetId: input.presetId,
      parentJobId: input.parentJobId,
    });
    if (input.mode === 'interactive') {
      const awaiting = this.transition(job.id, 'awaiting_capture');
      this.deps.capture!.open(awaiting);
      return awaiting;
    }
    this.enqueue(job.id);
    return this.dto(job.id);
  }

  async createUniqueize(input: UniqueizeInput): Promise<JobDTO> {
    if (input.nextToSources) {
      // Each copy goes into its own site's folder: every one must exist (it holds the site, so
      // it is never created) and take the copy.
      for (const dir of new Set(input.sources.map((p) => dirname(resolve(p))))) {
        const check = await checkDirectory(dir);
        if (!check.exists || !check.writable) {
          fail(
            'FS_ERROR',
            check.exists
              ? message('errors.cantWriteNextToSites', { dir })
              : message('errors.folderMissing', { dir }),
            {
              issues: [{ path: ['outputDir'], message: check.exists ? 'Not writable' : 'Missing' }],
            },
          );
        }
      }
    } else {
      // Results go next to the sites, never inside one (they would end up in its next result).
      const out = resolve(input.outputDir);
      if (input.sources.some((s) => isInsidePath(resolve(s), out))) {
        fail('VALIDATION_ERROR', message('errors.outsideSiteFolders'), {
          issues: [{ path: ['outputDir'], message: 'Inside a site folder' }],
        });
      }
      await this.assertWritable(input.outputDir);
    }
    const first = input.sources[0]!;
    const n = input.sources.length;
    const job = this.insert({
      type: 'uniqueize',
      mode: null,
      title: n === 1 ? basename(first) : `${n} sites`,
      input,
      options: input.options,
      outputDir: input.outputDir,
      presetId: input.presetId,
      parentJobId: input.parentJobId,
    });
    this.enqueue(job.id);
    return this.dto(job.id);
  }

  /** Creates a missing output folder when its parent allows it, then requires it writable. */
  private async assertWritable(dir: string): Promise<void> {
    const check = await prepareOutputDirectory(dir);
    if (!check.exists || !check.writable) {
      fail(
        'FS_ERROR',
        check.exists ? message('errors.cantWriteFolder') : message('errors.folderDoesntExist'),
        {
          issues: [{ path: ['outputDir'], message: check.exists ? 'Not writable' : 'Missing' }],
        },
      );
    }
  }

  private insert(v: {
    type: 'scrape' | 'uniqueize';
    mode: 'static' | 'interactive' | null;
    title: string;
    input: ScrapeInput | UniqueizeInput;
    options: unknown;
    outputDir: string | null;
    presetId: string | undefined;
    parentJobId: string | undefined;
  }): JobDTO {
    const id = this.deps.newId();
    const presetId = v.presetId && this.presetExists(v.presetId) ? v.presetId : null;
    const parentJobId =
      v.parentJobId && this.deps.repo.getRow(v.parentJobId) ? v.parentJobId : null;
    const row = this.deps.repo.insert({
      id,
      type: v.type,
      mode: v.mode,
      status: 'queued',
      title: v.title,
      inputJson: JSON.stringify(v.input),
      optionsJson: JSON.stringify(v.options),
      outputDir: v.outputDir,
      parentJobId,
      presetId,
      createdAt: this.now(),
    });
    const dto = this.deps.repo.toDTO(row);
    this.deps.emit('job.updated', dto);
    return dto;
  }

  private presetExists(id: string): boolean {
    // Presets may have been deleted between opening the form and submitting it.
    return this.deps.repo.presetExists(id);
  }

  // ── state machine and queue ─────────────────────────────────────────────

  /** Applies a JOB-2 transition, persists it and emits `job.updated`. */
  private transition(
    id: string,
    to: JobStatus,
    extra: Partial<{
      summaryJson: string;
      errorCode: string | null;
      errorMessage: string | null;
      errorKey: string | null;
      errorParamsJson: string | null;
      outputDir: string;
      title: string;
    }> = {},
  ): JobDTO {
    const row = this.row(id);
    if (!canTransition(row.status, to)) {
      this.deps.engineLog?.('error', id, `Invalid job transition ${row.status} → ${to}`);
      fail('CONFLICT', message('errors.jobFinished'));
    }
    const at = this.now();
    const set = {
      status: to,
      ...extra,
      ...(to === 'running' ? { startedAt: at, finishedAt: null, ...errorColumns(null) } : {}),
      ...(FINISHED_STATUSES.includes(to) ? { finishedAt: at } : {}),
    };
    const dto = this.deps.repo.toDTO(this.deps.repo.update(id, set)!);
    this.deps.emit('job.updated', dto);
    if (FINISHED_STATUSES.includes(to)) {
      // CAP-8: the temp snapshot directory goes when the job finishes or is cancelled.
      if (row.mode === 'interactive') {
        void this.deps
          .removeTempDir?.(id)
          .catch((e: unknown) =>
            this.deps.engineLog?.('warn', id, `Removing the snapshot folder failed: ${String(e)}`),
          );
      }
      this.deps.onFinished?.(dto);
    }
    return dto;
  }

  private enqueue(id: string): void {
    this.queue.push(id);
    this.pump();
  }

  /** Starts queued jobs while there are free slots (FIFO). */
  private pump(): void {
    const max = this.deps.settings.getStored().general.maxConcurrentJobs;
    while (this.running.size < max && this.queue.length > 0) {
      const id = this.queue.shift()!;
      const row = this.deps.repo.getRow(id);
      if (!row || (row.status !== 'queued' && row.status !== 'awaiting_capture')) continue;
      this.start(id);
    }
  }

  private start(id: string): void {
    const queued = this.dto(id);
    let settings: ReturnType<SettingsService['engineNetSettings']>;
    try {
      settings =
        queued.type === 'scrape'
          ? this.deps.settings.engineNetSettings((queued.input as ScrapeInput).proxyId)
          : this.deps.settings.defaultNetSettings();
    } catch (e) {
      // The capture's proxy was deleted while the job waited.
      this.documents.delete(id);
      this.transition(id, 'failed', {
        errorCode: 'VALIDATION_ERROR',
        errorMessage: e instanceof Error ? e.message : String(e),
      });
      return;
    }
    const dto = this.transition(id, 'running');
    this.running.add(id);
    this.live.set(id, this.createLive(id));
    let job: HostJob;
    if (dto.type === 'scrape') {
      this.logProxy(id, dto);
      const options = dto.options as { filters?: FilterSnapshot };
      job = {
        type: 'scrape',
        documents: this.documents.get(id) ?? null,
        input: dto.input as ScrapeInput,
        settings,
        filters: options.filters ?? this.deps.filters.snapshot(),
      };
      this.documents.delete(id);
    } else {
      job = { type: 'uniqueize', input: dto.input as UniqueizeInput, settings };
    }
    this.progress(id, { stage: dto.type === 'scrape' ? 'fetching' : 'rewriting', ratio: 0 });
    this.deps.host.run(id, job);
  }

  /** Logs the proxy a capture connects through, as it is now (it may have changed since). */
  private logProxy(id: string, job: JobDTO): void {
    const proxyId = (job.input as ScrapeInput).proxyId;
    let line: string;
    try {
      line = usedProxyLog(this.deps.settings.usedProxy(proxyId));
    } catch {
      line = usedProxyLog(job.proxy);
    }
    this.log(id, 'info', line);
  }

  /**
   * Before the database closes (quit): writes the logs and assets running jobs still hold and
   * stops their timers, so nothing is written to a closed database.
   */
  dispose(): void {
    for (const live of this.live.values()) {
      live.progress.cancel();
      live.logs.flush();
      live.assets.flush();
    }
    this.live.clear();
  }

  private createLive(jobId: string): Live {
    return {
      ratio: 0,
      progress: new Throttle<JobProgress>(
        PROGRESS_INTERVAL_MS,
        (p) => this.deps.emit('job.progress', p),
        this.now,
      ),
      logs: new Batcher(LOG_INTERVAL_MS, (lines) => this.persistLogs(jobId, lines)),
      assets: new Batcher(ASSET_PERSIST_MS, (assets) =>
        this.deps.repo.upsertAssets(jobId, assets, this.deps.newId),
      ),
    };
  }

  private progress(
    jobId: string,
    p: {
      stage: JobProgress['stage'];
      ratio: number;
      counters?: JobProgress['counters'];
      message?: string;
    },
  ): void {
    const live = this.live.get(jobId);
    if (!live) return;
    live.ratio = Math.max(live.ratio, Math.min(1, Math.max(0, p.ratio)));
    live.progress.push({
      jobId,
      stage: p.stage,
      ratio: live.ratio,
      counters: p.counters ?? {
        assetsDone: 0,
        assetsTotal: 0,
        assetsFailed: 0,
        filesDone: 0,
        filesTotal: 0,
      },
      ...(p.message ? { message: p.message } : {}),
    });
  }

  private persistLogs(
    jobId: string,
    lines: Array<{ ts: number; level: LogLevel; message: string }>,
  ): void {
    if (!this.deps.repo.getRow(jobId)) return;
    const debug = this.deps.settings.getStored().ui.debugLogging;
    const kept = lines.filter((l) => debug || l.level !== 'debug');
    const stored: JobLog[] = this.deps.repo.appendLogs(jobId, kept);
    if (stored.length) this.deps.emit('job.log', stored);
  }

  /** Adds a log line to a job (main-side messages such as "Cancelled by the user"). */
  log(jobId: string, level: LogLevel, message: string): void {
    const text = this.deps.redact ? this.deps.redact(message) : message;
    this.deps.engineLog?.(level, jobId, text);
    const live = this.live.get(jobId);
    const line = { ts: this.now(), level, message: text };
    if (live) live.logs.push(line);
    else this.persistLogs(jobId, [line]);
  }

  // ── host messages ────────────────────────────────────────────────────────

  private onHostMessage(m: HostToMain): void {
    const live = this.live.get(m.jobId);
    if (!live) return;
    switch (m.kind) {
      case 'assets':
        live.assets.push(...m.assets);
        return;
      case 'event': {
        const e = m.event;
        if (e.type === 'progress') {
          this.progress(m.jobId, e);
        } else if (e.type === 'log') {
          this.log(m.jobId, e.level, e.message);
        } else {
          this.deps.repo.upsertOutput(m.jobId, e.output, this.deps.newId);
        }
        return;
      }
      case 'result':
        this.finish(m);
        return;
    }
  }

  private finish(m: Extract<HostToMain, { kind: 'result' }>): void {
    if (this.retrying.has(m.jobId)) return this.finishRetry(m);
    const live = this.live.get(m.jobId);
    live?.assets.flush();
    live?.logs.flush();
    if (live && (m.status === 'succeeded' || m.status === 'partial')) {
      this.progress(m.jobId, { stage: 'done', ratio: 1 });
    }
    live?.progress.flush();
    this.live.delete(m.jobId);
    this.running.delete(m.jobId);
    const finalHost = m.summary.finalUrl ? safeHost(m.summary.finalUrl) : undefined;
    try {
      this.transition(m.jobId, m.status, {
        summaryJson: JSON.stringify(m.summary),
        ...errorColumns(m.error ?? null),
        ...(m.outputDir ? { outputDir: m.outputDir } : {}),
        ...(finalHost ? { title: finalHost } : {}),
      });
    } catch {
      /* the job was deleted or already finished */
    }
    this.pump();
  }

  /** HIS-4 step 3: the status and summary are recomputed from the asset table. */
  private finishRetry(m: Extract<HostToMain, { kind: 'result' }>): void {
    const before = this.retrying.get(m.jobId)!;
    this.retrying.delete(m.jobId);
    const live = this.live.get(m.jobId);
    live?.assets.flush();
    if (m.error && m.status === 'failed')
      this.log(m.jobId, 'error', `Retry failed: ${m.error.message}`);
    live?.logs.flush();
    if (live) this.progress(m.jobId, { stage: 'done', ratio: 1 });
    live?.progress.flush();
    this.live.delete(m.jobId);
    this.running.delete(m.jobId);
    try {
      const summary = retriedSummary(before, this.deps.repo.assetCounts(m.jobId), m.summary);
      const partial =
        (summary.assetsFailed ?? 0) > 0 ||
        (summary.pagesFailed ?? 0) > 0 ||
        (summary.httpStatus ?? 0) >= 400;
      this.transition(m.jobId, partial ? 'partial' : 'succeeded', {
        summaryJson: JSON.stringify(summary),
        errorCode: null,
        errorMessage: null,
      });
    } catch {
      /* the job was deleted */
    }
    this.pump();
  }

  private onHostCrash(reason: string): void {
    for (const id of [...this.running]) {
      if (this.retrying.has(id)) {
        const before = this.retrying.get(id)!;
        this.retrying.delete(id);
        const live = this.live.get(id);
        live?.assets.flush();
        live?.logs.flush();
        live?.progress.cancel();
        this.live.delete(id);
        this.running.delete(id);
        this.deps.engineLog?.('error', id, `Engine host crashed during a retry: ${reason}`);
        try {
          this.transition(id, 'partial', { summaryJson: JSON.stringify(before) });
        } catch {
          /* deleted */
        }
        continue;
      }
      const live = this.live.get(id);
      live?.assets.flush();
      live?.logs.flush();
      live?.progress.cancel();
      this.live.delete(id);
      this.running.delete(id);
      this.deps.engineLog?.('error', id, `Engine host crashed: ${reason}`);
      try {
        this.transition(id, 'failed', {
          summaryJson: JSON.stringify({ durationMs: 0, warnings: [] }),
          ...errorColumns(appError('ENGINE_CRASHED', CRASHED_MESSAGE)),
        });
      } catch {
        /* already finished */
      }
    }
    this.pump();
  }

  // ── commands ─────────────────────────────────────────────────────────────

  /** JOB-4. Running jobs finish as `cancelled` when the engine reports back. */
  cancel(id: string): JobDTO {
    const row = this.row(id);
    switch (row.status) {
      case 'queued': {
        const i = this.queue.indexOf(id);
        if (i >= 0) this.queue.splice(i, 1);
        return this.transition(id, 'cancelled', cancelledError());
      }
      case 'awaiting_capture':
        this.deps.capture?.close(id);
        this.documents.delete(id);
        return this.transition(id, 'cancelled', cancelledError());
      case 'running': {
        this.deps.host.cancel(id);
        this.log(id, 'info', 'Cancelled by the user');
        return this.deps.repo.toDTO(row);
      }
      default:
        fail('CONFLICT', message('errors.jobFinished'));
    }
  }

  /** Interactive capture finished: the snapshots become the documents and the job is queued (CAP). */
  submitCapture(id: string, documents: DocInput[]): JobDTO {
    const row = this.row(id);
    if (row.status !== 'awaiting_capture') fail('CONFLICT', message('errors.captureClosed'));
    this.documents.set(id, documents);
    this.enqueue(id);
    return this.dto(id);
  }

  /** HIS-3: a new job with the same input and options. */
  async rerun(id: string): Promise<JobDTO> {
    const job = this.dto(id);
    const exists = this.deps.pathExists ?? (async (p: string) => (await checkDirectory(p)).exists);
    const input = job.input as Partial<UniqueizeInput>;
    if (job.type === 'uniqueize' && input.nextToSources) {
      // Copies go next to their sites: what matters is whether the sites are still there.
      const sources = input.sources ?? [];
      // Folders and archives alike (checkDirectory only knows folders).
      const there =
        this.deps.pathExists ??
        ((p: string) =>
          lstat(p).then(
            () => true,
            () => false,
          ));
      const found = await Promise.all(sources.map((p) => there(p)));
      const missing = found.filter((f) => !f).length;
      if (missing) {
        fail(
          'VALIDATION_ERROR',
          missing === sources.length
            ? message('errors.sitesGone')
            : message('errors.someSitesGone', { count: missing, total: sources.length }),
          { issues: [{ path: ['sources'], message: 'Missing' }], input: job.input },
        );
      }
    }
    // A deleted folder is created again (in createScrape/createUniqueize) when its parent allows.
    const dir = job.input.outputDir;
    if (!input.nextToSources && !(await exists(dir)) && !(await checkDirectory(dir)).creatable) {
      fail('VALIDATION_ERROR', message('errors.outputFolderGone'), {
        issues: [{ path: ['outputDir'], message: 'Missing' }],
        input: job.input,
      });
    }
    const presetId = job.input.presetId;
    return job.type === 'scrape'
      ? this.createScrape({
          ...(job.input as ScrapeInput),
          parentJobId: id,
          ...(presetId ? { presetId } : {}),
        })
      : this.createUniqueize({
          ...(job.input as UniqueizeInput),
          parentJobId: id,
          ...(presetId ? { presetId } : {}),
        });
  }

  /**
   * HIS-4: re-downloads the failed assets of a partial capture with the current network settings.
   * The job runs again (partial → running) and ends succeeded or partial.
   */
  async retryFailedAssets(id: string): Promise<JobDTO> {
    const job = this.dto(id);
    if (job.type !== 'scrape' || job.status !== 'partial' || !job.outputDir) {
      fail('CONFLICT', message('errors.retryOnlyPartial'));
    }
    const assets = this.deps.repo.allAssets(id);
    if (!assets.some((a) => a.status === 'failed')) {
      fail('CONFLICT', message('errors.noFailedAssets'));
    }
    const exists = this.deps.pathExists ?? (async (p: string) => (await checkDirectory(p)).exists);
    if (!(await exists(job.outputDir))) {
      fail('FS_ERROR', message('errors.captureFolderGone'));
    }
    if (this.running.size >= this.deps.settings.getStored().general.maxConcurrentJobs) {
      fail('CONFLICT', message('errors.waitForRunning'));
    }
    // Fails when the capture's proxy was deleted, so it comes before the job starts running.
    const settings = this.deps.settings.engineNetSettings((job.input as ScrapeInput).proxyId);
    const pages = this.deps.repo
      .outputs(id)
      .filter((o) => o.kind === 'page' && o.status === 'ok')
      .map((o) => ({ ordinal: o.ordinal, path: o.path, url: o.source }));
    this.retrying.set(id, job.summary ?? { durationMs: 0, warnings: [] });
    const dto = this.transition(id, 'running');
    this.running.add(id);
    this.live.set(id, this.createLive(id));
    this.log(id, 'info', 'Retrying failed assets');
    this.logProxy(id, job);
    this.progress(id, { stage: 'downloading', ratio: 0 });
    this.deps.host.run(id, {
      type: 'scrape-retry',
      outputDir: job.outputDir,
      assets,
      pages,
      settings,
    });
    return dto;
  }

  /** HIS-5: prefill data for uniqueizing a capture: its folder is the site, saved next to it. */
  uniqueizeOutput(id: string): { sources: string[]; outputDir: string; title: string } {
    const job = this.dto(id);
    if (
      job.type !== 'scrape' ||
      (job.status !== 'succeeded' && job.status !== 'partial') ||
      !job.outputDir
    ) {
      fail('CONFLICT', message('errors.uniqueizeOnlyFinished'));
    }
    return { sources: [job.outputDir], outputDir: dirname(job.outputDir), title: job.title };
  }

  /** HIS-6: deletes records; with `deleteFiles`, moves outputs to the OS trash. Active jobs are skipped. */
  async delete(
    ids: readonly string[],
    deleteFiles: boolean,
  ): Promise<{ deleted: number; skipped: string[] }> {
    const skipped: string[] = [];
    const deletable: string[] = [];
    const trashPaths: string[] = [];
    for (const id of ids) {
      const row = this.deps.repo.getRow(id);
      if (!row) continue;
      if (ACTIVE_STATUSES.includes(row.status)) {
        skipped.push(id);
        continue;
      }
      deletable.push(id);
      if (!deleteFiles) continue;
      if (row.type === 'scrape') {
        if (row.outputDir) trashPaths.push(row.outputDir);
      } else {
        for (const o of this.deps.repo.outputs(id)) if (o.status === 'ok') trashPaths.push(o.path);
      }
    }
    if (deleteFiles && this.deps.trash) {
      const exists = this.deps.pathExists ?? (async () => true);
      for (const p of trashPaths) {
        if (await exists(p)) await this.deps.trash(p);
      }
    }
    const deleted = this.deps.repo.delete(deletable);
    return { deleted, skipped };
  }

  /** JOB-5: marks unfinished jobs interrupted and removes their temp folders. Call once at start-up. */
  async recover(): Promise<number> {
    const stale = this.deps.repo.byStatus(ACTIVE_STATUSES);
    for (const row of stale) {
      this.deps.repo.update(row.id, {
        status: 'failed',
        ...errorColumns(appError('INTERRUPTED', INTERRUPTED_MESSAGE)),
        finishedAt: this.now(),
      });
      await this.deps.removeTempDir?.(row.id).catch(() => undefined);
    }
    return stale.length;
  }

  /** History retention at start-up. */
  prune(): number {
    return this.deps.repo.prune(this.deps.settings.getStored().general.historyLimit);
  }

  /** Re-reads `maxConcurrentJobs` (after a settings change) and starts queued jobs if slots opened. */
  settingsChanged(): void {
    this.pump();
  }

  get activeJobIds(): string[] {
    return [...this.running];
  }

  get queuedJobIds(): string[] {
    return [...this.queue];
  }
}

const FAILED_WARNING = /^\d+ assets? couldn't be downloaded and still point to the web$/;

/** The capture summary after a retry: asset counts from the table, bytes and time added. */
export function retriedSummary(
  before: JobSummary,
  counts: { total: number; downloaded: number; failed: number; skipped: number },
  retry: JobSummary,
): JobSummary {
  const warnings = before.warnings.filter((w) => !FAILED_WARNING.test(w));
  if (counts.failed > 0) {
    warnings.push(
      `${counts.failed} asset${counts.failed === 1 ? '' : 's'} couldn't be downloaded and still point to the web`,
    );
  }
  for (const w of retry.warnings) if (!warnings.includes(w)) warnings.push(w);
  return {
    ...before,
    assetsTotal: counts.total,
    assetsDownloaded: counts.downloaded,
    assetsFailed: counts.failed,
    assetsSkipped: counts.skipped,
    bytes: (before.bytes ?? 0) + (retry.bytes ?? 0),
    durationMs: before.durationMs + retry.durationMs,
    warnings,
  };
}

function cancelledError() {
  return errorColumns(appError('CANCELLED', message('errors.cancelled')));
}

/** The jobs-table columns of an error: English text, plus its translation key and values. */
function errorColumns(e: AppError | null) {
  return {
    errorCode: e?.code ?? null,
    errorMessage: e?.message ?? null,
    errorKey: e?.key ?? null,
    errorParamsJson: e?.params ? JSON.stringify(e.params) : null,
  };
}

function safeHost(url: string): string | undefined {
  try {
    return new URL(url).host || undefined;
  } catch {
    return undefined;
  }
}
