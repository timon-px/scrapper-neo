import { motion } from 'motion/react';
import { ToggleGroup } from 'radix-ui';
import { useId, type ReactNode } from 'react';
import { cn } from '../../lib/utils';

export interface SegmentedProps<V extends string> {
  value: V;
  onValueChange: (value: V) => void;
  options: ReadonlyArray<{ value: V; label: ReactNode; icon?: ReactNode }>;
  'aria-label': string;
  className?: string;
  disabled?: boolean;
}

/** 32 px; surface-2 track; the selected segment is a surface chip that animates its position. */
export function Segmented<V extends string>({
  value,
  onValueChange,
  options,
  className,
  disabled,
  ...aria
}: SegmentedProps<V>) {
  const layoutId = useId();
  return (
    <ToggleGroup.Root
      type="single"
      value={value}
      disabled={disabled}
      onValueChange={(v) => {
        if (v) onValueChange(v as V);
      }}
      className={cn(
        'inline-flex h-8 items-center gap-0.5 rounded-md bg-surface-2 p-0.5',
        className,
      )}
      {...aria}
    >
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <ToggleGroup.Item
            key={o.value}
            value={o.value}
            className={cn(
              'relative inline-flex h-7 items-center gap-1.5 rounded-[6px] px-3 text-small font-medium',
              'transition-colors duration-[120ms] [&_svg]:size-4',
              selected ? 'text-fg' : 'text-muted hover:text-fg',
              'disabled:cursor-not-allowed disabled:opacity-40',
            )}
          >
            {selected ? (
              <motion.span
                layoutId={layoutId}
                className="absolute inset-0 rounded-[6px] border border-border bg-surface shadow-e1"
                transition={{ type: 'spring', stiffness: 400, damping: 32 }}
              />
            ) : null}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {o.icon}
              {o.label}
            </span>
          </ToggleGroup.Item>
        );
      })}
    </ToggleGroup.Root>
  );
}
