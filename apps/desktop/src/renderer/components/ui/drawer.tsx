import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Dialog as D } from 'radix-ui';
import { useRef, type ReactNode } from 'react';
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
  const { t } = useTranslation();
  const contentRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  /**
   * Initial focus: the first field of the body, else the drawer itself (a read-only view). Never
   * the header's Close button: its tooltip would open, and the first Esc would close only that.
   */
  const onOpenAutoFocus = (e: Event) => {
    e.preventDefault();
    const first = bodyRef.current?.querySelector<HTMLElement>(
      'input:not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    (first ?? contentRef.current)?.focus();
  };
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        {/* The title strip stays clear: no dim or blur over the window's own frame. */}
        <D.Overlay
          className={overlayClass.replace(
            'inset-0',
            'inset-x-0 top-[var(--titlebar-height)] bottom-0',
          )}
        />
        <D.Content
          ref={contentRef}
          onOpenAutoFocus={onOpenAutoFocus}
          className={cn(
            // Below the title strip with the same 8 px gap as the window edges.
            'fixed top-[calc(var(--titlebar-height)+8px)] right-2 bottom-2 z-50 flex outline-none w-[480px] max-w-[calc(100vw-48px)] flex-col overflow-hidden rounded-lg border border-border bg-surface shadow-e3',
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
              <IconButton label={t('common.close')} icon={<X />} size="sm" />
            </D.Close>
          </div>
          <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            {children}
          </div>
          {footer ? (
            <div className="flex justify-end gap-2 border-t border-border px-5 py-3">{footer}</div>
          ) : null}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
