import {
  JobSummary,
  UsedProxy,
  type AppError,
  type AssetStatus,
  type AssetType,
  type JobAsset,
  type JobAssetUpsert,
  type JobDTO,
  type JobLog,
  type JobOutput,
  type JobOutputUpsert,
  type JobStatus,
  type JobType,
  type LogLevel,
  type MessageParams,
} from '@scrapper/contracts';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  inArray,
  lt,
  notInArray,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { Db } from '../db';
import {
  jobAssets,
  jobLogs,
  jobOutputs,
  jobs,
  presets,
  type JobAssetRow,
  type JobInsert,
  type JobOutputRow,
  type JobRow,
} from '../db/schema';

export const MAX_LOG_LINES = 2000;
export const ACTIVE_STATUSES: readonly JobStatus[] = ['queued', 'awaiting_capture', 'running'];
export const FINISHED_STATUSES: readonly JobStatus[] = [
  'succeeded',
  'partial',
  'failed',
  'cancelled',
];

export interface JobListQuery {
  type?: JobType;
  status?: JobStatus[];
  q?: string;
  from?: number;
  to?: number;
  cursor?: string;
  limit?: number;
}

export interface AssetQuery {
  status?: AssetStatus[];
  type?: AssetType[];
  q?: string;
  cursor?: string;
  limit?: number;
}

const encodeCursor = (parts: Array<string | number>) =>
  Buffer.from(parts.join('\u0000')).toString('base64url');
const decodeCursor = (cursor: string) =>
  Buffer.from(cursor, 'base64url').toString().split('\u0000');

/** Escapes `%`, `_` and `\` for `LIKE … ESCAPE '\'`. */
export const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** Uniqueize jobs before 2.0.6 listed HTML files as `files`; they show as the job's sources. */
function legacyInput(type: JobRow['type'], input: JobDTO['input']): JobDTO['input'] {
  if (type !== 'uniqueize' || 'sources' in input || !('files' in input)) return input;
  const { files, ...rest } = input as unknown as { files: unknown } & Record<string, unknown>;
  return { ...rest, sources: Array.isArray(files) ? files : [] } as unknown as JobDTO['input'];
}

function parseJson<T>(text: string | null, fallback: T, warn?: (m: string) => void): T {
  if (text === null) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    warn?.('Invalid stored JSON replaced with the default');
    return fallback;
  }
}

export class JobRepository {
  constructor(
    private readonly db: Db,
    private readonly warn?: (message: string) => void,
  ) {}

  toDTO(r: JobRow): JobDTO {
    const summary = r.summaryJson
      ? JobSummary.safeParse(parseJson(r.summaryJson, null, this.warn))
      : undefined;
    const options = parseJson<unknown>(r.optionsJson, {}, this.warn);
    // A capture saves its proxy in its options when it is created.
    const proxy =
      r.type === 'scrape' && options && typeof options === 'object' && 'proxy' in options
        ? UsedProxy.safeParse(options.proxy)
        : undefined;
    return {
      id: r.id,
      type: r.type,
      ...(r.mode ? { mode: r.mode } : {}),
      status: r.status,
      title: r.title,
      input: legacyInput(r.type, parseJson(r.inputJson, {} as JobDTO['input'], this.warn)),
      options,
      ...(r.outputDir ? { outputDir: r.outputDir } : {}),
      ...(proxy?.success ? { proxy: proxy.data } : {}),
      ...(summary?.success ? { summary: summary.data } : {}),
      ...(r.errorCode
        ? {
            error: {
              code: r.errorCode as AppError['code'],
              message: r.errorMessage ?? '',
              ...(r.errorKey ? { key: r.errorKey } : {}),
              ...(r.errorParamsJson
                ? { params: parseJson(r.errorParamsJson, {}, this.warn) as MessageParams }
                : {}),
            },
          }
        : {}),
      ...(r.parentJobId ? { parentJobId: r.parentJobId } : {}),
      createdAt: r.createdAt,
      ...(r.startedAt !== null ? { startedAt: r.startedAt } : {}),
      ...(r.finishedAt !== null ? { finishedAt: r.finishedAt } : {}),
    };
  }

