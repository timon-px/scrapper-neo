import { Tooltip as T } from 'radix-ui';
import type { ReactNode } from 'react';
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
}

/** Inverted colours, 12 px text, max width 280. */
export function Tooltip({ content, children, side = 'top' }: TooltipProps) {
  const layer = useLayer();
  return (
    <T.Root onOpenChange={layer}>
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal>
        <T.Content
          side={side}
          sideOffset={6}
          className={cn(
            'z-50 max-w-[280px] rounded-sm bg-fg px-2 py-1 text-caption font-normal text-bg shadow-e2',
            'data-[state=delayed-open]:animate-pop-in data-[state=closed]:animate-pop-out',
          )}
        >
          {content}
        </T.Content>
      </T.Portal>
    </T.Root>
  );
}
