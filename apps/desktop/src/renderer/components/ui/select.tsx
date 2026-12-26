import { Check, ChevronDown } from 'lucide-react';
import { Select as S } from 'radix-ui';
import { forwardRef, type ReactNode } from 'react';
import { cn } from '../../lib/utils';
import { TruncatedText } from './truncated-text';

export interface SelectOption<V extends string = string> {
  value: V;
  label: string;
  disabled?: boolean;
  /** Consecutive options with the same group are listed under its label. */
  group?: string;
  /** A small decorative image before the label (shown in the trigger too). */
  icon?: ReactNode;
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

function item<V extends string>(o: SelectOption<V>) {
  return (
    <S.Item
      key={o.value}
      value={o.value}
      disabled={o.disabled}
      className={cn(
        'relative flex h-8 items-center rounded-md pr-8 pl-2 text-body text-fg outline-none',
        'data-[highlighted]:bg-surface-2 data-[disabled]:opacity-40',
      )}
    >
      {/* The trigger shows this same content, so a cut-off value gets its tooltip there too. */}
      <S.ItemText>
        <span className="flex min-w-0 items-center gap-2">
          {o.icon}
          <TruncatedText>{o.label}</TruncatedText>
        </span>
      </S.ItemText>
      <S.ItemIndicator className="absolute right-2 flex text-accent">
        <Check className="size-4" aria-hidden />
      </S.ItemIndicator>
    </S.Item>
  );
}

/** Runs of options that share a group (options without one form unlabelled runs). */
export function groupOptions<V extends string>(
  options: ReadonlyArray<SelectOption<V>>,
): Array<{ label: string | undefined; options: Array<SelectOption<V>> }> {
  const out: Array<{ label: string | undefined; options: Array<SelectOption<V>> }> = [];
  for (const o of options) {
    const last = out.at(-1);
    if (last && last.label === o.group) last.options.push(o);
    else out.push({ label: o.group, options: [o] });
  }
  return out;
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
        <span className="min-w-0 truncate">
          <S.Value placeholder={placeholder} />
        </span>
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
            {groupOptions(options).map((g, i) =>
              g.label === undefined ? (
                g.options.map(item)
              ) : (
                <S.Group key={g.label} className={cn(i > 0 && 'mt-1 border-t border-border pt-1')}>
                  <S.Label className="px-2 pt-1.5 pb-1 text-caption font-semibold tracking-wider text-muted uppercase">
                    {g.label}
                  </S.Label>
                  {g.options.map(item)}
                </S.Group>
              ),
            )}
          </S.Viewport>
        </S.Content>
      </S.Portal>
    </S.Root>
  );
}

export const Select = forwardRef(SelectInner) as <V extends string>(
  props: SelectProps<V> & { ref?: React.Ref<HTMLButtonElement> },
) => React.ReactElement;
