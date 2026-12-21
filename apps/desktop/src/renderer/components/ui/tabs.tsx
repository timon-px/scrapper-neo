import { Tabs as T } from 'radix-ui';
import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';

export interface TabsProps<V extends string> {
  value: V;
  onValueChange: (value: V) => void;
  tabs: ReadonlyArray<{ value: V; label: ReactNode; count?: number; content: ReactNode }>;
  'aria-label': string;
  className?: string;
}

/** Underlined tabs (job detail sections). */
export function Tabs<V extends string>({
  value,
  onValueChange,
  tabs,
  className,
  ...aria
}: TabsProps<V>) {
  return (
    <T.Root value={value} onValueChange={(v) => onValueChange(v as V)} className={className}>
      <T.List className="flex gap-4 border-b border-border" {...aria}>
        {tabs.map((t) => (
          <T.Trigger
            key={t.value}
            value={t.value}
            className={cn(
              '-mb-px inline-flex h-9 items-center gap-1.5 border-b-2 border-transparent text-body text-muted',
              'transition-colors duration-[120ms] hover:text-fg',
              'data-[state=active]:border-accent data-[state=active]:font-medium data-[state=active]:text-fg',
            )}
          >
            {t.label}
            {t.count !== undefined ? (
              <span className="tabular rounded-full bg-surface-2 px-1.5 text-caption text-muted">
                {t.count.toLocaleString()}
              </span>
            ) : null}
          </T.Trigger>
        ))}
      </T.List>
      {tabs.map((t) => (
        <T.Content key={t.value} value={t.value} className="pt-4">
          {t.content}
        </T.Content>
      ))}
    </T.Root>
  );
}
