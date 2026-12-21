import { X } from 'lucide-react';
import { Dialog as D } from 'radix-ui';
import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';
import { overlayClass } from './dialog';
import { IconButton } from './icon-button';

export interface DrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}

/** Right-side drawer, 480 px, sliding in from the right (preset and filter rule editing). */
export function Drawer({ open, onOpenChange, title, description, children, footer }: DrawerProps) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className={overlayClass} />
        <D.Content
          className={cn(
            'fixed inset-y-0 right-0 z-50 flex w-[480px] max-w-[calc(100vw-48px)] flex-col border-l border-border bg-surface shadow-e3',
            'data-[state=open]:animate-drawer-in data-[state=closed]:animate-drawer-out',
          )}
        >
          <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
            <div className="min-w-0">
              <D.Title className="text-title text-fg">{title}</D.Title>
              <D.Description className={description ? 'text-small text-muted' : 'sr-only'}>
                {description ?? (typeof title === 'string' ? title : '')}
              </D.Description>
            </div>
            <D.Close asChild>
              <IconButton label="Close" icon={<X />} size="sm" />
            </D.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer ? (
            <div className="flex justify-end gap-2 border-t border-border px-5 py-3">{footer}</div>
          ) : null}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
