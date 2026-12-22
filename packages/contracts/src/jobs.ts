import { z } from 'zod';
import type {
  AssetStatus,
  AssetType,
  JobStatus,
  JobType,
  LogLevel,
  OutputKind,
  OutputStatus,
  Stage,
} from './enums';
import { ScrapeMode } from './enums';
import type { AppError } from './errors';
import type { UsedProxy } from './proxy';
import { LinkPlaceholder, TransformFlags } from './settings';

export const ScrapeOptions = z.object({
  stripTrackers: z.boolean(),
  replaceLinks: z.boolean(),
  linkPlaceholder: LinkPlaceholder,
  computedStyles: z.boolean(),
});
export type ScrapeOptions = z.infer<typeof ScrapeOptions>;

export const ScrapeInput = z
  .object({
    url: z.string().min(1).max(4096),
    mode: ScrapeMode,
    outputDir: z.string().min(1),
    options: ScrapeOptions,
    presetId: z.string().optional(),
    parentJobId: z.string().optional(),
    /** A saved proxy (Settings → Network); without it the capture goes direct. */
    proxyId: z.string().min(1).max(64).optional(),
  })
  .refine((v) => v.mode === 'interactive' || !v.options.computedStyles, {
    message: 'Computed styles are only available in interactive mode',
    path: ['options', 'computedStyles'],
  });
export type ScrapeInput = z.infer<typeof ScrapeInput>;

export const UniqueizeOptions = z.object({
  transforms: TransformFlags,
  linkPlaceholder: LinkPlaceholder,
  onCollision: z.enum(['overwrite', 'suffix']),
});
export type UniqueizeOptions = z.infer<typeof UniqueizeOptions>;

export const UniqueizeInput = z.object({
  files: z
    .array(z.string().min(1))
    .min(1)
    .max(500)
    .refine((a) => new Set(a).size === a.length, { message: 'Files must be unique' }),
  outputDir: z.string().min(1),
  options: UniqueizeOptions,
  presetId: z.string().optional(),
  parentJobId: z.string().optional(),
});
export type UniqueizeInput = z.infer<typeof UniqueizeInput>;

export const JobSummary = z.object({
  pages: z.number().int().optional(),
  pagesFailed: z.number().int().optional(),
  httpStatus: z.number().int().optional(),
  finalUrl: z.string().optional(),
  assetsTotal: z.number().int().optional(),
  assetsDownloaded: z.number().int().optional(),
  assetsFailed: z.number().int().optional(),
  assetsSkipped: z.number().int().optional(),
  bytes: z.number().int().optional(),
  files: z.number().int().optional(),
  filesFailed: z.number().int().optional(),
  durationMs: z.number().int(),
  warnings: z.array(z.string()),
});
export type JobSummary = z.infer<typeof JobSummary>;

export interface JobDTO {
  id: string;
  type: JobType;
  mode?: ScrapeMode;
  status: JobStatus;
  title: string;
  input: ScrapeInput | UniqueizeInput;
  options: unknown;
  outputDir?: string;
  /** A capture's proxy as it was when the capture was created; absent for a direct capture. */
  proxy?: UsedProxy;
  summary?: JobSummary;
  error?: Pick<AppError, 'code' | 'message'>;
  parentJobId?: string;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
}

export interface JobOutput {
  id: string;
  jobId: string;
  kind: OutputKind;
  ordinal: number;
  path: string;
  source: string;
  status: OutputStatus;
  bytes?: number;
  httpStatus?: number;
  error?: string;
}
export type JobOutputUpsert = Omit<JobOutput, 'id' | 'jobId'>;

export interface JobAsset {
  id: string;
  jobId: string;
  url: string;
  type: AssetType;
  localPath?: string;
  status: AssetStatus;
  httpStatus?: number;
  bytes?: number;
  contentType?: string;
  error?: string;
  attempts: number;
  referencedBy: Array<number | string>;
}
export type JobAssetUpsert = Omit<JobAsset, 'id' | 'jobId'>;

export interface JobLog {
  jobId: string;
  id: number;
  ts: number;
  level: LogLevel;
  message: string;
}

export interface ProgressCounters {
  assetsDone: number;
  assetsTotal: number;
  assetsFailed: number;
  filesDone: number;
  filesTotal: number;
}

export interface JobProgress {
  jobId: string;
  stage: Stage;
  ratio: number;
  counters: ProgressCounters;
  message?: string;
}

/** JOB-2: allowed status transitions. */
export const JOB_TRANSITIONS: Readonly<Record<JobStatus, readonly JobStatus[]>> = {
  queued: ['running', 'awaiting_capture', 'cancelled', 'failed'],
  awaiting_capture: ['running', 'cancelled', 'failed'],
  running: ['succeeded', 'partial', 'failed', 'cancelled'],
  succeeded: ['running'],
  partial: ['running'],
  failed: [],
  cancelled: [],
};

export function canTransition(from: JobStatus, to: JobStatus): boolean {
  return JOB_TRANSITIONS[from].includes(to);
}
