import { forwardRef, type ReactNode } from 'react';
import { Button, type ButtonProps } from './button';
import { Tooltip } from './tooltip';

export interface IconButtonProps extends Omit<ButtonProps, 'children' | 'icon' | 'size'> {
  /** Required: used as the aria-label and the tooltip. */
  label: string;
  icon: ReactNode;
  size?: 'sm' | 'md';
  tooltipSide?: 'top' | 'right' | 'bottom' | 'left';
  /** Extra tooltip text such as a shortcut. */
  hint?: ReactNode;
}

/** 28 or 32 px square, ghost by default, tooltip required. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, icon, size = 'md', variant = 'ghost', tooltipSide, hint, loading, ...props },
  ref,
) {
  return (
    <Tooltip
      side={tooltipSide}
      content={
        hint ? (
          <span className="flex items-center gap-2">
            {label}
            {hint}
          </span>
        ) : (
          label
        )
      }
    >
      <Button
        ref={ref}
        aria-label={label}
        variant={variant}
        size={size === 'sm' ? 'icon-sm' : 'icon'}
        loading={loading}
        {...props}
      >
        {/* While loading, the button's spinner takes the icon's place. */}
        {loading ? null : icon}
      </Button>
    </Tooltip>
  );
});
