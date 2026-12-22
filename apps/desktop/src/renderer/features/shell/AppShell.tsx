import { Outlet } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { useAppActions } from '../../app/actions';
import { useSettings, useUpdateSettings } from '../../lib/queries';
import { SHORTCUTS, useShortcuts } from '../../lib/shortcuts';
import { useUi } from '../../lib/store';
import { CommandPalette } from './CommandPalette';
import { FirstRunNotice } from './FirstRunNotice';
import { ShortcutSheet } from './ShortcutSheet';
import { Sidebar } from './Sidebar';

const NARROW = '(max-width: 1099px)';

function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => window.matchMedia?.(NARROW).matches ?? false);
  useEffect(() => {
    const mq = window.matchMedia?.(NARROW);
    if (!mq) return;
    const onChange = () => setNarrow(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return narrow;
}

/** PART 9 §2: sidebar + content; global shortcuts, palette, shortcut sheet and first-run notice. */
export function AppShell() {
  const settings = useSettings();
  const update = useUpdateSettings();
  const narrow = useNarrow();
  const ui = useUi();
  const a = useAppActions();

  const persisted = settings.data?.ui.sidebarCollapsed ?? false;
  const collapsed = narrow ? !ui.narrowExpanded : persisted;
  const toggleSidebar = () => {
    if (narrow) ui.setNarrowExpanded(!ui.narrowExpanded);
    else update.mutate({ section: 'ui', patch: { sidebarCollapsed: !persisted } });
  };

  const onboarding = settings.data ? !settings.data.general.confirmResponsibleUse : true;
  useShortcuts(
    [
      {
        keys: SHORTCUTS.palette,
        label: 'Command palette',
        run: () => ui.setPaletteOpen(!ui.paletteOpen),
      },
      { keys: SHORTCUTS.newCapture, label: 'New capture', run: () => a.goCapture() },
      { keys: SHORTCUTS.newUniqueize, label: 'New uniqueize', run: a.goUniqueize },
      {
        keys: SHORTCUTS.openLastFolder,
        label: 'Open last output folder',
        run: () => void a.openLastOutputFolder(),
      },
      { keys: SHORTCUTS.settings, label: 'Settings', run: () => a.goSettings() },
      { keys: SHORTCUTS.capture, label: 'Capture', run: () => a.goCapture() },
      { keys: SHORTCUTS.uniqueize, label: 'Uniqueize', run: a.goUniqueize },
      { keys: SHORTCUTS.history, label: 'History', run: a.goHistory },
      { keys: SHORTCUTS.toggleSidebar, label: 'Toggle sidebar', run: toggleSidebar },
      {
        keys: SHORTCUTS.shortcuts,
        label: 'Keyboard shortcuts',
        run: () => ui.setShortcutsOpen(true),
      },
    ],
    !onboarding,
  );

  return (
    <div className="flex h-full bg-surface-2 text-fg">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-1.5 focus:shadow-e2"
      >
        Skip to content
      </a>
      <Sidebar collapsed={collapsed} onToggle={toggleSidebar} />
      {/* The content is a bordered panel inside the window frame; the strip above it drags. */}
      <div className="flex min-w-0 flex-1 flex-col pr-2 pb-2">
        <div aria-hidden className="app-drag h-[var(--titlebar-height)] shrink-0" />
        <main
          id="main"
          tabIndex={-1}
          className="min-h-0 flex-1 [scrollbar-gutter:stable] overflow-y-auto rounded-lg border border-border bg-bg shadow-e1 outline-none"
        >
          <Outlet />
        </main>
      </div>
      <CommandPalette />
      <ShortcutSheet />
      <FirstRunNotice />
    </div>
  );
}
