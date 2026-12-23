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
import { LinkPlaceholder } from './settings';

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

/**
 * The optional page changes on top of the fixed site uniqueization. Older presets carried more
 * flags (OpenGraph, alt text, cache busting, …); unknown keys are dropped when they are read.
 */
export const UniqueizeTransforms = z.object({
  colorJitter: z.boolean().default(true),
  homoglyphs: z.boolean().default(false),
});
export type UniqueizeTransforms = z.infer<typeof UniqueizeTransforms>;

/** Media and fonts renamed by default (UNIQUEIZER_INTEGRATION_PROMPT §2). */
export const DEFAULT_RENAME_EXTENSIONS = [
  'png',
  'jpg',
  'jpeg',
  'gif',
  'svg',
  'webp',
  'ico',
  'bmp',
  'avif',
  'apng',
  'tiff',
  'tif',
  'mp4',
  'webm',
  'ogg',
  'ogv',
  'mp3',
  'wav',
  'm4a',
  'woff',
  'woff2',
  'ttf',
  'eot',
  'otf',
] as const;

/** Extensions that are entry points or referenced from places the uniqueizer doesn't rewrite. */
export const NEVER_RENAMED_EXTENSIONS = ['html', 'htm', 'css', 'js', 'mjs', 'php', 'json'] as const;

const listItem = z.string().trim().min(1).max(200);

/** Advanced settings of the site uniqueizer; saved in presets with the other options. */
export const UniqueizeAdvanced = z.object({
  /** Folders copied byte for byte: no renaming, no path rewriting, no markup changes. */
  excludedFolders: z.array(listItem).max(50).default(['send']),
  /** Chance that a non-div element gets one of our data attributes. */
  randomAttrProbability: z.number().min(0).max(1).default(0.3),
  /** Only files with these extensions are renamed; empty renames folders only. */
  renameFileExtensions: z
    .array(listItem)
    .max(100)
    .default([...DEFAULT_RENAME_EXTENSIONS])
    .refine(
      (exts) =>
        !exts.some((e) =>
          (NEVER_RENAMED_EXTENSIONS as readonly string[]).includes(
            e.toLowerCase().replace(/^\.+/, ''),
          ),
        ),
      { message: 'Pages, styles and scripts are never renamed' },
    ),
  /** Exact file names (case-insensitive) that are never renamed. */
  keepFilenames: z.array(listItem).max(100).default(['favicon.ico']),
});
export type UniqueizeAdvanced = z.infer<typeof UniqueizeAdvanced>;

export const UniqueizeOptions = z.object({
  transforms: UniqueizeTransforms.default(UniqueizeTransforms.parse({})),
  /** What happens when `<name>-unique` already exists in the output folder. */
  onCollision: z.enum(['overwrite', 'suffix']).default('overwrite'),
  advanced: UniqueizeAdvanced.default(UniqueizeAdvanced.parse({})),
});
export type UniqueizeOptions = z.infer<typeof UniqueizeOptions>;

/** Sites per uniqueize job. */
export const MAX_SITE_SOURCES = 100;

/** Why a folder or archive can't be uniqueized. */
export type SiteProblem =
  | 'missing'
  | 'unreadable'
  | 'unsupported'
  | 'not-zip'
  | 'no-index'
  | 'too-large'
  | 'too-many-files'
  | 'damaged'
  | 'encrypted'
  | 'unsafe-path'
  | 'link'
  | 'duplicate'
  | 'nested';

/** `validate.sites`: one folder or archive as the Uniqueize screen lists it. */
export interface SiteCheck {
  path: string;
  ok: boolean;
  kind?: 'folder' | 'zip';
  /** Bytes inside (uncompressed for archives). */
  size?: number;
  files?: number;
  /** How many index.html pages it holds (each is uniqueized). */
  pages?: number;
  reason?: SiteProblem;
  error?: string;
}

export const UniqueizeInput = z.object({
  /** Site folders (each with an index.html somewhere inside) and .zip archives. */
  sources: z
    .array(z.string().min(1))
    .min(1)
    .max(MAX_SITE_SOURCES)
    .refine((a) => new Set(a).size === a.length, { message: 'Sites must be unique' }),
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
