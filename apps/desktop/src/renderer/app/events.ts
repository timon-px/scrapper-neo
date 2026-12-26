import {
  hasJobFolder,
  isSingleSite,
  jobFolderTarget,
  type JobDTO,
  type JobLog,
  type JobOutput,
  type Settings,
  type UpdateState,
} from '@scrapper/contracts';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { notify } from '../components/ui/toast';
import { ApiError, call, subscribe } from '../lib/api';
import { errorText, i18n } from '../lib/i18n';
import { keys } from '../lib/queries';
import { useUi } from '../lib/store';

const ACTIVE = new Set(['queued', 'running', 'awaiting_capture']);

export interface EventDeps {
  /** Opens the job detail. */
  openJob: (id: string) => void;
}

export async function openFolder(path: string | undefined): Promise<void> {
  if (!path) return;
  try {
    await call('app.openPath', { path });
  } catch (e) {
    // JOB-7: the main process answers NOT_FOUND with "This folder was moved or deleted."
    notify.error(e instanceof ApiError ? e.message : i18n.t('common.folderNotOpened'));
  }
}

/** Shows a file selected in its folder (an archive the job made). */
export async function revealItem(path: string): Promise<void> {
  try {
    await call('app.showItemInFolder', { path });
  } catch (e) {
    notify.error(e instanceof ApiError ? e.message : i18n.t('jobTabs.revealFailed'));
  }
}

/**
 * "Open folder" for a job: a one-site uniqueize job opens its copy (an archive is shown in its
 * folder), any other job its output folder. The outputs are read when the caller has none.
 */
export async function openJobFolder(
  job: Pick<JobDTO, 'id' | 'type' | 'input' | 'outputDir'>,
  outputs?: JobOutput[],
): Promise<void> {
  let list = outputs ?? [];
  if (!outputs && isSingleSite(job)) {
    list = await call('jobs.get', { id: job.id }).then(
      (r) => r.outputs,
      () => [],
    );
  }
  const target = jobFolderTarget(job, list);
  if (!target) return;
  await (target.reveal ? revealItem(target.path) : openFolder(target.path));
}

/** PRV: opens the offline preview of a capture page or of a uniqueized site. */
export async function openPreview(jobId: string, ordinal = 0): Promise<void> {
  try {
    await call('preview.open', { jobId, ordinal });
  } catch (e) {
    notify.error(e instanceof ApiError ? e.message : i18n.t('events.previewFailed'));
  }
}

/**
 * Opens previews and says which one is opening: an archived copy is unpacked first, which can
 * take a few seconds, so its button shows a spinner meanwhile.
 */
export function usePreviewOpener(): {
  open: (jobId: string, ordinal?: number) => Promise<void>;
  isOpening: (jobId: string, ordinal?: number) => boolean;
} {
  const [opening, setOpening] = useState<string | null>(null);
  return {
    open: async (jobId, ordinal = 0) => {
      setOpening(`${jobId}:${ordinal}`);
      try {
        await openPreview(jobId, ordinal);
      } finally {
        setOpening(null);
      }
    },
    isOpening: (jobId, ordinal = 0) => opening === `${jobId}:${ordinal}`,
  };
}

export async function installUpdate(): Promise<void> {
  try {
    await call('updates.install');
  } catch (e) {
    notify.error(e instanceof ApiError ? e.message : i18n.t('events.installFailed'));
  }
}

/** REL-4: "Update ready — Restart to install". */
export function showUpdateReady(u: UpdateState): void {
  notify.success(i18n.t('events.updateReady'), {
    id: 'update-ready',
    ...(u.version
      ? { description: i18n.t('events.updateDownloaded', { version: u.version }) }
      : {}),
    action: { label: i18n.t('update.restart'), onClick: () => void installUpdate() },
  });
}

/**
 * The job-level Preview: finished jobs with something saved (captured pages or unique copies).
 * The window lists every page or copy, so one button covers a job of any size.
 */
