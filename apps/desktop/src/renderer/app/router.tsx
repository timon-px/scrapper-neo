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
import { HistoryScreen } from '../features/history/HistoryScreen';
import { SettingsScreen } from '../features/settings/SettingsScreen';
import { UniqueizeScreen } from '../features/uniqueize/UniqueizeScreen';
import { RouteError } from '../features/shell/errors';
import { AppShell } from '../features/shell/AppShell';
import { HOME_ROUTE, IS_FULL } from '../lib/edition';
import { SETTINGS_SECTIONS } from '../lib/nav';

function isJobId(v: unknown): v is string {
  return typeof v === 'string' && /^[0-9A-Za-z]{1,64}$/.test(v);
}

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
  validateSearch: (search: Record<string, unknown>): { mode?: 'interactive'; rerun?: string } => ({
    ...(search.mode === 'interactive' ? { mode: 'interactive' as const } : {}),
    ...(isJobId(search.rerun) ? { rerun: search.rerun } : {}),
  }),
  beforeLoad: () => {
    // ED-1: the Capture route does not exist in the Uniqueizer edition.
    if (!IS_FULL) throw redirect({ to: '/uniqueize' });
  },
  // ED-1: the IS_FULL guard lets the Uniqueizer build drop the Capture screen entirely.
  component: function CaptureRoute() {
    const { mode, rerun } = captureRoute.useSearch();
    if (!IS_FULL) return null;
    // Remount when the mode in the URL changes (palette: New interactive capture).
    return (
      <CaptureScreen
        key={`${mode ?? 'default'}:${rerun ?? ''}`}
        {...(mode ? { initialMode: mode } : {})}
        {...(rerun ? { rerunJobId: rerun } : {})}
      />
    );
  },
  errorComponent: RouteError,
});

const uniqueizeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/uniqueize',
  // `from`: a capture job whose pages pre-fill the screen (HIS-5 "Uniqueize output").
  // `rerun`: a job whose output folder is gone; the form opens pre-filled (HIS-3).
  validateSearch: (search: Record<string, unknown>): { from?: string; rerun?: string } => ({
    ...(isJobId(search.from) ? { from: search.from } : {}),
    ...(isJobId(search.rerun) ? { rerun: search.rerun } : {}),
  }),
  component: function UniqueizeRoute() {
    const { from, rerun } = uniqueizeRoute.useSearch();
    return (
      <UniqueizeScreen
        key={`${from ?? ''}:${rerun ?? ''}`}
        {...(from ? { fromJobId: from } : {})}
        {...(rerun ? { rerunJobId: rerun } : {})}
      />
    );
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
    return <SettingsScreen section={section} />;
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
