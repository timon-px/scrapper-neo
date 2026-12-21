import type { LogLevel, Stage } from './enums';
import type { AppError } from './errors';
import type { FilterSnapshot } from './filters';
import type { JobAssetUpsert, JobOutputUpsert, JobSummary, ProgressCounters } from './jobs';

/** An interactive snapshot handed to the engine as a document input. */
export interface DocInput {
  ordinal: number;
  html: string;
  /** `location.href` at capture time. */
  url: string;
  styles?: string | null;
  unreadableStylesheets?: string[];
}

export type EngineEvent =
  | { type: 'progress'; stage: Stage; ratio: number; counters: ProgressCounters; message?: string }
  | { type: 'log'; level: LogLevel; message: string }
  | { type: 'asset'; asset: JobAssetUpsert }
  | { type: 'output'; output: JobOutputUpsert };

export type EngineResultStatus = 'succeeded' | 'partial' | 'failed' | 'cancelled';

export interface EngineResult {
  status: EngineResultStatus;
  summary: JobSummary;
  /** The created job folder (scrape) or target folder (uniqueize). */
  outputDir?: string;
  error?: AppError;
}

export type { FilterSnapshot };