  insert(row: JobInsert): JobRow {
    this.db.insert(jobs).values(row).run();
    return this.getRow(row.id)!;
  }

  getRow(id: string): JobRow | undefined {
    return this.db.select().from(jobs).where(eq(jobs.id, id)).get();
  }

  update(id: string, set: Partial<JobInsert>): JobRow | undefined {
    this.db.update(jobs).set(set).where(eq(jobs.id, id)).run();
    return this.getRow(id);
  }

  byStatus(statuses: readonly JobStatus[]): JobRow[] {
    return this.db
      .select()
      .from(jobs)
      .where(inArray(jobs.status, [...statuses]))
      .orderBy(asc(jobs.createdAt), asc(jobs.id))
      .all();
  }

  /** HIS-1: newest first, cursor pagination, LIKE search on title, URL and file names. */
  list(query: JobListQuery = {}): { items: JobDTO[]; nextCursor?: string; total: number } {
    const limit = query.limit ?? 50;
    const conds: SQL[] = [];
    if (query.type) conds.push(eq(jobs.type, query.type));
    if (query.status?.length) conds.push(inArray(jobs.status, query.status));
    if (query.from !== undefined) conds.push(sql`${jobs.createdAt} >= ${query.from}`);
    if (query.to !== undefined) conds.push(sql`${jobs.createdAt} <= ${query.to}`);
    if (query.q?.trim()) {
      const p = likePattern(query.q.trim());
      conds.push(
        or(
          sql`${jobs.title} LIKE ${p} ESCAPE '\\'`,
          sql`json_extract(${jobs.inputJson}, '$.url') LIKE ${p} ESCAPE '\\'`,
          sql`EXISTS (SELECT 1 FROM json_each(${jobs.inputJson}, '$.sources') WHERE value LIKE ${p} ESCAPE '\\')`,
          // Uniqueize jobs before 2.0.6 listed HTML files.
          sql`EXISTS (SELECT 1 FROM json_each(${jobs.inputJson}, '$.files') WHERE value LIKE ${p} ESCAPE '\\')`,
        )!,
      );
    }
    const filter = conds.length ? and(...conds) : undefined;
    const total = this.db.select({ n: count() }).from(jobs).where(filter).get()?.n ?? 0;

    const page: SQL[] = filter ? [filter] : [];
    if (query.cursor) {
      const [createdAt, id] = decodeCursor(query.cursor);
      const at = Number(createdAt);
      if (Number.isFinite(at) && id) {
        page.push(or(lt(jobs.createdAt, at), and(eq(jobs.createdAt, at), lt(jobs.id, id)))!);
      }
    }
    const rows = this.db
      .select()
      .from(jobs)
      .where(page.length ? and(...page) : undefined)
      .orderBy(desc(jobs.createdAt), desc(jobs.id))
      .limit(limit + 1)
      .all();
    const items = rows.slice(0, limit).map((r) => this.toDTO(r));
    const last = rows[limit - 1];
    return {
      items,
      total,
      ...(rows.length > limit && last
        ? { nextCursor: encodeCursor([last.createdAt, last.id]) }
        : {}),
    };
  }

  presetExists(id: string): boolean {
    return Boolean(
      this.db.select({ id: presets.id }).from(presets).where(eq(presets.id, id)).get(),
    );
  }

  delete(ids: readonly string[]): number {
    if (ids.length === 0) return 0;
    return this.db
      .delete(jobs)
      .where(inArray(jobs.id, [...ids]))
      .run().changes;
  }

  /** History retention: keeps the newest `limit` finished jobs (files are not touched). */
  prune(limit: number): number {
    const keep = this.db
      .select({ id: jobs.id })
      .from(jobs)
      .where(inArray(jobs.status, [...FINISHED_STATUSES]))
      .orderBy(desc(jobs.createdAt), desc(jobs.id))
      .limit(limit)
      .all()
      .map((r) => r.id);
    return this.db
      .delete(jobs)
      .where(
        and(
          inArray(jobs.status, [...FINISHED_STATUSES]),
          keep.length ? notInArray(jobs.id, keep) : undefined,
        ),
      )
      .run().changes;
  }

