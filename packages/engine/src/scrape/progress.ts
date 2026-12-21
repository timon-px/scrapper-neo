import type { EngineEvent, ProgressCounters, Stage } from '@scrapper/contracts';

/** JOB-3 stage ranges. */
export const STAGE_RANGES: Readonly<Partial<Record<Stage, readonly [number, number]>>> = {
  fetching: [0, 0.1],
  discovering: [0.1, 0.25],
  downloading: [0.25, 0.85],
  rewriting: [0.85, 0.95],
  saving: [0.95, 1],
};

/** Monotonic progress model; emits `progress` events. */
export class ProgressTracker {
  private ratio = 0;
  private stage: Stage = 'queued';
  readonly counters: ProgressCounters = {
    assetsDone: 0,
    assetsTotal: 0,
    assetsFailed: 0,
    filesDone: 0,
    filesTotal: 0,
  };

  constructor(private readonly emit: (e: EngineEvent) => void) {}

  /** Sets the stage and the fraction (0–1) done within it. The ratio never decreases. */
  update(stage: Stage, fraction = 0, message?: string): void {
    const range = STAGE_RANGES[stage];
    let next = this.ratio;
    if (range) {
      const f = Math.min(1, Math.max(0, Number.isFinite(fraction) ? fraction : 0));
      next = range[0] + (range[1] - range[0]) * f;
    } else if (stage === 'done') {
      next = 1;
    }
    this.ratio = Math.max(this.ratio, next);
    this.stage = stage;
    this.emit({
      type: 'progress',
      stage,
      ratio: this.ratio,
      counters: { ...this.counters },
      ...(message ? { message } : {}),
    });
  }

  get current(): { stage: Stage; ratio: number } {
    return { stage: this.stage, ratio: this.ratio };
  }
}
