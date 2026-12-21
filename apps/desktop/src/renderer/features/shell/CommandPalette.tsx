import {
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
import { STATUS_META } from '../../components/ui/badge';
import { CommandDialog, type CommandEntry } from '../../components/ui/command';
import { IS_FULL } from '../../lib/edition';
import { SETTINGS_SECTIONS } from '../../lib/nav';
import { useRecentJobs } from '../../lib/queries';
import { SHORTCUTS } from '../../lib/shortcuts';
import { useUi } from '../../lib/store';
import { useAppActions } from '../../app/actions';

const GROUPS = ['Actions', 'Recent jobs', 'Navigation', 'Settings'] as const;

/** CMD-1: Ctrl/Cmd+K command palette. */
export function CommandPalette() {
  const open = useUi((s) => s.paletteOpen);
  const setOpen = useUi((s) => s.setPaletteOpen);
  const setShortcutsOpen = useUi((s) => s.setShortcutsOpen);
  const a = useAppActions();
  const recent = useRecentJobs(10);

  const entries = useMemo<CommandEntry[]>(() => {
    const list: CommandEntry[] = [];
    if (IS_FULL) {
      list.push(
        {
          id: 'new-capture',
          group: 'Actions',
          label: 'New capture',
          icon: <Globe />,
          shortcut: SHORTCUTS.newCapture,
          onSelect: () => a.goCapture(),
        },
        {
          id: 'new-interactive',
          group: 'Actions',
          label: 'New interactive capture',
          icon: <MousePointerClick />,
          onSelect: () => a.goCapture('interactive'),
        },
      );
    }
    list.push(
      {
        id: 'uniqueize',
        group: 'Actions',
        label: 'Uniqueize files',
        icon: <Shuffle />,
        shortcut: SHORTCUTS.newUniqueize,
        onSelect: a.goUniqueize,
      },
      {
        id: 'open-last',
        group: 'Actions',
        label: 'Open last output folder',
        icon: <FolderOpen />,
        shortcut: SHORTCUTS.openLastFolder,
        onSelect: () => void a.openLastOutputFolder(),
      },
      {
        id: 'toggle-theme',
        group: 'Actions',
        label: 'Toggle theme',
        icon: <Contrast />,
        keywords: ['dark', 'light'],
        onSelect: a.toggleTheme,
      },
      {
        id: 'check-updates',
        group: 'Actions',
        label: 'Check for updates',
        icon: <RefreshCw />,
        onSelect: () => void a.checkForUpdates(),
      },
      {
        id: 'shortcuts',
        group: 'Actions',
        label: 'Keyboard shortcuts',
        icon: <Keyboard />,
        shortcut: SHORTCUTS.shortcuts,
        onSelect: () => setShortcutsOpen(true),
      },
    );
    for (const job of recent.data ?? []) {
      list.push({
        id: `job-${job.id}`,
        group: 'Recent jobs',
        label: job.title,
        keywords: [STATUS_META[job.status].label, job.type],
        icon: job.type === 'scrape' ? <Globe /> : <Shuffle />,
        onSelect: () => a.goJob(job.id),
      });
    }
    if (IS_FULL) {
      list.push({
        id: 'nav-capture',
        group: 'Navigation',
        label: 'Capture',
        icon: <Globe />,
        shortcut: SHORTCUTS.capture,
        onSelect: () => a.goCapture(),
      });
    }
    list.push(
      {
        id: 'nav-uniqueize',
        group: 'Navigation',
        label: 'Uniqueize',
        icon: <Shuffle />,
        shortcut: SHORTCUTS.uniqueize,
        onSelect: a.goUniqueize,
      },
      {
        id: 'nav-history',
        group: 'Navigation',
        label: 'History',
        icon: <History />,
        shortcut: SHORTCUTS.history,
        onSelect: a.goHistory,
      },
    );
    for (const s of SETTINGS_SECTIONS) {
      list.push({
        id: `settings-${s.id}`,
        group: 'Settings',
        label: `Settings: ${s.label}`,
        icon: <Settings />,
        ...(s.id === 'general' ? { shortcut: SHORTCUTS.settings } : {}),
        onSelect: () => a.goSettings(s.id),
      });
    }
    return list;
  }, [a, recent.data, setShortcutsOpen]);

  return <CommandDialog open={open} onOpenChange={setOpen} entries={entries} groups={GROUPS} />;
}