  /** Every recorded output folder and output file path (for the open-path allow-list). */
  knownOutputPaths(): { dirs: string[]; files: string[] } {
    const dirs = this.db
      .selectDistinct({ d: jobs.outputDir })
      .from(jobs)
      .all()
      .map((r) => r.d)
      .filter((d): d is string => Boolean(d));
    const files = this.db
      .selectDistinct({ p: jobOutputs.path })
      .from(jobOutputs)
      .all()
      .map((r) => r.p);
    return { dirs, files };
  }

  // ── outputs ──────────────────────────────────────────────────────────────

  upsertOutput(jobId: string, output: JobOutputUpsert, newId: () => string): void {
    const values = {
      path: output.path,
      source: output.source,
      status: output.status,
      bytes: output.bytes ?? null,
      httpStatus: output.httpStatus ?? null,
      error: output.error ?? null,
    };
    this.db
      .insert(jobOutputs)
      .values({ id: newId(), jobId, kind: output.kind, ordinal: output.ordinal, ...values })
      .onConflictDoUpdate({
        target: [jobOutputs.jobId, jobOutputs.kind, jobOutputs.ordinal],
        set: values,
      })
      .run();
  }

  outputs(jobId: string): JobOutput[] {
    return this.db
      .select()
      .from(jobOutputs)
      .where(eq(jobOutputs.jobId, jobId))
      .orderBy(asc(jobOutputs.kind), asc(jobOutputs.ordinal))
      .all()
      .map((r: JobOutputRow) => ({
        id: r.id,
        jobId: r.jobId,
        kind: r.kind,
        ordinal: r.ordinal,
        path: r.path,
        source: r.source,
        status: r.status,
        ...(r.bytes !== null ? { bytes: r.bytes } : {}),
        ...(r.httpStatus !== null ? { httpStatus: r.httpStatus } : {}),
        ...(r.error !== null ? { error: r.error } : {}),
      }));
  }

  // ── assets ───────────────────────────────────────────────────────────────

  upsertAssets(jobId: string, assets: readonly JobAssetUpsert[], newId: () => string): void {
    if (assets.length === 0) return;
    this.db.transaction((tx) => {
      for (const a of assets) {
        const values = {
          type: a.type,
          localPath: a.localPath ?? null,
          status: a.status,
          httpStatus: a.httpStatus ?? null,
          bytes: a.bytes ?? null,
          contentType: a.contentType ?? null,
          error: a.error ?? null,
          attempts: a.attempts,
          referencedBy: JSON.stringify(a.referencedBy),
        };
        tx.insert(jobAssets)
          .values({ id: newId(), jobId, url: a.url, ...values })
          .onConflictDoUpdate({ target: [jobAssets.jobId, jobAssets.url], set: values })
          .run();
      }
    });
  }

  private toAsset(r: JobAssetRow): JobAsset {
    return {
      id: r.id,
      jobId: r.jobId,
      url: r.url,
      type: r.type,
      ...(r.localPath !== null ? { localPath: r.localPath } : {}),
      status: r.status,
      ...(r.httpStatus !== null ? { httpStatus: r.httpStatus } : {}),
      ...(r.bytes !== null ? { bytes: r.bytes } : {}),
      ...(r.contentType !== null ? { contentType: r.contentType } : {}),
      ...(r.error !== null ? { error: r.error } : {}),
      attempts: r.attempts,
      referencedBy: parseJson<Array<number | string>>(r.referencedBy, [], this.warn),
    };
  }

  /** Every asset of a job (HIS-4 retry input). */
  allAssets(jobId: string): JobAsset[] {
    return this.db
      .select()
      .from(jobAssets)
      .where(eq(jobAssets.jobId, jobId))
      .orderBy(asc(jobAssets.url))
      .all()
      .map((r) => this.toAsset(r));
  }