export function canPreview(job: Pick<JobDTO, 'type' | 'status' | 'outputDir'>): boolean {
  return Boolean(job.outputDir) && (job.status === 'succeeded' || job.status === 'partial');
}

/** JOB-6 renderer side: one toast per finished job, unless `afterJob` is `nothing`. */
export function finishToast(job: JobDTO, deps: EventDeps): void {
  const what = job.type === 'scrape' ? 'capture' : 'uniqueize';
  const details = { label: i18n.t('events.details'), onClick: () => deps.openJob(job.id) };
  const folder = hasJobFolder(job)
    ? { label: i18n.t('settings.general.afterJobOpen'), onClick: () => void openJobFolder(job) }
    : undefined;
  const id = `job-${job.id}`;
  switch (job.status) {
    case 'succeeded':
      notify.success(i18n.t(`notifications.${what}Finished`), {
        id,
        description: job.title,
        ...(folder ? { action: folder, secondary: details } : { action: details }),
      });
      return;
    case 'partial':
      notify.warning(i18n.t(`notifications.${what}Problems`), {
        id,
        description: job.title,
        action: details,
        ...(folder ? { secondary: folder } : {}),
      });
      return;
    case 'failed':
      notify.error(i18n.t(`notifications.${what}Failed`), {
        id,
        description: job.error ? errorText(job.error) : job.title,
        action: details,
      });
      return;
    default:
      return;
  }
}

/** Remembers which jobs this window saw active, so only live completions raise a toast. */
export function createJobWatcher(qc: QueryClient, deps: EventDeps, now = () => Date.now()) {
  const seenActive = new Set<string>();
  const toasted = new Set<string>();
  return (job: JobDTO) => {
    if (ACTIVE.has(job.status)) {
      seenActive.add(job.id);
      toasted.delete(job.id);
      return;
    }
    // Live completions only: seen running here, or finished in the last few seconds.
    const live = seenActive.delete(job.id) || (job.finishedAt ?? 0) > now() - 10_000;
    if (!live || toasted.has(job.id)) return;
    toasted.add(job.id);
    const settings = qc.getQueryData<Settings>(keys.settings);
    if (settings?.general.afterJob === 'nothing') return;
    finishToast(job, deps);
  };
}

/** Wires main → renderer events into the query cache, the UI store and toasts. */
export function useAppEvents(deps: EventDeps): void {
  const qc = useQueryClient();
  const { openJob } = deps;
  useEffect(() => {
    const { setProgress, clearProgress, setUpdate } = useUi.getState();
    const watch = createJobWatcher(qc, { openJob });
    const offs = [
      subscribe('job.updated', (job) => {
        qc.setQueryData(keys.job(job.id), (old: { job: JobDTO; outputs: unknown[] } | undefined) =>
          old ? { ...old, job } : old,
        );
        void qc.invalidateQueries({ queryKey: keys.jobs });
        if (!ACTIVE.has(job.status)) clearProgress(job.id);
        watch(job);
      }),
      subscribe('job.progress', (p) => setProgress(p)),
      subscribe('job.log', (lines) => {
        const byJob = new Map<string, JobLog[]>();
        for (const l of lines) byJob.set(l.jobId, [...(byJob.get(l.jobId) ?? []), l]);
        for (const [jobId, add] of byJob) {
          qc.setQueryData<JobLog[]>([...keys.job(jobId), 'logs'], (old) =>
            old ? [...old, ...add.filter((l) => !old.some((o) => o.id === l.id))] : old,
          );
        }
      }),
      subscribe('capture.state', (s) => qc.setQueryData(keys.captureState(s.jobId), s)),
      subscribe('settings.changed', (s) => qc.setQueryData(keys.settings, s)),
      subscribe('updates.state', (u) => {
        const was = useUi.getState().update.status;
        setUpdate(u);
        if (u.status === 'ready' && was !== 'ready') showUpdateReady(u);
      }),
      subscribe('app.openJob', ({ id }) => openJob(id)),
    ];
    return () => offs.forEach((off) => off());
  }, [qc, openJob]);
}
