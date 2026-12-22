import { Switch as S } from 'radix-ui';
import { useId, type ReactNode } from 'react';
import { cn } from '../../lib/utils';

export interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  className?: string;
}

const rootClass = cn(
  'relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full border border-transparent',
  'bg-border-strong transition-colors duration-[120ms] data-[state=checked]:bg-accent',
  'disabled:cursor-not-allowed',
);
const thumbClass = cn(
  'block size-3.5 translate-x-0.5 rounded-full bg-surface shadow-e1 transition-transform duration-[120ms] ease-enter',
  'data-[state=checked]:translate-x-[15px] dark:bg-fg dark:data-[state=checked]:bg-on-accent',
);

/** The bare switch for lists, named by `aria-label` (filter rules). */
export function ToggleSwitch({
  checked,
  onCheckedChange,
  disabled,
  ...aria
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  'aria-label': string;
}) {
  return (
    <S.Root
      checked={checked}
      onCheckedChange={onCheckedChange}
      disabled={disabled}
      className={rootClass}
      {...aria}
    >
      <S.Thumb className={thumbClass} />
    </S.Root>
  );
}

/** 32×18 switch with the label on the left and a muted description below. */
export function Switch({
  checked,
  onCheckedChange,
  label,
  description,
  disabled,
  className,
}: SwitchProps) {
  const id = useId();
  return (
    <div
      className={cn('flex items-start justify-between gap-4', disabled && 'opacity-40', className)}
    >
      <div className="flex min-w-0 flex-col gap-0.5">
        <label
          htmlFor={id}
          className={cn(
            'text-body font-medium text-fg',
            disabled ? 'cursor-not-allowed' : 'cursor-pointer',
          )}
        >
          {label}
        </label>
        {description ? (
          <p id={`${id}-desc`} className="text-small text-muted">
            {description}
          </p>
        ) : null}
      </div>
      <S.Root
        id={id}
        checked={checked}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
        aria-describedby={description ? `${id}-desc` : undefined}
        className={cn(rootClass, 'mt-0.5')}
      >
        <S.Thumb className={thumbClass} />
      </S.Root>
    </div>
  );
}
