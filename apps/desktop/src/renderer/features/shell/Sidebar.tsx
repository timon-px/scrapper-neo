import { Link, useRouterState } from '@tanstack/react-router';
import {
  ArrowDownToLine,
  CircleArrowUp,
  Globe,
  History,
  PanelLeft,
  Settings,
  Shuffle,
  Square,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StatusPill } from '../../components/ui/badge';
import { IconButton } from '../../components/ui/icon-button';
import { Kbd } from '../../components/ui/kbd';
import { Popover } from '../../components/ui/menu';
import { Progress } from '../../components/ui/progress';
import { Spinner } from '../../components/ui/spinner';
import { notify } from '../../components/ui/toast';
import { Tooltip } from '../../components/ui/tooltip';
import { installUpdate } from '../../app/events';
import { ApiError, call } from '../../lib/api';
import { formatPercent } from '../../lib/format';
import { useActiveJobs, useAppInfo } from '../../lib/queries';
import { SHORTCUTS } from '../../lib/shortcuts';
import { useUi } from '../../lib/store';
import { cn } from '../../lib/utils';
import logoUrl from './logo.svg';
import { TruncatedText } from '../../components/ui/truncated-text';

interface NavItemProps {
  to: string;
  icon: ReactNode;
  label: string;
  shortcut: string;
  collapsed: boolean;
  active: boolean;
}

function NavItem({ to, icon, label, shortcut, collapsed, active }: NavItemProps) {
  const link = (
    <Link
      to={to}
      aria-label={collapsed ? label : undefined}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'relative flex h-8 items-center gap-2.5 rounded-md px-2.5 text-body transition-colors duration-[120ms]',
        '[&_svg]:size-5 [&_svg]:shrink-0 [&_svg]:stroke-[1.75]',
        active
          ? 'bg-accent-soft font-medium text-accent before:absolute before:top-1.5 before:bottom-1.5 before:-start-2 before:w-0.5 before:rounded-full before:bg-accent'
          : 'text-muted hover:bg-surface-3 hover:text-fg',
        collapsed && 'justify-center px-0',
      )}
    >
      {icon}
      {collapsed ? null : <TruncatedText className="flex-1">{label}</TruncatedText>}
      {collapsed ? null : (
        <Kbd className="opacity-0 transition-opacity group-hover/nav:opacity-100">{shortcut}</Kbd>
      )}
    </Link>
  );
  return collapsed ? (
    <Tooltip side="right" content={label}>
      {link}
    </Tooltip>
  ) : (
    link
  );
}

function Activity({ collapsed }: { collapsed: boolean }) {
  const { t } = useTranslation();
  const jobs = useActiveJobs();
  const progress = useUi((s) => s.progress);
  const active = jobs.data ?? [];
  const running = active.filter((j) => j.status === 'running');
  if (active.length === 0) return null;
  const ratios = running.map((j) => progress[j.id]?.ratio ?? 0);
  const avg = ratios.length ? ratios.reduce((a, b) => a + b, 0) / ratios.length : undefined;
  const label =
    running.length > 0
      ? t('activity.running', { count: running.length })
      : t('activity.waiting', { count: active.length });
  const cancel = async (id: string) => {
    try {
      await call('jobs.cancel', { id });
    } catch (e) {
      notify.error(e instanceof ApiError ? e.message : t('activity.cancelFailed'));
    }
  };
  return (
    <Popover
      label={t('activity.title')}
      side={collapsed ? 'right' : 'top'}
      className="w-80"
      trigger={
        <button
          type="button"
          aria-label={t('activity.button', { status: label })}
          className={cn(
            'flex w-full flex-col gap-1.5 rounded-md px-2.5 py-2 text-start text-small text-muted hover:bg-surface-3',
            collapsed && 'items-center px-0',
          )}
        >
          <span className="flex items-center gap-2">
            <Spinner className="size-3.5 text-info" />
            {collapsed ? null : <span className="tabular">{label}</span>}
          </span>
          {collapsed ? null : (
            <Progress value={avg} label={t('activity.overall')} className="h-1" />
          )}
        </button>
      }
    >
      <p className="px-1 pb-2 text-caption text-muted">{t('activity.title')}</p>
      <ul className="flex flex-col gap-1" aria-live="polite">
        {active.map((job) => (
          <li key={job.id} className="flex items-center gap-2 rounded-md px-1 py-1.5">
            <div className="min-w-0 flex-1">
              <TruncatedText
                as={Link}
                to="/jobs/$jobId"
                params={{ jobId: job.id }}
                className="block text-body font-medium text-fg hover:underline"
                side="right"
              >
                {job.title}
              </TruncatedText>
              <div className="mt-1 flex items-center gap-2">
                <StatusPill status={job.status} errorCode={job.error?.code} />
                {job.status === 'running' ? (
                  <Progress
                    value={progress[job.id]?.ratio ?? 0}
                    label={t('activity.jobProgress', { title: job.title })}
                    className="h-1"
                  />
                ) : null}
              </div>
            </div>
            <IconButton
              label={t('activity.cancel', { title: job.title })}
              icon={<Square />}
              size="sm"
              onClick={() => void cancel(job.id)}
            />
          </li>
        ))}
      </ul>
    </Popover>
  );
}