  assets(jobId: string, query: AssetQuery = {}) {
    const limit = query.limit ?? 200;
    const conds: SQL[] = [eq(jobAssets.jobId, jobId)];
    if (query.status?.length) conds.push(inArray(jobAssets.status, query.status));
    if (query.type?.length) conds.push(inArray(jobAssets.type, query.type));
    if (query.q?.trim()) {
      const p = likePattern(query.q.trim());
      conds.push(
        or(
          sql`${jobAssets.url} LIKE ${p} ESCAPE '\\'`,
          sql`${jobAssets.localPath} LIKE ${p} ESCAPE '\\'`,
        )!,
      );
    }
    if (query.cursor)
      conds.push(gt(jobAssets.url, Buffer.from(query.cursor, 'base64url').toString()));
    const rows = this.db
      .select()
      .from(jobAssets)
      .where(and(...conds))
      .orderBy(asc(jobAssets.url))
      .limit(limit + 1)
      .all();
    const items = rows.slice(0, limit).map((r) => this.toAsset(r));
    const last = rows[limit - 1];
    return {
      items,
      ...(rows.length > limit && last
        ? { nextCursor: Buffer.from(last.url).toString('base64url') }
        : {}),
      counts: this.assetCounts(jobId),
    };
  }

  assetCounts(jobId: string) {
    const rows = this.db
      .select({ status: jobAssets.status, n: count() })
      .from(jobAssets)
      .where(eq(jobAssets.jobId, jobId))
      .groupBy(jobAssets.status)
      .all();
    const by = Object.fromEntries(rows.map((r) => [r.status, r.n])) as Partial<
      Record<AssetStatus, number>
    >;
    const downloaded = by.downloaded ?? 0;
    const failed = by.failed ?? 0;
    const skipped = by.skipped ?? 0;
    const pending = by.pending ?? 0;
    return { total: downloaded + failed + skipped + pending, downloaded, failed, skipped, pending };
  }

  // ── logs ─────────────────────────────────────────────────────────────────

  /** Appends log lines and drops the oldest beyond 2,000 per job. Returns the stored lines. */
  appendLogs(
    jobId: string,
    lines: ReadonlyArray<{ ts: number; level: LogLevel; message: string }>,
  ): JobLog[] {
    if (lines.length === 0) return [];
    const out: JobLog[] = [];
    this.db.transaction((tx) => {
      for (const line of lines) {
        const res = tx
          .insert(jobLogs)
          .values({ jobId, ...line })
          .run();
        out.push({ jobId, id: Number(res.lastInsertRowid), ...line });
      }
      const n =
        tx.select({ n: count() }).from(jobLogs).where(eq(jobLogs.jobId, jobId)).get()?.n ?? 0;
      if (n > MAX_LOG_LINES) {
        const cutoff = tx
          .select({ id: jobLogs.id })
          .from(jobLogs)
          .where(eq(jobLogs.jobId, jobId))
          .orderBy(desc(jobLogs.id))
          .limit(1)
          .offset(MAX_LOG_LINES - 1)
          .get();
        if (cutoff)
          tx.delete(jobLogs)
            .where(and(eq(jobLogs.jobId, jobId), lt(jobLogs.id, cutoff.id)))
            .run();
      }
    });
    return out;
  }

  /** Tail of the log (`afterId` absent) or lines after `afterId`, in ascending order. */
  logs(jobId: string, afterId?: number, limit = 500): JobLog[] {
    const rows =
      afterId === undefined
        ? this.db
            .select()
            .from(jobLogs)
            .where(eq(jobLogs.jobId, jobId))
            .orderBy(desc(jobLogs.id))
            .limit(limit)
            .all()
            .reverse()
        : this.db
            .select()
            .from(jobLogs)
            .where(and(eq(jobLogs.jobId, jobId), gt(jobLogs.id, afterId)))
            .orderBy(asc(jobLogs.id))
            .limit(limit)
            .all();
    return rows.map((r) => ({
      jobId: r.jobId,
      id: r.id,
      ts: r.ts,
      level: r.level,
      message: r.message,
    }));
  }
}
