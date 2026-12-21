import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { subscribe } from '../lib/api';
import { keys } from '../lib/queries';
import { useUi } from '../lib/store';

/** Wires main → renderer events into the query cache and the UI store. */
export function useAppEvents(): void {
  const qc = useQueryClient();
  useEffect(() => {
    const { setProgress, clearProgress, setUpdate } = useUi.getState();
    const offs = [
      subscribe('job.updated', (job) => {
        qc.setQueryData(
          keys.job(job.id),
          (old: { job: unknown; outputs: unknown[] } | undefined) => (old ? { ...old, job } : old),
        );
        void qc.invalidateQueries({ queryKey: keys.jobs });
        if (!['queued', 'running', 'awaiting_capture'].includes(job.status)) clearProgress(job.id);
      }),
      subscribe('job.progress', (p) => setProgress(p)),
      subscribe('settings.changed', (s) => qc.setQueryData(keys.settings, s)),
      subscribe('updates.state', (u) => setUpdate(u)),
    ];
    return () => offs.forEach((off) => off());
  }, [qc]);
}
