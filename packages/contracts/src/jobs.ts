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

export const MAX_OUTPUT_NAME = 120;
const RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/**
 * Why a chosen result name can't be used, or null. It is one folder or file name (an archive's
 * `.zip` is added to it) that every supported system accepts.
 */
export function outputNameError(name: string): string | null {
  if (name.trim() === '') return 'Enter a name';
  if (name !== name.trim()) return "A name can't start or end with a space";
  if (name.length > MAX_OUTPUT_NAME) return `Use at most ${MAX_OUTPUT_NAME} characters`;
  // eslint-disable-next-line no-control-regex
  if (/[<>:"/\\|?*\u0000-\u001f]/.test(name)) return 'A name can\'t contain < > : " / \\ | ? or *';
  if (name === '.' || name === '..' || name.endsWith('.')) return "A name can't end with a dot";
  if (RESERVED_NAMES.test(name)) return 'Windows reserves this name';
  return null;
}

/** The folder a path is in (either separator; contracts run without node:path). */
export function parentOf(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '');
  const i = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  return i <= 0 ? trimmed.slice(0, i + 1) : trimmed.slice(0, i);
}

export const UniqueizeInput = z
  .object({
    /** Site folders (each with an index.html somewhere inside) and .zip archives. */
    sources: z
      .array(z.string().min(1))
      .min(1)
      .max(MAX_SITE_SOURCES)
      .refine((a) => new Set(a).size === a.length, { message: 'Sites must be unique' }),
    /** Where the copies go; with `nextToSources`, the first site's folder (the job's folder). */
    outputDir: z.string().min(1),
    /** Each copy goes next to its own site (the folder wasn't chosen); off for older jobs. */
    nextToSources: z.boolean().optional(),
    /**
     * Names chosen for the results, by source; others get `<name>-unique`. Without the `.zip` of
     * an archive, which is added.
     */
    outputNames: z
      .record(
        z.string(),
        z.string().superRefine((v, ctx) => {
          const error = outputNameError(v);
          if (error) ctx.addIssue({ code: 'custom', message: error });
        }),
      )
      .optional(),
    options: UniqueizeOptions,
    presetId: z.string().optional(),
    parentJobId: z.string().optional(),
  })
  .superRefine((input, ctx) => {
    const names = Object.entries(input.outputNames ?? {});
    for (const [source] of names) {
      if (!input.sources.includes(source)) {
        ctx.addIssue({
          code: 'custom',
          path: ['outputNames', source],
          message: 'Not a site in this job',
        });
      }
    }
    const seen = new Set<string>();
    for (const [source, name] of names) {
      // Copies saved next to their sites only clash with copies in the same folder.
      const key = `${input.nextToSources ? parentOf(source).toLowerCase() : ''}|${name.toLowerCase()}`;
      if (seen.has(key)) {
        ctx.addIssue({
          code: 'custom',
          path: ['outputNames', source],
          message: 'Another site already has this name',
        });
      }
      seen.add(key);
    }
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

/** True for a uniqueize job made from one site: its copy stands for the whole job. */
export function isSingleSite(job: Pick<JobDTO, 'type' | 'input'>): boolean {
  return job.type === 'uniqueize' && 'sources' in job.input && job.input.sources.length === 1;
}

/**
 * True when the job's results are in one folder. Copies saved next to sites in different
 * folders have none: each is opened from its own row.
 */
export function hasJobFolder(job: Pick<JobDTO, 'type' | 'input' | 'outputDir'>): boolean {
  if (!job.outputDir) return false;
  if (job.type !== 'uniqueize' || !('sources' in job.input) || !job.input.nextToSources)
    return true;
  return new Set(job.input.sources.map((s) => parentOf(s).toLowerCase())).size <= 1;
}

/**
 * Where "Open folder" leads (null: nowhere, see `hasJobFolder`). A one-site uniqueize job opens its copy (an archive is shown,
 * selected, in its folder); any other job opens its output folder.
 */
export function jobFolderTarget(
  job: Pick<JobDTO, 'type' | 'input' | 'outputDir'>,
  outputs: ReadonlyArray<Pick<JobOutput, 'kind' | 'status' | 'path'>>,
): { path: string; reveal: boolean } | null {
  if (!job.outputDir || !hasJobFolder(job)) return null;
  if (isSingleSite(job)) {
    const copy = outputs.find((o) => o.kind === 'uniqueized' && o.status === 'ok');
    if (copy) return { path: copy.path, reveal: /\.zip$/i.test(copy.path) };
  }
  return { path: job.outputDir, reveal: false };
}
