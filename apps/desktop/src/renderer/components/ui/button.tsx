import { cva, type VariantProps } from 'class-variance-authority';
import { Check } from 'lucide-react';
import { Slot } from 'radix-ui';
import { forwardRef, useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn } from '../../lib/utils';
import { Kbd } from './kbd';
import { Spinner } from './spinner';

export const buttonVariants = cva(
  [
    'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium select-none',
    'transition-colors duration-[120ms] ease-enter',
    'disabled:cursor-not-allowed disabled:opacity-40 aria-busy:cursor-progress',
    '[&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:stroke-[1.75]',
  ],
  {
    variants: {
      variant: {
        primary:
          'bg-accent text-on-accent enabled:hover:bg-accent-hover enabled:active:bg-accent-pressed',
        secondary:
          'border border-border-strong bg-surface text-fg enabled:hover:bg-surface-2 enabled:active:bg-surface-3',
        ghost: 'text-fg enabled:hover:bg-surface-2 enabled:active:bg-surface-3',
        danger: 'bg-danger text-on-accent enabled:hover:brightness-95 enabled:active:brightness-90',
        link: 'h-auto px-0 text-accent underline-offset-2 enabled:hover:underline',
      },
      size: {
        sm: 'h-7 px-2.5 text-small',
        md: 'h-8 px-3 text-body',
        lg: 'h-10 px-4 text-body',
        icon: 'size-8 p-0',
        'icon-sm': 'size-7 p-0',
      },
    },
    compoundVariants: [{ variant: 'link', className: 'h-auto px-0' }],
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  /** Render the child element (e.g. a link) with button styles. */
  asChild?: boolean;
  /** Replaces the leading icon with a spinner, keeps label and width, sets aria-busy. */
  loading?: boolean;
  /** Leading icon. */
  icon?: ReactNode;
  /** Shortcut hint shown on the right (primary buttons). */
  shortcut?: string;
  /** Briefly swaps the icon for a check (copy actions); toggle by changing the value. */
  successFlash?: number;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    className,
    variant,
    size,
    asChild,
    loading = false,
    icon,
    shortcut,
    successFlash,
    children,
    disabled,
    type,
    ...props
  },
  ref,
) {
  const [flash, setFlash] = useState(false);
  useEffect(() => {
    if (!successFlash) return;
    setFlash(true);
    const t = setTimeout(() => setFlash(false), 1200);
    return () => clearTimeout(t);
  }, [successFlash]);

  const classes = cn(buttonVariants({ variant, size }), className);
  if (asChild) {
    return (
      <Slot.Root ref={ref} className={classes} {...props}>
        {children}
      </Slot.Root>
    );
  }
  const leading = loading ? <Spinner className="size-3.5" /> : flash ? <Check aria-hidden /> : icon;
  return (
    <button
      ref={ref}
      type={type ?? 'button'}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {leading}
      {children}
      {shortcut ? (
        <Kbd
          className={cn(
            'ml-1',
            variant === 'primary' && 'border-transparent bg-white/15 text-on-accent',
          )}
        >
          {shortcut}
        </Kbd>
      ) : null}
    </button>
  );
});
