import { Command as C } from 'cmdk';
import { Search } from 'lucide-react';
import { Dialog as D } from 'radix-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/utils';
import { overlayClass } from './dialog';
import { Kbd } from './kbd';
import { TruncatedText } from './truncated-text';

export interface CommandEntry {
  id: string;
  label: string;
  group: string;
  icon?: ReactNode;
  shortcut?: string;
  /** Extra words for fuzzy matching. */
  keywords?: string[];
  onSelect: () => void;
}

/** cmdk in a 640 px dialog with a 48 px input, groups and fuzzy search (PART 9 §4). */
export function CommandDialog({
  open,
  onOpenChange,
  entries,
  groups,
  placeholder,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entries: readonly CommandEntry[];
  /** Group ids in order, with their headings. */
  groups: ReadonlyArray<{ id: string; heading: string }>;
  placeholder?: string;
}) {
  const { t } = useTranslation();
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className={overlayClass} />
        <D.Content
          className={cn(
            'fixed top-[18%] left-1/2 z-50 w-[640px] max-w-[calc(100vw-48px)] -translate-x-1/2 overflow-hidden',
            'rounded-lg border border-border bg-surface shadow-e3 data-[state=open]:animate-dialog-in',
          )}
        >
          <D.Title className="sr-only">{t('shortcuts.palette')}</D.Title>
          <D.Description className="sr-only">{t('palette.description')}</D.Description>
          <C label={t('shortcuts.palette')} loop>
            <div className="flex h-12 items-center gap-2 border-b border-border px-4">
              <Search className="size-4 text-subtle" aria-hidden />
              <C.Input
                placeholder={placeholder ?? t('palette.placeholder')}
                className="h-full flex-1 bg-transparent text-body text-fg outline-none placeholder:text-subtle focus-visible:shadow-none"
              />
            </div>
            <C.List className="max-h-[360px] overflow-y-auto p-1">
              <C.Empty className="px-3 py-6 text-center text-body text-muted">
                {t('palette.empty')}
              </C.Empty>
              {groups.map(({ id: group, heading }) => {
                const items = entries.filter((e) => e.group === group);
                if (items.length === 0) return null;
                return (
                  <C.Group
                    key={group}
                    heading={heading}
                    className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-caption [&_[cmdk-group-heading]]:text-muted"
                  >
                    {items.map((e) => (
                      <C.Item
                        key={e.id}
                        value={`${e.label} ${e.id}`}
                        keywords={e.keywords}
                        onSelect={() => {
                          onOpenChange(false);
                          e.onSelect();
                        }}
                        className={cn(
                          'flex h-9 items-center gap-2.5 rounded-md px-2 text-body text-fg [&_svg]:size-4 [&_svg]:text-muted',
                          'data-[selected=true]:bg-surface-2',
                        )}
                      >
                        {e.icon}
                        <TruncatedText className="flex-1">{e.label}</TruncatedText>
                        {e.shortcut ? <Kbd>{e.shortcut}</Kbd> : null}
                      </C.Item>
                    ))}
                  </C.Group>
                );
              })}
            </C.List>
          </C>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
