import { Check, Minus } from 'lucide-react';
import { Checkbox as C } from 'radix-ui';
import { cn } from '../../lib/utils';

export interface CheckboxProps {
  checked: boolean | 'indeterminate';
  onCheckedChange: (checked: boolean) => void;
  'aria-label': string;
  disabled?: boolean;
  className?: string;
}

/** 16 px, radius-sm; used in tables for multi-select. The hit area is padded to 24 px. */
export function Checkbox({ checked, onCheckedChange, className, ...props }: CheckboxProps) {
  return (
    <C.Root
      checked={checked}
      onCheckedChange={(v) => onCheckedChange(v === true)}
      className={cn(
        'relative inline-flex size-4 shrink-0 items-center justify-center rounded-sm border border-border-strong bg-surface',
        'after:absolute after:-inset-1 after:content-[""]',
        'data-[state=checked]:border-accent data-[state=checked]:bg-accent data-[state=checked]:text-on-accent',
        'data-[state=indeterminate]:border-accent data-[state=indeterminate]:bg-accent data-[state=indeterminate]:text-on-accent',
        'disabled:cursor-not-allowed disabled:opacity-40',
        className,
      )}
      {...props}
    >
      <C.Indicator>
        {checked === 'indeterminate' ? (
          <Minus className="size-3 stroke-[2.5]" aria-hidden />
        ) : (
          <Check className="size-3 stroke-[2.5]" aria-hidden />
        )}
      </C.Indicator>
    </C.Root>
  );
}
