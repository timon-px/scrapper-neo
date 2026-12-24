import { Tooltip as T } from 'radix-ui';
import { useEffect, useState, type ReactNode } from 'react';
import { cn } from '../../lib/utils';
import { useLayer } from './layer';

/** 400 ms open delay, 0 close delay (PART 9 §4). Wrap the app once. */
export function TooltipProvider({ children }: { children: ReactNode }) {
  return (
    <T.Provider delayDuration={400} skipDelayDuration={0}>
      {children}
    </T.Provider>
  );
}

export interface TooltipProps {
  content: ReactNode;
  children: ReactNode;
  side?: 'top' | 'right' | 'bottom' | 'left';
  /** Asked each time the tooltip would open; false keeps it closed (truncated text). */
  shouldOpen?: () => boolean;
  /** Shown regardless of the pointer (truncated text inside a control with the keyboard focus). */
  forceOpen?: boolean;
}

/** Inverted colours, 12 px text, max width 280. */
export function Tooltip({ content, children, side = 'top', shouldOpen, forceOpen }: TooltipProps) {
  const layer = useLayer();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (forceOpen !== undefined) layer(forceOpen || open);
    // Only a change of forceOpen reports here; onOpenChange reports the rest.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [forceOpen]);
  return (
    <T.Root
      open={open || forceOpen === true}
      onOpenChange={(next) => {
        const allowed = next && (shouldOpen?.() ?? true);
        setOpen(allowed);
        layer(allowed);
      }}
    >
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal>
        <T.Content
          side={side}
          sideOffset={6}
          className={cn(
            // Long unbroken names (paths, file names) wrap instead of running out of the box.
            'z-50 max-w-[280px] rounded-sm bg-fg px-2 py-1 text-caption font-normal text-bg shadow-e2 wrap-anywhere',
            'data-[state=delayed-open]:animate-pop-in data-[state=closed]:animate-pop-out',
          )}
        >
          {content}
        </T.Content>
      </T.Portal>
    </T.Root>
  );
}
