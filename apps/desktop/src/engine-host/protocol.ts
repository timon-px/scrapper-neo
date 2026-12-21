import type {
  AppError,
  DocInput,
  EngineEvent,
  FilterSnapshot,
  JobAsset,
  JobAssetUpsert,
  JobSummary,
  ScrapeInput,
  UniqueizeInput,
} from '@scrapper/contracts';
import type { EngineNetSettings, TextRewriteConfig } from '@scrapper/engine';

/** PART 8 §3: main ↔ engine host protocol. */
export type HostJob =
  | {
      type: 'scrape';
      documents: DocInput[] | null;
      input: ScrapeInput;
      settings: EngineNetSettings;
      filters: FilterSnapshot;
    }
  | {
      type: 'uniqueize';
      input: UniqueizeInput;
      settings: EngineNetSettings;
      textRewrite?: TextRewriteConfig;
    }
  | {
      /** HIS-4: re-download a finished capture's failed assets. */
      type: 'scrape-retry';
      outputDir: string;
      assets: JobAsset[];
      pages: Array<{ ordinal: number; path: string; url: string }>;
      settings: EngineNetSettings;
    };

export type MainToHost =
  { kind: 'run'; jobId: string; job: HostJob } | { kind: 'cancel'; jobId: string };

export type HostToMain =
  | { kind: 'event'; jobId: string; event: Exclude<EngineEvent, { type: 'asset' }> }
  /** Asset events, batched in arrays of ≤ 200. */
  | { kind: 'assets'; jobId: string; assets: JobAssetUpsert[] }
  | {
      kind: 'result';
      jobId: string;
      status: 'succeeded' | 'partial' | 'failed' | 'cancelled';
      summary: JobSummary;
      outputDir?: string;
      error?: AppError;
    };

export const ASSET_BATCH_SIZE = 200;
export const ASSET_FLUSH_MS = 250;
