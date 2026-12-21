import type {
  AssetStatus,
  AssetType,
  JobDTO,
  Settings,
  SettingsSection,
} from '@scrapper/contracts';
import { QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { call } from './api';

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { staleTime: 30_000, retry: false, refetchOnWindowFocus: false },
      mutations: { retry: false },
    },
  });
}

export const keys = {
  settings: ['settings'] as const,
  appInfo: ['app', 'info'] as const,
  startupError: ['app', 'startupError'] as const,
  jobs: ['jobs'] as const,
  activeJobs: ['jobs', 'active'] as const,
  recentJobs: ['jobs', 'recent'] as const,
  job: (id: string) => ['jobs', 'detail', id] as const,
  presets: (type: string) => ['presets', type] as const,
  /** Live capture-window state, kept fresh by `capture.state` events. */
  captureState: (id: string) => ['capture', id] as const,
};

export const ACTIVE_STATUSES = ['queued', 'awaiting_capture', 'running'] as const;

export function useSettings() {
  return useQuery({
    queryKey: keys.settings,
    queryFn: () => call('settings.get'),
    staleTime: Infinity,
  });
}

export function useUpdateSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { section: SettingsSection; patch: Record<string, unknown> }) =>
      call('settings.update', v),
    onSuccess: (settings: Settings) => qc.setQueryData(keys.settings, settings),
  });
}

export function useAppInfo() {
  return useQuery({
    queryKey: keys.appInfo,
    queryFn: () => call('app.getInfo'),
    staleTime: Infinity,
  });
}

export function useActiveJobs() {
  return useQuery({
    queryKey: keys.activeJobs,
    queryFn: async (): Promise<JobDTO[]> =>
      (await call('jobs.list', { status: [...ACTIVE_STATUSES], limit: 100 })).items,
  });
}

export function useRecentJobs(limit = 10) {
  return useQuery({
    queryKey: [...keys.recentJobs, limit],
    queryFn: async (): Promise<JobDTO[]> => (await call('jobs.list', { limit })).items,
  });
}

export function useJob(id: string) {
  return useQuery({ queryKey: keys.job(id), queryFn: () => call('jobs.get', { id }) });
}

export function usePresets(type: 'scrape' | 'uniqueize') {
  return useQuery({ queryKey: keys.presets(type), queryFn: () => call('presets.list', { type }) });
}

export function useRecentScrapes(limit = 5) {
  return useQuery({
    queryKey: [...keys.recentJobs, 'scrape', limit],
    queryFn: async (): Promise<JobDTO[]> =>
      (await call('jobs.list', { type: 'scrape', limit })).items,
  });
}

export function useJobAssets(
  id: string,
  filter: { status?: AssetStatus[]; type?: AssetType[]; q?: string } = {},
  enabled = true,
  live = false,
) {
  return useQuery({
    queryKey: [...keys.job(id), 'assets', filter],
    // Assets are persisted in batches while a job runs; poll instead of an event per asset.
    refetchInterval: live ? 1000 : false,
    queryFn: () => call('jobs.assets', { id, limit: 500, ...filter }),
    enabled,
  });
}

/** The capture window's state while an interactive job awaits capture (job detail mirror). */
export function useCaptureState(id: string, enabled: boolean) {
  return useQuery({
    queryKey: keys.captureState(id),
    queryFn: () => call('jobs.captureState', { id }),
    enabled,
    staleTime: Infinity,
  });
}

export function useJobLogs(id: string) {
  return useQuery({
    queryKey: [...keys.job(id), 'logs'],
    queryFn: async () => (await call('jobs.logs', { id, limit: 1000 })).items,
  });
}
