import { message } from '@scrapper/contracts';
import type { CaptureState, DocInput, JobDTO } from '@scrapper/contracts';
import { fail } from '../errors';
import type { CaptureOpener } from '../jobs/service';
import type { CaptureWindowHandle } from './window';

export interface WindowHooks {
  /** Native close-dialog answers. */
  finish: () => Promise<void>;
  discard: () => void;
  onClosed: () => void;
  onState: (state: CaptureState) => void;
}

export interface CaptureControllerDeps {
  createWindow: (job: JobDTO, hooks: WindowHooks) => Promise<CaptureWindowHandle>;
  /** JobService.submitCapture. */
  submit: (jobId: string, documents: DocInput[]) => void;
  /** JobService.cancel (closes the window through `close`). */
  cancel: (jobId: string) => void;
  /** Capture state for the app windows (job detail mirror). */
  broadcast: (state: CaptureState) => void;
  /** After Finish: bring the main window forward on the job. */
  onFinished?: (jobId: string) => void;
  log?: (message: string, e?: unknown) => void;
}

/** CAP-1/CAP-8/CAP-10: one capture window per awaiting job, and the toolbar channel routing. */
export class CaptureController implements CaptureOpener {
  private readonly windows = new Map<string, CaptureWindowHandle>();
  private readonly opening = new Set<string>();
  /** Jobs closed while their window was still being created. */
  private readonly abandoned = new Set<string>();
  private readonly finishing = new Set<string>();
  private quitting = false;

  constructor(private readonly deps: CaptureControllerDeps) {}

  open(job: JobDTO): void {
    if (this.quitting) return;
    const existing = this.windows.get(job.id);
    if (existing) return existing.focus();
    if (this.opening.has(job.id)) return;
    this.opening.add(job.id);
    this.deps
      .createWindow(job, {
        finish: () => this.finish(job.id),
        discard: () => this.discard(job.id),
        onClosed: () => this.windows.delete(job.id),
        onState: (state) => this.deps.broadcast(state),
      })
      .then((handle) => {
        this.opening.delete(job.id);
        if (this.abandoned.delete(job.id) || this.quitting) return handle.destroy();
        handle.onSnapshotShortcut(() => {
          void handle.session.snapshot().catch(() => undefined); // the toolbar shows the notice
        });
        this.windows.set(job.id, handle);
      })
      .catch((e: unknown) => {
        this.opening.delete(job.id);
        this.deps.log?.(`The capture window for ${job.id} could not be opened`, e);
        try {
          this.deps.cancel(job.id);
        } catch {
          /* already finished */
        }
      });
  }

  /** Closes a job's window without asking (Discard from the job detail, cancel). */
  close(jobId: string): void {
    if (this.opening.has(jobId)) this.abandoned.add(jobId);
    const handle = this.windows.get(jobId);
    this.windows.delete(jobId);
    handle?.destroy();
  }

  /** `jobs.focusCapture`. */
  focus(jobId: string): void {
    const handle = this.windows.get(jobId);
    if (!handle) fail('NOT_FOUND', message('errors.captureWindowClosed'));
    handle.focus();
  }

  /** `jobs.captureState`. */
  state(jobId: string): CaptureState | null {
    return this.windows.get(jobId)?.session.state() ?? null;
  }

  isToolbar(webContentsId: number): boolean {
    for (const handle of this.windows.values()) if (handle.toolbarId === webContentsId) return true;
    return false;
  }

  /** The window whose toolbar sent a capture channel call. */
  forToolbar(webContentsId: number): CaptureWindowHandle {
    for (const handle of this.windows.values())
      if (handle.toolbarId === webContentsId) return handle;
    return fail('PERMISSION_DENIED', message('errors.notAllowed'));
  }

  /**
   * CAP-8 Finish & process. With 0 snapshots the current page is captured first ("Capture &
   * process"); the toolbar asks before calling it.
   */
  async finish(jobId: string): Promise<void> {
    const handle = this.windows.get(jobId);
    if (!handle) fail('NOT_FOUND', message('errors.captureWindowClosed'));
    if (this.finishing.has(jobId)) return;
    this.finishing.add(jobId);
    try {
      await handle.session.settled();
      if (handle.session.count === 0) await handle.session.snapshot();
      this.deps.submit(jobId, handle.session.documents());
      this.close(jobId);
      this.deps.onFinished?.(jobId);
    } finally {
      this.finishing.delete(jobId);
    }
  }

  /** CAP-8 Discard (already confirmed): the job is cancelled, which closes the window. */
  discard(jobId: string): void {
    try {
      this.deps.cancel(jobId);
    } finally {
      this.close(jobId);
    }
  }

  /** App quit: close every capture window without asking; the jobs are recovered as interrupted. */
  closeAll(): void {
    this.quitting = true;
    for (const id of [...this.windows.keys()]) this.close(id);
  }

  get openJobIds(): string[] {
    return [...this.windows.keys()];
  }
}
