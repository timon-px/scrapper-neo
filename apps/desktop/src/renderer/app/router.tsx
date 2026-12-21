import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
  type RouterHistory,
} from '@tanstack/react-router';
import { CaptureScreen } from '../features/capture/CaptureScreen';
import { JobScreen } from '../features/job/JobScreen';
import { HistoryScreen, SettingsScreen } from '../features/placeholders';
import { UniqueizeScreen } from '../features/uniqueize/UniqueizeScreen';
import { RouteError } from '../features/shell/errors';
import { AppShell } from '../features/shell/AppShell';
import { HOME_ROUTE, IS_FULL } from '../lib/edition';
import { SETTINGS_SECTIONS, settingsLabel } from '../lib/nav';

const rootRoute = createRootRoute({
  component: AppShell,
  errorComponent: RouteError,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: HOME_ROUTE });
  },
});

const captureRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/capture',
  validateSearch: (search: Record<string, unknown>): { mode?: 'interactive' } =>
    search.mode === 'interactive' ? { mode: 'interactive' } : {},
  beforeLoad: () => {
    // ED-1: the Capture route does not exist in the Uniqueizer edition.
    if (!IS_FULL) throw redirect({ to: '/uniqueize' });
  },
  component: function CaptureRoute() {
    const { mode } = captureRoute.useSearch();
    // Remount when the mode in the URL changes (palette: New interactive capture).
    return <CaptureScreen key={mode ?? 'default'} {...(mode ? { initialMode: mode } : {})} />;
  },
  errorComponent: RouteError,
});

const uniqueizeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/uniqueize',
  // `from`: a capture job whose pages pre-fill the screen (HIS-5 "Uniqueize output").
  validateSearch: (search: Record<string, unknown>): { from?: string } =>
    typeof search.from === 'string' && /^[0-9A-Za-z]{1,64}$/.test(search.from)
      ? { from: search.from }
      : {},
  component: function UniqueizeRoute() {
    const { from } = uniqueizeRoute.useSearch();
    return <UniqueizeScreen key={from ?? 'new'} {...(from ? { fromJobId: from } : {})} />;
  },
  errorComponent: RouteError,
});

const historyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/history',
  component: HistoryScreen,
  errorComponent: RouteError,
});

const jobRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/jobs/$jobId',
  component: function JobRoute() {
    const { jobId } = jobRoute.useParams();
    return <JobScreen key={jobId} jobId={jobId} />;
  },
  errorComponent: RouteError,
});

const settingsIndexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  beforeLoad: () => {
    throw redirect({ to: '/settings/$section', params: { section: 'general' } });
  },
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings/$section',
  beforeLoad: ({ params }) => {
    if (!SETTINGS_SECTIONS.some((s) => s.id === params.section)) {
      throw redirect({ to: '/settings/$section', params: { section: 'general' } });
    }
  },
  component: function SettingsRoute() {
    const { section } = settingsRoute.useParams();
    return <SettingsScreen label={settingsLabel(section) ?? section} />;
  },
  errorComponent: RouteError,
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  captureRoute,
  uniqueizeRoute,
  historyRoute,
  jobRoute,
  settingsIndexRoute,
  settingsRoute,
]);

/** Hash history: the app loads from file:// in production. */
export function createAppRouter(history: RouterHistory = createHashHistory()) {
  return createRouter({ routeTree, history, defaultPreload: false });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
