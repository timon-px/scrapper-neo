import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../../lib/utils';

/** Surface, radius-lg, shadow-1 in light and a border in dark. */
export function Card({
  className,
  padding = 'md',
  ...props
}: HTMLAttributes<HTMLDivElement> & { padding?: 'none' | 'md' | 'lg' }) {
  return (
    <div
      className={cn(
        'rounded-lg bg-surface shadow-e1 dark:border dark:border-border',
        padding === 'md' && 'p-4',
        padding === 'lg' && 'p-5',
        className,
      )}
      {...props}
    />
  );
}

export function CardHeader({
  title,
  description,
  actions,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('mb-3 flex items-start justify-between gap-3', className)}>
      <div className="min-w-0">
        <h2 className="text-title text-fg">{title}</h2>
        {description ? <p className="text-small text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  );
}
