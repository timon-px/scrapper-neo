import { QueryClientProvider, useQuery, type QueryClient } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { useCallback, useState, type ReactNode } from 'react';
import { Toaster } from '../components/ui/toast';
import { TooltipProvider } from '../components/ui/tooltip';
import { StartupErrorScreen } from '../features/shell/errors';
import { call } from '../lib/api';
import { useApplyLanguage } from '../lib/i18n';
import { createQueryClient, keys, useAppInfo, useSettings } from '../lib/queries';
import { useApplyTheme, useResolvedTheme } from '../lib/theme';
import { useAppEvents } from './events';
import { createAppRouter } from './router';

/** Language, theme, tooltips and toasts around any screen. */
function Chrome({ children }: { children: ReactNode }) {
  const settings = useSettings();
  const info = useAppInfo();
  const theme = useResolvedTheme(settings.data?.general.theme);
  useApplyTheme(theme);
  // Without settings (the start-up error screen) the language follows the OS.
  const language = settings.data
    ? (settings.data.general.language ?? 'system')
    : settings.isError
      ? 'system'
      : undefined;
  const systemLanguages = info.data ? info.data.systemLanguages : info.isError ? [] : undefined;
  // The first frame waits for the language, so it never flashes English first.
  if (!useApplyLanguage(language, systemLanguages)) return null;
  return (
    <TooltipProvider>
      {children}
      <Toaster theme={theme} />
    </TooltipProvider>
  );
}

function Root({ router }: { router: ReturnType<typeof createAppRouter> }) {
  const openJob = useCallback(
    (id: string) => void router.navigate({ to: '/jobs/$jobId', params: { jobId: id } }),
    [router],
  );
  useAppEvents({ openJob });
  const startup = useQuery({
    queryKey: keys.startupError,
    queryFn: () => call('app.getStartupError'),
    staleTime: Infinity,
  });
  if (startup.isPending) return null;
  // Fatal mode: no settings are available, so the theme follows the OS.
  if (startup.data) {
    return (
      <Chrome>
        <div aria-hidden className="app-drag fixed inset-x-0 top-0 h-[var(--titlebar-height)]" />
        <StartupErrorScreen error={startup.data} />
      </Chrome>
    );
  }
  return (
    <Chrome>
      <RouterProvider router={router} />
    </Chrome>
  );
}

export function App({
  queryClient,
  router,
}: {
  queryClient?: QueryClient;
  router?: ReturnType<typeof createAppRouter>;
}) {
  const [qc] = useState(() => queryClient ?? createQueryClient());
  const [r] = useState(() => router ?? createAppRouter());
  return (
    <QueryClientProvider client={qc}>
      <Root router={r} />
    </QueryClientProvider>
  );
}
