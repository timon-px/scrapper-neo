import { jobFolderTarget, type JobDTO, type JobOutput, type Settings } from '@scrapper/contracts';
import { errorText, t } from './i18n';

const FINISHED = new Set(['succeeded', 'partial', 'failed']);

export interface AfterJobDeps {
  afterJob: () => Settings['general']['afterJob'];
  /** True when an app window has focus. */
  isFocused: () => boolean;
  /** Shows an OS notification; `onClick` focuses the app on the job. */
  notify: (n: { title: string; body: string; onClick: () => void }) => void;
  /** Opens a folder, or shows a file (`reveal`) selected in its folder. */
  openFolder: (path: string, reveal: boolean) => void;
  /** The job's outputs (a one-site uniqueize job opens its copy). */
  outputs: (jobId: string) => JobOutput[];
  /** Brings the main window forward and opens the job detail. */
  showJob: (id: string) => void;
}

/** Notification copy for a finished job (JOB-6). */
export function notificationFor(job: JobDTO): { title: string; body: string } {
  const scrape = job.type === 'scrape';
  if (job.status === 'succeeded') {
    return {
      title: scrape ? t('notifications.captureFinished') : t('notifications.uniqueizeFinished'),
      body: job.title,
    };
  }
  if (job.status === 'partial') {
    return {
      title: scrape ? t('notifications.captureProblems') : t('notifications.uniqueizeProblems'),
      body: job.title,
    };
  }
  return {
    title: scrape ? t('notifications.captureFailed') : t('notifications.uniqueizeFailed'),
    body: job.error ? errorText(job.error) : job.title,
  };
}

/**
 * JOB-6 main-process side: an OS notification when no app window is focused (`notify`), or
 * the output folder opened automatically (`openFolder`). Toasts are the renderer's part.
 * Each job is handled once, the first time it is reported finished.
 */
export class AfterJob {
  private readonly handled = new Set<string>();

  constructor(private readonly deps: AfterJobDeps) {}

  onJobUpdated(job: JobDTO): void {
    if (!FINISHED.has(job.status)) {
      // A re-run reuses nothing, but retry (Phase 9) re-opens the same job.
      this.handled.delete(job.id);
      return;
    }
    if (this.handled.has(job.id)) return;
    this.handled.add(job.id);

    const mode = this.deps.afterJob();
    if (mode === 'nothing') return;
    // Copies in different folders have no one folder to open: such a job notifies instead.
    const target =
      mode === 'openFolder' && job.status !== 'failed'
        ? jobFolderTarget(job, this.deps.outputs(job.id))
        : null;
    if (target) {
      this.deps.openFolder(target.path, target.reveal);
      return;
    }
    if (!this.deps.isFocused()) {
      this.deps.notify({ ...notificationFor(job), onClick: () => this.deps.showJob(job.id) });
    }
  }
}
