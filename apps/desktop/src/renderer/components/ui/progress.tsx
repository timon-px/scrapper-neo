import { Check } from 'lucide-react';
import type { ParseKeys } from 'i18next';
import { useTranslation } from 'react-i18next';
import { useState } from 'react';
import { cn } from '../../lib/utils';

export interface ProgressProps {
  /** 0..1; omit for the indeterminate mode. */
  value?: number;
  tone?: 'accent' | 'warning' | 'danger' | 'success';
  label: string;
  className?: string;
}

const FILL = {
  accent: 'bg-accent',
  warning: 'bg-warning',
  danger: 'bg-danger',
  success: 'bg-success',
};

/** 6 px bar on a surface-3 track. The fill animates and never moves backwards. */
export function Progress({ value, tone = 'accent', label, className }: ProgressProps) {
  const [max, setMax] = useState(0);
  const indeterminate = value === undefined;
  const clamped = indeterminate ? 0 : Math.min(1, Math.max(0, value));
  // The fill never moves backwards: keep the highest value seen (derived state).
  if (clamped > max) setMax(clamped);
  const pct = Math.round(Math.max(max, clamped) * 100);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={indeterminate ? undefined : pct}
      className={cn('relative h-1.5 w-full overflow-hidden rounded-full bg-surface-3', className)}
    >
      {indeterminate ? (
        <div
          className={cn(
            'absolute inset-y-0 left-0 w-[30%] rounded-full animate-indeterminate motion-reduce:w-full motion-reduce:opacity-60',
            FILL[tone],
          )}
        />
      ) : (
        <div
          className={cn(
            'h-full rounded-full transition-[width] duration-[400ms] ease-enter',
            FILL[tone],
          )}
          style={{ width: `${pct}%` }}
        />
      )}
    </div>
  );
}

export const SCRAPE_STAGES = [
  { id: 'fetching', label: 'stages.fetch' },
  { id: 'discovering', label: 'stages.discover' },
  { id: 'downloading', label: 'stages.download' },
  { id: 'rewriting', label: 'stages.rewrite' },
  { id: 'saving', label: 'stages.save' },
] as const satisfies ReadonlyArray<{ id: string; label: ParseKeys }>;

/** Fetch · Discover · Download · Rewrite · Save, with done, active and pending states. */
export function StageStepper({
  stage,
  stages = SCRAPE_STAGES,
  className,
}: {
  /** The active stage id; 'done' marks every stage done. */
  stage: string;
  /** Each stage's label is a catalog key. */
  stages?: ReadonlyArray<{ id: string; label: ParseKeys }>;
  className?: string;
}) {
  const { t } = useTranslation();
  const index = stage === 'done' ? stages.length : stages.findIndex((s) => s.id === stage);
  return (
    <ol
      className={cn('flex items-center gap-1.5 text-small', className)}
      aria-label={t('stages.label')}
    >
      {stages.map((s, i) => {
        const state = i < index ? 'done' : i === index ? 'active' : 'pending';
        return (
          <li key={s.id} className="flex items-center gap-1.5">
            {i > 0 ? <span aria-hidden className="h-px w-4 bg-border-strong" /> : null}
            <span
              aria-current={state === 'active' ? 'step' : undefined}
              className={cn(
                'inline-flex items-center gap-1',
                state === 'done' && 'text-fg',
                state === 'active' && 'font-medium text-accent',
                state === 'pending' && 'text-muted',
              )}
            >
              {state === 'done' ? <Check className="size-3.5 text-success" aria-hidden /> : null}
              {state === 'active' ? (
                <span aria-hidden className="size-1.5 rounded-full bg-accent" />
              ) : null}
              {t(s.label)}
              <span className="sr-only">
                {' '}
                {state === 'done'
                  ? t('stages.done')
                  : state === 'active'
                    ? t('stages.active')
                    : t('stages.pending')}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
