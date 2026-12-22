import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaultSettings, type AppEvents } from '@scrapper/contracts';
import { isValidSelector, parseHtml } from '@scrapper/engine';
import { createEngineRunner } from '../../src/engine-host/runner';
import { openDatabase, type DbHandle } from '../../src/main/db';
import type { EngineHost } from '../../src/main/jobs/host';
import { JobRepository } from '../../src/main/jobs/repository';
import { JobService, type JobServiceDeps } from '../../src/main/jobs/service';
import { FilterService } from '../../src/main/services/filters';
import { PresetService } from '../../src/main/services/presets';
import { SettingsService, type SecretCipher } from '../../src/main/services/settings';
import type { HostJob, HostToMain } from '../../src/engine-host/protocol';

export const tempDir = () => mkdtemp(join(tmpdir(), 'scrapper-main-'));

/** Reversible "encryption" for tests; `available` toggles safeStorage support. */
export function fakeCipher(available = true): SecretCipher & { available: boolean } {
  return {
    available,
    isAvailable() {
      return this.available;
    },
    encrypt: (plain) => Buffer.from(`enc:${plain}`).toString('base64'),
    decrypt: (encoded) => Buffer.from(encoded, 'base64').toString().replace(/^enc:/, ''),
  };
}

let idCounter = 0;
/** Monotonic, sortable ids. */
export const testId = () => `ID${String(++idCounter).padStart(8, '0')}`;

export const DEFAULTS = defaultSettings({ documentsDir: '/docs', chromeMajor: '140' });

/** A host whose messages the test drives by hand. */
export class FakeHost implements EngineHost {
  readonly runs: Array<{ jobId: string; job: HostJob }> = [];
  readonly cancels: string[] = [];
  private message: Array<(m: HostToMain) => void> = [];
  private crash: Array<(r: string) => void> = [];

  run(jobId: string, job: HostJob): void {
    this.runs.push({ jobId, job });
  }
  cancel(jobId: string): void {
    this.cancels.push(jobId);
  }
  onMessage(l: (m: HostToMain) => void): void {
    this.message.push(l);
  }
  onCrash(l: (r: string) => void): void {
    this.crash.push(l);
  }
  dispose(): void {}

  send(m: HostToMain): void {
    for (const l of this.message) l(m);
  }
  finish(
    jobId: string,
    status: 'succeeded' | 'partial' | 'failed' | 'cancelled' = 'succeeded',
    extra: Partial<Extract<HostToMain, { kind: 'result' }>> = {},
  ): void {
    this.send({
      kind: 'result',
      jobId,
      status,
      summary: { durationMs: 5, warnings: [] },
      ...extra,
    });
  }
  crashNow(reason = 'exit code 1'): void {
    for (const l of this.crash) l(reason);
  }
}

/** Runs the real engine in this process through the host runner (same code as the utility process). */
export class InProcessHost implements EngineHost {
  private message: Array<(m: HostToMain) => void> = [];
  private readonly runner = createEngineRunner({
    post: (m) => {
      for (const l of this.message) l(m);
    },
  });
  run(jobId: string, job: HostJob): void {
    this.runner.handle({ kind: 'run', jobId, job });
  }
  cancel(jobId: string): void {
    this.runner.handle({ kind: 'cancel', jobId });
  }
  onMessage(l: (m: HostToMain) => void): void {
    this.message.push(l);
  }
  onCrash(): void {}
  dispose(): void {}
}

export interface Harness {
  handle: DbHandle;
  settings: SettingsService;
  filters: FilterService;
  presets: PresetService;
  repo: JobRepository;
  jobs: JobService;
  host: EngineHost;
  events: Array<{ event: keyof AppEvents; payload: unknown }>;
  cipher: ReturnType<typeof fakeCipher>;
  clock: { now: number };
  close(): void;
}

export function createHarness(
  opts: {
    file?: string;
    host?: EngineHost;
    deps?: Partial<JobServiceDeps>;
    clock?: { now: number };
  } = {},
): Harness {
  const handle = openDatabase(opts.file ?? ':memory:');
  const clock = opts.clock ?? { now: 1_766_300_000_000 };
  const now = () => clock.now;
  const cipher = fakeCipher();
  const events: Harness['events'] = [];
  const settings = new SettingsService(handle.db, {
    defaults: DEFAULTS,
    cipher,
    now,
    onChange: (s) => events.push({ event: 'settings.changed', payload: s }),
  });
  const probe = parseHtml('');
  const filters = new FilterService(handle.db, {
    now,
    newId: testId,
    isValidSelector: (s) => isValidSelector(probe, s),
  });
  filters.seed();
  const presets = new PresetService(handle.db, { now, newId: testId });
  const repo = new JobRepository(handle.db);
  const host = opts.host ?? new FakeHost();
  const jobs = new JobService({
    repo,
    settings,
    filters,
    host,
    emit: (event, payload) => events.push({ event, payload }),
    now,
    newId: testId,
    ...opts.deps,
  });
  return {
    handle,
    settings,
    filters,
    presets,
    repo,
    jobs,
    host,
    events,
    cipher,
    clock,
    close: () => {
      jobs.dispose();
      handle.close();
    },
  };
}

export const SCRAPE_OPTIONS = {
  stripTrackers: true,
  replaceLinks: false,
  linkPlaceholder: '{offer}',
  computedStyles: false,
};

export const UNIQUEIZE_OPTIONS = {
  transforms: {
    ogMeta: true,
    dataAttr: true,
    imgAlt: true,
    cacheBust: true,
    colorJitter: true,
    classSalt: true,
    hiddenDivs: true,
    consoleMarker: true,
    replaceLinks: false,
    homoglyphs: false,
    textRewrite: false,
  },
  linkPlaceholder: '{offer}',
  onCollision: 'overwrite' as const,
};