/** REL-4: a downloaded update waits for a restart; it also installs when the app quits. */
function UpdateReady({ collapsed, version }: { collapsed: boolean; version?: string }) {
  const { t } = useTranslation();
  const button = (
    <button
      type="button"
      aria-label={
        collapsed
          ? version
            ? t('update.restartVersion', { version })
            : t('update.restartNew')
          : undefined
      }
      onClick={() => void installUpdate()}
      className={cn(
        'flex w-full items-center gap-2.5 rounded-md border border-warning/40 bg-warning-soft text-start',
        'transition-colors duration-[120ms] hover:border-warning',
        collapsed ? 'h-8 justify-center' : 'px-2.5 py-2',
      )}
    >
      <CircleArrowUp aria-hidden className="size-5 shrink-0 stroke-[1.75] text-warning" />
      {collapsed ? null : (
        <span className="flex min-w-0 flex-col">
          <TruncatedText className="text-body font-medium text-fg">
            {t('update.restart')}
          </TruncatedText>{' '}
          <TruncatedText className="text-caption text-muted">
            {version ? t('update.versionReady', { version }) : t('update.newVersionReady')}
          </TruncatedText>
        </span>
      )}
    </button>
  );
  return (
    <Tooltip
      side={collapsed ? 'right' : 'top'}
      content={
        collapsed
          ? version
            ? t('update.hintVersion', { version })
            : t('update.hintNew')
          : t('update.installsOnQuit')
      }
    >
      {button}
    </Tooltip>
  );
}

/** The sidebar's download note: what is downloading and how far it got. */
function useDownloadText() {
  const { t } = useTranslation();
  const update = useUi((s) => s.update);
  const percent =
    update.status === 'downloading' && update.progress !== undefined
      ? formatPercent(update.progress)
      : undefined;
  const version = update.version;
  return {
    tooltip: version
      ? percent
        ? t('update.downloadingVersionPercent', { version, percent })
        : t('update.downloadingVersion', { version })
      : percent
        ? t('update.downloadingUpdatePercent', { percent })
        : t('update.downloadingUpdate'),
    label: percent ? t('update.downloadingPercent', { percent }) : t('update.downloading'),
    aria: percent ? t('update.downloadingAriaPercent', { percent }) : t('update.downloadingAria'),
  };
}

export function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const { t } = useTranslation();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const info = useAppInfo();
  const update = useUi((s) => s.update);
  const updateReady = update.status === 'ready';
  const downloading = update.status === 'available' || update.status === 'downloading';
  const download = useDownloadText();
  const is = (prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);

  return (
    <aside
      aria-label={t('nav.sidebar')}
      className={cn(
        'group/nav flex h-full shrink-0 flex-col bg-surface-2 transition-[width] duration-[240ms] ease-enter',
        collapsed ? 'w-[var(--sidebar-rail)]' : 'w-[var(--sidebar-width)]',
      )}
    >
      <div
        className={cn(
          // Part of the title strip; on macOS it sits below the traffic lights.
          'app-drag flex shrink-0 items-center gap-2 px-4',
          window.api.platform === 'darwin' ? 'h-[76px] pt-7' : 'h-[var(--titlebar-height)]',
          collapsed && 'justify-center px-0',
        )}
      >
        <img src={logoUrl} alt="" className="size-5" />
        {collapsed ? null : (
          <>
            <span className="flex-1 truncate text-body font-semibold text-fg">Scrapper</span>
          </>
        )}
      </div>

      <nav aria-label={t('nav.main')} className="flex flex-col gap-0.5 px-2 pt-2">
        <NavItem
          to="/capture"
          icon={<Globe />}
          label={t('nav.capture')}
          shortcut={SHORTCUTS.capture}
          collapsed={collapsed}
          active={is('/capture')}
        />
        <NavItem
          to="/uniqueize"
          icon={<Shuffle />}
          label={t('nav.uniqueize')}
          shortcut={SHORTCUTS.uniqueize}
          collapsed={collapsed}
          active={is('/uniqueize')}
        />
        <NavItem
          to="/history"
          icon={<History />}
          label={t('nav.history')}
          shortcut={SHORTCUTS.history}
          collapsed={collapsed}
          active={is('/history') || is('/jobs')}
        />
      </nav>

      <div className="mt-auto flex flex-col gap-1 px-2 pb-3">
        <Activity collapsed={collapsed} />
        {updateReady ? <UpdateReady collapsed={collapsed} version={update.version} /> : null}
        <NavItem
          to="/settings/general"
          icon={<Settings />}
          label={t('nav.settings')}
          shortcut={SHORTCUTS.settings}
          collapsed={collapsed}
          active={is('/settings')}
        />
        <div
          className={cn(
            'flex items-center gap-1 pt-1',
            collapsed ? 'flex-col' : 'justify-between ps-2.5',
          )}
        >
          <span className="relative inline-flex items-center gap-1.5 text-caption text-muted">
            {collapsed ? null : <span className="tabular">v{info.data?.version ?? ''}</span>}
            {downloading ? (
              <Tooltip side={collapsed ? 'right' : 'top'} content={download.tooltip}>
                <span
                  role="img"
                  aria-label={download.aria}
                  className="inline-flex items-center gap-1 rounded-sm"
                >
                  <ArrowDownToLine aria-hidden className="size-3.5 text-warning" />
                  {collapsed ? null : <span className="tabular">{download.label}</span>}
                </span>
              </Tooltip>
            ) : null}
          </span>
          <IconButton
            label={collapsed ? t('nav.expand') : t('nav.collapse')}
            hint={
              <Kbd className="border-transparent bg-white/15 text-bg">
                {SHORTCUTS.toggleSidebar}
              </Kbd>
            }
            tooltipSide="right"
            icon={<PanelLeft />}
            size="sm"
            onClick={onToggle}
          />
        </div>
      </div>
    </aside>
  );
}
