import {
  CircleArrowUp,
  Contrast,
  FolderOpen,
  Globe,
  History,
  Keyboard,
  MousePointerClick,
  RefreshCw,
  Settings,
  Shuffle,
} from 'lucide-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { CommandDialog, type CommandEntry } from '../../components/ui/command';
import { SETTINGS_SECTIONS } from '../../lib/nav';
import { useRecentJobs } from '../../lib/queries';
import { SHORTCUTS } from '../../lib/shortcuts';
import { useUi } from '../../lib/store';
import { useAppActions } from '../../app/actions';
import { installUpdate } from '../../app/events';

const GROUPS = ['actions', 'recent', 'navigation', 'settings'] as const;

/** CMD-1: Ctrl/Cmd+K command palette. */
export function CommandPalette() {
  const { t } = useTranslation();
  const open = useUi((s) => s.paletteOpen);
  const setOpen = useUi((s) => s.setPaletteOpen);
  const setShortcutsOpen = useUi((s) => s.setShortcutsOpen);
  const a = useAppActions();
  const updateReady = useUi((s) => (s.update.status === 'ready' ? (s.update.version ?? '') : null));
  const recent = useRecentJobs(10);

  const entries = useMemo<CommandEntry[]>(() => {
    const list: CommandEntry[] = [];
    list.push(
      {
        id: 'new-capture',
        group: 'actions',
        label: t('shortcuts.newCapture'),
        icon: <Globe />,
        shortcut: SHORTCUTS.newCapture,
        onSelect: () => a.goCapture(),
      },
      {
        id: 'new-interactive',
        group: 'actions',
        label: t('palette.newInteractive'),
        icon: <MousePointerClick />,
        onSelect: () => a.goCapture('interactive'),
      },
    );
    list.push(
      {
        id: 'uniqueize',
        group: 'actions',
        label: t('palette.uniqueizeSites'),
        icon: <Shuffle />,
        shortcut: SHORTCUTS.newUniqueize,
        onSelect: a.goUniqueize,
      },
      {
        id: 'open-last',
        group: 'actions',
        label: t('shortcuts.openLastFolder'),
        icon: <FolderOpen />,
        shortcut: SHORTCUTS.openLastFolder,
        onSelect: () => void a.openLastOutputFolder(),
      },
      {
        id: 'toggle-theme',
        group: 'actions',
        label: t('palette.toggleTheme'),
        icon: <Contrast />,
        keywords: [
          'dark',
          'light',
          t('settings.general.themeDark'),
          t('settings.general.themeLight'),
        ],
        onSelect: a.toggleTheme,
      },
      updateReady === null
        ? {
            id: 'check-updates',
            group: 'actions',
            label: t('palette.checkUpdates'),
            icon: <RefreshCw />,
            onSelect: () => void a.checkForUpdates(),
          }
        : {
            id: 'install-update',
            group: 'actions',
            label: updateReady
              ? t('update.restartVersion', { version: updateReady })
              : t('update.restartNew'),
            icon: <CircleArrowUp />,
            keywords: ['update', 'install', 'check for updates'],
            onSelect: () => void installUpdate(),
          },
      {
        id: 'shortcuts',
        group: 'actions',
        label: t('shortcuts.title'),
        icon: <Keyboard />,
        shortcut: SHORTCUTS.shortcuts,
        onSelect: () => setShortcutsOpen(true),
      },
    );
    for (const job of recent.data ?? []) {
      list.push({
        id: `job-${job.id}`,
        group: 'recent',
        label: job.title,
        keywords: [t(`status.${job.status}`), job.type],
        icon: job.type === 'scrape' ? <Globe /> : <Shuffle />,
        onSelect: () => a.goJob(job.id),
      });
    }
    list.push({
      id: 'nav-capture',
      group: 'navigation',
      label: t('nav.capture'),
      icon: <Globe />,
      shortcut: SHORTCUTS.capture,
      onSelect: () => a.goCapture(),
    });
    list.push(
      {
        id: 'nav-uniqueize',
        group: 'navigation',
        label: t('nav.uniqueize'),
        icon: <Shuffle />,
        shortcut: SHORTCUTS.uniqueize,
        onSelect: a.goUniqueize,
      },
      {
        id: 'nav-history',
        group: 'navigation',
        label: t('nav.history'),
        icon: <History />,
        shortcut: SHORTCUTS.history,
        onSelect: a.goHistory,
      },
    );
    for (const s of SETTINGS_SECTIONS) {
      list.push({
        id: `settings-${s.id}`,
        group: 'settings',
        label: t('palette.settingsSection', { section: t(s.label) }),
        icon: <Settings />,
        ...(s.id === 'general' ? { shortcut: SHORTCUTS.settings } : {}),
        onSelect: () => a.goSettings(s.id),
      });
    }
    return list;
  }, [a, recent.data, setShortcutsOpen, t, updateReady]);
  const groups = GROUPS.map((id) => ({ id, heading: t(`palette.groups.${id}`) }));

  return <CommandDialog open={open} onOpenChange={setOpen} entries={entries} groups={groups} />;
}
