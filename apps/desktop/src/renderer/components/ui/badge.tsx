import type { JobStatus } from '@scrapper/contracts';
import { useTranslation } from 'react-i18next';
import type { HTMLAttributes } from 'react';
import { cn } from '../../lib/utils';

export type Tone = 'neutral' | 'accent' | 'info' | 'success' | 'warning' | 'danger';

const TONE: Record<Tone, { bg: string; dot: string }> = {
  neutral: { bg: 'bg-surface-3', dot: 'bg-muted' },
  accent: { bg: 'bg-accent-soft', dot: 'bg-accent' },
  info: { bg: 'bg-info-soft', dot: 'bg-info' },
  success: { bg: 'bg-success-soft', dot: 'bg-success' },
  warning: { bg: 'bg-warning-soft', dot: 'bg-warning' },
  danger: { bg: 'bg-danger-soft', dot: 'bg-danger' },
};

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: Tone;
  dot?: boolean;
  /** Animated dot (running). */
  pulse?: boolean;
}

/** 20 px pill, caption text in --text on a soft fill, with a coloured 6 px dot. */
export function Badge({
  tone = 'neutral',
  dot = true,
  pulse,
  className,
  children,
  ...props
}: BadgeProps) {
  const t = TONE[tone];
  return (
    <span
      className={cn(
        'inline-flex h-5 shrink-0 items-center gap-1.5 rounded-full px-2 text-caption whitespace-nowrap text-fg',
        t.bg,
        className,
      )}
      {...props}
    >
      {dot ? (
        <span
          aria-hidden
          className={cn(
            'size-1.5 rounded-full',
            t.dot,
            pulse && 'animate-pulse-dot motion-reduce:animate-none',
          )}
        />
      ) : null}
      {children}
    </span>
  );
}

/** Each status's tone; its label is `status.<status>` in the catalogs. */
export const STATUS_META: Record<JobStatus, { tone: Tone; pulse?: boolean }> = {
  queued: { tone: 'neutral' },
  awaiting_capture: { tone: 'info' },
  running: { tone: 'info', pulse: true },
  succeeded: { tone: 'success' },
  partial: { tone: 'warning' },
  failed: { tone: 'danger' },
  cancelled: { tone: 'neutral' },
};

/** Status pill: the status is carried by text, not colour alone. */
/** JOB-5: a failed job whose code is INTERRUPTED (the app closed mid-job) reads "Interrupted". */
const INTERRUPTED_META: { tone: Tone; pulse?: boolean } = { tone: 'neutral' };

export function StatusPill({
  status,
  errorCode,
  className,
}: {
  status: JobStatus;
  errorCode?: string | undefined;
  className?: string;
}) {
  const { t } = useTranslation();
  const interrupted = status === 'failed' && errorCode === 'INTERRUPTED';
  const meta = interrupted ? INTERRUPTED_META : STATUS_META[status];
  return (
    <Badge tone={meta.tone} pulse={meta.pulse} className={className}>
      {interrupted ? t('status.interrupted') : t(`status.${status}`)}
    </Badge>
  );
}
