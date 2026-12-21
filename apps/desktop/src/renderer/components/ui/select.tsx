import { Check, ChevronDown } from 'lucide-react';
import { Select as S } from 'radix-ui';
import { forwardRef } from 'react';
import { cn } from '../../lib/utils';

export interface SelectOption<V extends string = string> {
  value: V;
  label: string;
  disabled?: boolean;
}

export interface SelectProps<V extends string = string> {
  value: V;
  onValueChange: (value: V) => void;
  options: ReadonlyArray<SelectOption<V>>;
  id?: string;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
  'aria-label'?: string;
  'aria-describedby'?: string;
}

/** Radix Select: input-like trigger; menu with shadow-2, 32 px items and a check on the selected one. */
function SelectInner<V extends string>(
  {
    value,
    onValueChange,
    options,
    placeholder,
    disabled,
    invalid,
    className,
    ...aria
  }: SelectProps<V>,
  ref: React.ForwardedRef<HTMLButtonElement>,
) {
  return (
    <S.Root value={value} onValueChange={(v) => onValueChange(v as V)} disabled={disabled}>
      <S.Trigger
        ref={ref}
        aria-invalid={invalid || undefined}
        className={cn(
          'inline-flex h-8 w-full items-center justify-between gap-2 rounded-md border border-border-strong bg-surface px-2.5 text-body text-fg',
          'enabled:hover:border-subtle focus-visible:border-accent data-[placeholder]:text-subtle',
          'disabled:cursor-not-allowed disabled:opacity-40 aria-[invalid=true]:border-danger',
          className,
        )}
        {...aria}
      >
        <S.Value placeholder={placeholder} />
        <S.Icon className="text-muted">
          <ChevronDown className="size-4" aria-hidden />
        </S.Icon>
      </S.Trigger>
      <S.Portal>
        <S.Content
          position="popper"
          sideOffset={4}
          className={cn(
            'z-50 max-h-[var(--radix-select-content-available-height)] min-w-[var(--radix-select-trigger-width)] overflow-hidden',
            'rounded-md border border-border bg-surface p-1 shadow-e2',
            'data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out',
          )}
        >
          <S.Viewport>
            {options.map((o) => (
              <S.Item
                key={o.value}
                value={o.value}
                disabled={o.disabled}
                className={cn(
                  'relative flex h-8 cursor-default items-center rounded-md pr-8 pl-2 text-body text-fg outline-none',
                  'data-[highlighted]:bg-surface-2 data-[disabled]:opacity-40',
                )}
              >
                <S.ItemText>{o.label}</S.ItemText>
                <S.ItemIndicator className="absolute right-2 flex text-accent">
                  <Check className="size-4" aria-hidden />
                </S.ItemIndicator>
              </S.Item>
            ))}
          </S.Viewport>
        </S.Content>
      </S.Portal>
    </S.Root>
  );
}

export const Select = forwardRef(SelectInner) as <V extends string>(
  props: SelectProps<V> & { ref?: React.Ref<HTMLButtonElement> },
) => React.ReactElement;
