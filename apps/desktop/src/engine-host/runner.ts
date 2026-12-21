import type { EngineEvent, EngineResult, JobAssetUpsert } from '@scrapper/contracts';
import {
  retryFailedAssets,
  runScrape,
  runUniqueize,
  toAppError,
  type NetDeps,
} from '@scrapper/engine';
import { ASSET_BATCH_SIZE, ASSET_FLUSH_MS, type HostToMain, type MainToHost } from './protocol';

export interface RunnerDeps {
  post: (message: HostToMain) => void;
  netDeps?: NetDeps;
  /** The engine entry points (replaced in tests). */
  engine?: {
    runScrape: typeof runScrape;
    runUniqueize: typeof runUniqueize;
    retryFailedAssets?: typeof retryFailedAssets;
  };
}

/**
 * Runs engine jobs for the host process. Each job has its own AbortController; asset events
 * are batched (≤ 200 per message, flushed every 250 ms and before the result).
 */
export function createEngineRunner(deps: RunnerDeps) {
  const engine = { retryFailedAssets, ...(deps.engine ?? { runScrape, runUniqueize }) };
  const running = new Map<string, AbortController>();

  async function run(jobId: string, job: Extract<MainToHost, { kind: 'run' }>['job']) {
    const controller = new AbortController();
    running.set(jobId, controller);
    let assets: JobAssetUpsert[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    const flush = () => {
      if (timer) clearTimeout(timer);
      timer = undefined;
      if (assets.length === 0) return;
      const batch = assets;
      assets = [];
      for (let i = 0; i < batch.length; i += ASSET_BATCH_SIZE) {
        deps.post({ kind: 'assets', jobId, assets: batch.slice(i, i + ASSET_BATCH_SIZE) });
      }
    };
    const emit = (event: EngineEvent) => {
      if (event.type === 'asset') {
        assets.push(event.asset);
        if (assets.length >= ASSET_BATCH_SIZE) flush();
        else timer ??= setTimeout(flush, ASSET_FLUSH_MS);
        return;
      }
      deps.post({ kind: 'event', jobId, event });
    };
    const ctx = {
      signal: controller.signal,
      emit,
      ...(deps.netDeps ? { netDeps: deps.netDeps } : {}),
    };

    let result: EngineResult;
    try {
      result =
        job.type === 'scrape-retry'
          ? await engine.retryFailedAssets(
              {
                jobDir: job.outputDir,
                pages: job.pages,
                assets: job.assets,
                net: job.settings,
              },
              ctx,
            )
          : job.type === 'scrape'
            ? await engine.runScrape(
                {
                  input: job.input,
                  documents: job.documents,
                  filters: job.filters,
                  net: job.settings,
                },
                ctx,
              )
            : await engine.runUniqueize(
                {
                  input: job.input,
                  net: job.settings,
                  ...(job.textRewrite ? { textRewrite: job.textRewrite } : {}),
                },
                ctx,
              );
    } catch (e) {
      const error = toAppError(e);
      result = {
        status: error.code === 'CANCELLED' ? 'cancelled' : 'failed',
        summary: { durationMs: 0, warnings: [] },
        error,
      };
    } finally {
      running.delete(jobId);
    }
    flush();
    deps.post({
      kind: 'result',
      jobId,
      status: result.status,
      summary: result.summary,
      ...(result.outputDir ? { outputDir: result.outputDir } : {}),
      ...(result.error ? { error: result.error } : {}),
    });
  }

  return {
    handle(message: MainToHost): void {
      if (message.kind === 'cancel') {
        running.get(message.jobId)?.abort();
        return;
      }
      void run(message.jobId, message.job);
    },
    get activeJobs(): string[] {
      return [...running.keys()];
    },
  };
}

export type EngineRunner = ReturnType<typeof createEngineRunner>;
