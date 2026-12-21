import type { HostJob, HostToMain } from '../../engine-host/protocol';

/** The engine host as seen by the job service (utilityProcess in the app, in-process in tests). */
export interface EngineHost {
  run(jobId: string, job: HostJob): void;
  cancel(jobId: string): void;
  /** Messages from the host. */
  onMessage(listener: (message: HostToMain) => void): void;
  /** The host died; running jobs are lost. The host restarts itself. */
  onCrash(listener: (reason: string) => void): void;
  dispose(): void;
}
