import type { JobDTO, JobLog, Settings, UpdateState } from '@scrapper/contracts';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { notify } from '../components/ui/toast';
import { ApiError, call, subscribe } from '../lib/api';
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
    notify.error(e instanceof ApiError ? e.message : "The folder couldn't be opened.");
  }
}

/** PRV: opens the offline preview of a capture page. */
export async function openPreview(jobId: string, ordinal = 0): Promise<void> {
  try {
    await call('preview.open', { jobId, ordinal });
  } catch (e) {
    notify.error(e instanceof ApiError ? e.message : "The preview couldn't be opened.");
  }
}

export async function installUpdate(): Promise<void> {
  try {
    await call('updates.install');
  } catch (e) {
    notify.error(e instanceof ApiError ? e.message : "The update couldn't be installed.");
  }
}

/** REL-4: "Update ready — Restart to install". */
export function showUpdateReady(u: UpdateState): void {
  notify.success('Update ready', {
    id: 'update-ready',
    ...(u.version ? { description: `Version ${u.version} has been downloaded.` } : {}),
    action: { label: 'Restart to install', onClick: () => void installUpdate() },
  });
}

/** Finished captures with saved pages can be previewed. */
export function canPreview(job: Pick<JobDTO, 'type' | 'status' | 'outputDir'>): boolean {
  return (
    job.type === 'scrape' &&
    (job.status === 'succeeded' || job.status === 'partial') &&
    Boolean(job.outputDir)
  );
}

/** JOB-6 renderer side: one toast per finished job, unless `afterJob` is `nothing`. */
export function finishToast(job: JobDTO, deps: EventDeps): void {
  const what = job.type === 'scrape' ? 'Capture' : 'Uniqueize';
  const details = { label: 'Details', onClick: () => deps.openJob(job.id) };
  const folder = job.outputDir
    ? { label: 'Open folder', onClick: () => void openFolder(job.outputDir) }
    : undefined;
  const id = `job-${job.id}`;
  switch (job.status) {
    case 'succeeded':
      notify.success(`${what} finished`, {
        id,
        description: job.title,
        ...(folder ? { action: folder, secondary: details } : { action: details }),
      });
      return;
    case 'partial':
      notify.warning(`${what} finished with problems`, {
        id,
        description: job.title,
        action: details,
        ...(folder ? { secondary: folder } : {}),
      });
      return;
    case 'failed':
      notify.error(`${what} failed`, {
        id,
        description: job.error?.message ?? job.title,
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
