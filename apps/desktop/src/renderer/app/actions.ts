import { useNavigate } from '@tanstack/react-router';
import { useCallback } from 'react';
import { notify } from '../components/ui/toast';
import { ApiError, call } from '../lib/api';
import { showUpdateReady } from './events';
import { useUi } from '../lib/store';
import { useSettings, useUpdateSettings } from '../lib/queries';
import { useResolvedTheme } from '../lib/theme';

/** Commands shared by the sidebar, shortcuts and the command palette. */
export function useAppActions() {
  const navigate = useNavigate();
  const settings = useSettings();
  const update = useUpdateSettings();
  const resolved = useResolvedTheme(settings.data?.general.theme);

  const openLastOutputFolder = useCallback(async () => {
    try {
      const { items } = await call('jobs.list', { status: ['succeeded', 'partial'], limit: 1 });
      const dir = items[0]?.outputDir;
      if (!dir) {
        notify.info('No output folder yet', { description: 'Finished jobs will appear here.' });
        return;
      }
      await call('app.openPath', { path: dir });
    } catch (e) {
      notify.error(e instanceof ApiError ? e.message : "The folder couldn't be opened.");
    }
  }, []);

  const toggleTheme = useCallback(() => {
    update.mutate({ section: 'general', patch: { theme: resolved === 'dark' ? 'light' : 'dark' } });
  }, [resolved, update]);

  const checkForUpdates = useCallback(async () => {
    try {
      const current = useUi.getState().update;
      if (current.status === 'ready') return showUpdateReady(current);
      const r = await call('updates.check');
      if (r.available)
        notify.info(`Version ${r.version ?? ''} is available`.trim(), {
          description: 'It downloads in the background.',
        });
      else notify.success("You're up to date");
    } catch (e) {
      notify.info(e instanceof ApiError ? e.message : "Couldn't check for updates.");
    }
  }, []);

  return {
    goCapture: (mode?: 'interactive') =>
      void navigate({ to: '/capture', search: mode ? { mode } : {} }),
    goUniqueize: () => void navigate({ to: '/uniqueize' }),
    goHistory: () => void navigate({ to: '/history' }),
    goSettings: (section = 'general') =>
      void navigate({ to: '/settings/$section', params: { section } }),
    goJob: (id: string) => void navigate({ to: '/jobs/$jobId', params: { jobId: id } }),
    openLastOutputFolder,
    toggleTheme,
    checkForUpdates,
  };
}
