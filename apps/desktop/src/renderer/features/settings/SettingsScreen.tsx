import { Link, useNavigate } from '@tanstack/react-router';
import { Check } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Page, PageHeader } from '../../components/ui/misc';
import { Select } from '../../components/ui/select';
import { SETTINGS_GROUPS, SETTINGS_SECTIONS, settingsLabel } from '../../lib/nav';
import { cn } from '../../lib/utils';
import { SavedContext } from './draft';
import { AboutSection } from './sections/About';
import { CaptureDefaultsSection, UniqueizeDefaultsSection } from './sections/Defaults';
import { ExperimentalSection } from './sections/Experimental';
import { FiltersSection } from './sections/Filters';
import { GeneralSection } from './sections/General';
import { NetworkSection } from './sections/Network';
import { PresetsSection } from './sections/Presets';
import { ProxiesSection } from './sections/Proxies';

const SAVED_MS = 2000;

const SECTIONS: Record<string, () => ReactNode> = {
  general: () => <GeneralSection />,
  network: () => <NetworkSection />,
  proxies: () => <ProxiesSection />,
  filters: () => <FiltersSection />,
  capture: () => <CaptureDefaultsSection />,
  uniqueize: () => <UniqueizeDefaultsSection />,
  presets: () => <PresetsSection />,
  experimental: () => <ExperimentalSection />,
  about: () => <AboutSection />,
};

/** PART 9 §6.6 Settings: section nav on the left (a select below 960 px), content on the right. */
export function SettingsScreen({ section }: { section: string }) {
  const navigate = useNavigate();
  const [saved, setSaved] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const markSaved = useCallback(() => {
    setSaved(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setSaved(false), SAVED_MS);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  const label = settingsLabel(section) ?? section;
  const render = SECTIONS[section] ?? SECTIONS.general!;

  return (
    <Page>
      <PageHeader title="Settings" />
      <div className="flex gap-8 max-[960px]:flex-col max-[960px]:gap-4">
        <nav
          aria-label="Settings sections"
          // Stays in view while a long section scrolls.
          className="sticky top-6 flex w-[200px] shrink-0 flex-col gap-5 self-start max-[960px]:hidden min-[1100px]:top-8"
        >
          {SETTINGS_GROUPS.map((group) => (
            <div key={group} className="flex flex-col gap-1">
              <p
                id={`settings-group-${group}`}
                className="px-2.5 pb-1 text-caption font-semibold tracking-wider text-muted uppercase"
              >
                {group}
              </p>
              <ul aria-labelledby={`settings-group-${group}`} className="flex flex-col gap-0.5">
                {SETTINGS_SECTIONS.filter((s) => s.group === group).map((s) => (
                  <li key={s.id}>
                    <Link
                      to="/settings/$section"
                      params={{ section: s.id }}
                      aria-current={s.id === section ? 'page' : undefined}
                      className={cn(
                        'flex h-8 items-center rounded-md px-2.5 text-body text-muted hover:bg-surface-2 hover:text-fg',
                        s.id === section && 'bg-surface-2 font-medium text-fg',
                      )}
                    >
                      {s.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <div className="min-[961px]:hidden">
          <Select
            aria-label="Settings section"
            className="w-60"
            value={section}
            onValueChange={(v) =>
              void navigate({ to: '/settings/$section', params: { section: v } })
            }
            options={SETTINGS_SECTIONS.map((s) => ({
              value: s.id,
              label: s.label,
              group: s.group,
            }))}
          />
        </div>
        <section aria-labelledby="settings-section-title" className="min-w-0 max-w-[720px] flex-1">
          <div className="mb-5 flex items-center gap-2">
            <h2 id="settings-section-title" className="text-title text-fg">
              {label}
            </h2>
            <span
              role="status"
              className={cn(
                'inline-flex items-center gap-1 text-small text-success transition-opacity duration-200',
                saved ? 'opacity-100' : 'opacity-0',
              )}
            >
              <Check aria-hidden className="size-3.5" />
              {saved ? 'Saved' : ''}
            </span>
          </div>
          <SavedContext.Provider value={markSaved}>
            {/* Remount per section so each starts from the saved settings. */}
            <div key={section}>{render()}</div>
          </SavedContext.Provider>
        </section>
      </div>
    </Page>
  );
}
