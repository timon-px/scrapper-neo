import {
  cloneElement,
  forwardRef,
  isValidElement,
  useId,
  type InputHTMLAttributes,
  type ReactElement,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react';
import { cn } from '../../lib/utils';

const fieldBase = [
  'w-full rounded-md border border-border-strong bg-surface text-fg placeholder:text-subtle',
  'transition-[border-color,box-shadow] duration-[120ms]',
  'enabled:hover:border-subtle focus-visible:border-accent',
  'disabled:cursor-not-allowed disabled:opacity-40',
  'aria-[invalid=true]:border-danger',
];

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  /** md = 32 px, lg = 40 px (URL field). */
  size?: 'md' | 'lg';
  /** Monospace for paths and URLs. */
  mono?: boolean;
  leadingIcon?: ReactNode;
  /** Trailing actions (clear, paste, browse). */
  trailing?: ReactNode;
  invalid?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, size = 'md', mono, leadingIcon, trailing, invalid, ...props },
  ref,
) {
  return (
    <div className={cn('relative flex items-center', className)}>
      {leadingIcon ? (
        <span className="pointer-events-none absolute left-2.5 flex text-subtle [&_svg]:size-4">
          {leadingIcon}
        </span>
      ) : null}
      <input
        ref={ref}
        aria-invalid={invalid || undefined}
        className={cn(
          fieldBase,
          size === 'lg' ? 'h-10 px-3 text-body' : 'h-8 px-2.5 text-body',
          mono && 'font-mono text-code',
          leadingIcon && (size === 'lg' ? 'pl-9' : 'pl-8'),
          trailing && 'pr-20',
        )}
        {...props}
      />
      {trailing ? (
        <div className="absolute right-1 flex items-center gap-0.5">{trailing}</div>
      ) : null}
    </div>
  );
});

export const Textarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement> & { mono?: boolean; invalid?: boolean }
>(function Textarea({ className, mono, invalid, ...props }, ref) {
  return (
    <textarea
      ref={ref}
      aria-invalid={invalid || undefined}
      className={cn(
        fieldBase,
        'min-h-20 px-2.5 py-1.5 text-body',
        mono && 'font-mono text-code',
        className,
      )}
      {...props}
    />
  );
});

export interface FieldProps {
  label: ReactNode;
  /** Muted helper text below the control. */
  description?: ReactNode;
  /** Error text; marks the control invalid and links it with aria-describedby. */
  error?: string | null | undefined;
  /** A single form control; it receives id, aria-describedby and invalid. */
  children: ReactElement<Record<string, unknown>>;
  className?: string;
  /** Visually hide the label (it stays available to screen readers). */
  hideLabel?: boolean;
}

/** Label + control + helper/error text, wired for assistive technology. */
export function Field({ label, description, error, children, className, hideLabel }: FieldProps) {
  const id = useId();
  const descId = `${id}-desc`;
  const errId = `${id}-err`;
  const describedBy = [description ? descId : null, error ? errId : null].filter(Boolean).join(' ');
  const control = isValidElement(children)
    ? cloneElement(children, {
        id,
        'aria-describedby': describedBy || undefined,
        ...(error ? { invalid: true } : {}),
      })
    : children;
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className={cn('text-body font-medium text-fg', hideLabel && 'sr-only')}>
        {label}
      </label>
      {control}
      {description && !error ? (
        <p id={descId} className="text-small text-muted">
          {description}
        </p>
      ) : null}
      {description && error ? (
        <span id={descId} className="sr-only">
          {description}
        </span>
      ) : null}
      {error ? (
        <p id={errId} className="text-small text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
