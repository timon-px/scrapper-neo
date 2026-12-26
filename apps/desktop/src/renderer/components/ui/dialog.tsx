import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Dialog as D } from 'radix-ui';
import { useRef, type ReactNode } from 'react';
import { cn } from '../../lib/utils';
import { IconButton } from './icon-button';
import { useLayerState } from './layer';

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  /** 480 (confirm), 560 (first-run notice) or 640 (form) px. */
  size?: 'confirm' | 'notice' | 'form';
  /** Blocking dialogs cannot be dismissed with Esc, the overlay or a close button. */
  blocking?: boolean;
  className?: string;
  /** Element to focus first (the least destructive action). */
  initialFocus?: React.RefObject<HTMLElement | null>;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const WIDTH = { confirm: 'max-w-[480px]', notice: 'max-w-[560px]', form: 'max-w-[640px]' };

export const overlayClass =
  'fixed inset-0 z-40 bg-overlay backdrop-blur-[4px] data-[state=open]:animate-fade-in data-[state=closed]:animate-fade-out';

/** Centred dialog: radius-lg, shadow-3, focus trapped, Esc closes (PART 9 §4). */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  size = 'confirm',
  blocking = false,
  className,
  initialFocus,
}: DialogProps) {
  const { t } = useTranslation();
  useLayerState(open);
  const contentRef = useRef<HTMLDivElement>(null);
  const prevent = (e: Event) => e.preventDefault();
  /**
   * Initial focus: `initialFocus`, else Radix's first focusable element. When the only one is the
   * Close button, the dialog itself takes focus instead: focusing Close would open its tooltip,
   * and the first Esc would then close the tooltip rather than the dialog.
   */
  const onOpenAutoFocus = (e: Event) => {
    if (initialFocus) {
      e.preventDefault();
      initialFocus.current?.focus();
      return;
    }
    const content = contentRef.current;
    const focusable = content?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [];
    if ([...focusable].every((el) => el.hasAttribute('data-dialog-close'))) {
      e.preventDefault();
      content?.focus();
    }
  };
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className={overlayClass} />
        <D.Content
          onEscapeKeyDown={blocking ? prevent : undefined}
          onPointerDownOutside={blocking ? prevent : undefined}
          onInteractOutside={blocking ? prevent : undefined}
          ref={contentRef}
          onOpenAutoFocus={onOpenAutoFocus}
          className={cn(
            'fixed top-1/2 left-1/2 z-50 flex max-h-[85vh] w-[calc(100vw-48px)] -translate-x-1/2 -translate-y-1/2 flex-col',
            'rounded-lg border border-border bg-surface shadow-e3',
            'data-[state=open]:animate-dialog-in data-[state=closed]:animate-dialog-out',
            WIDTH[size],
            className,
          )}
        >
          <div className={cn('px-5 pt-5', !blocking && 'pr-12')}>
            <div className="min-w-0">
              <D.Title className="text-title text-fg">{title}</D.Title>
              {description ? (
                <D.Description className="mt-1 text-body text-muted">{description}</D.Description>
              ) : (
                <D.Description className="sr-only">
                  {typeof title === 'string' ? title : ''}
                </D.Description>
              )}
            </div>
          </div>
          {children ? (
            <div className="min-h-0 overflow-y-auto px-5 pt-4 pb-1">{children}</div>
          ) : null}
          {footer ? (
            <div className="flex justify-end gap-2 px-5 pt-5 pb-5">{footer}</div>
          ) : (
            <div className="pb-5" />
          )}
          {/* Last in tab order so initial focus lands on the content, not on a tooltip trigger. */}
          {!blocking ? (
            <D.Close asChild>
              <IconButton
                label={t('common.close')}
                icon={<X />}
                size="sm"
                className="absolute top-4 right-4"
                data-dialog-close=""
              />
            </D.Close>
          ) : null}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

export const DialogClose = D.Close;
