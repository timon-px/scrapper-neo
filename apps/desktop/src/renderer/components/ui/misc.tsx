import { useEffect, useState, type HTMLAttributes, type ReactNode } from 'react';
import { cn } from '../../lib/utils';

/** 32 px icon in a 56 px surface-2 circle, a title, one sentence, and one action. */
export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center px-6 py-12 text-center', className)}>
      <div className="mb-4 flex size-14 items-center justify-center rounded-full bg-surface-2 text-muted [&_svg]:size-8 [&_svg]:stroke-[1.5]">
        {icon}
      </div>
      <h2 className="text-title text-fg">{title}</h2>
      <p className="mt-1 max-w-sm text-body text-muted">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

/** Surface-2 block with a 1.2 s shimmer, shown only after 150 ms of loading. */
export function Skeleton({
  className,
  delay = 150,
  ...props
}: HTMLAttributes<HTMLDivElement> & { delay?: number }) {
  const [visible, setVisible] = useState(delay === 0);
  useEffect(() => {
    if (delay === 0) return;
    const t = setTimeout(() => setVisible(true), delay);
    return () => clearTimeout(t);
  }, [delay]);
  if (!visible) return <div className={cn('invisible', className)} aria-hidden {...props} />;
  return (
    <div
      aria-hidden
      className={cn(
        'rounded-md bg-surface-2 bg-[linear-gradient(90deg,transparent,var(--surface-3),transparent)] bg-[length:200%_100%]',
        'animate-shimmer motion-reduce:animate-none',
        className,
      )}
      {...props}
    />
  );
}

/** Content header: display title + muted subtitle on the left, actions on the right. */
export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="mb-6 flex items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-display text-fg">{title}</h1>
        {subtitle ? <p className="mt-0.5 text-body text-muted">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </header>
  );
}

/**
 * Page container, the same on every screen so switching tabs never moves the header: content up
 * to 960 px, centred, with 24 px edges (32 px in windows ≥ 1100 px wide) and 40 px below.
 */
export function Page({ children }: { children: ReactNode }) {
  return (
    <div className="px-6 pt-6 pb-10 min-[1100px]:px-8 min-[1100px]:pt-8">
      <div className="mx-auto w-full max-w-[960px]">{children}</div>
    </div>
  );
}
