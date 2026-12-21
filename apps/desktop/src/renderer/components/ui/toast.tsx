import { CircleAlert, CircleCheck, CircleX, Info } from 'lucide-react';
import { toast as sonner, Toaster as SonnerToaster } from 'sonner';

/** Bottom-right, max 3 visible, 16 px gap (PART 9 §4 Toast). */
export function Toaster({ theme }: { theme: 'light' | 'dark' }) {
  return (
    <SonnerToaster
      theme={theme}
      position="bottom-right"
      visibleToasts={3}
      gap={16}
      offset={16}
      icons={{
        success: <CircleCheck className="size-4 text-success" aria-hidden />,
        warning: <CircleAlert className="size-4 text-warning" aria-hidden />,
        error: <CircleX className="size-4 text-danger" aria-hidden />,
        info: <Info className="size-4 text-info" aria-hidden />,
      }}
      toastOptions={{
        unstyled: false,
        classNames: {
          toast:
            '!rounded-lg !border !border-border !bg-surface !text-fg !shadow-e2 !font-sans !text-body !gap-2',
          title: '!font-medium',
          description: '!text-small !text-muted',
          actionButton:
            '!bg-accent !text-on-accent !rounded-md !h-7 !px-2.5 !text-small !font-medium',
          cancelButton: '!bg-surface-2 !text-fg !rounded-md !h-7 !px-2.5 !text-small !font-medium',
        },
      }}
    />
  );
}

interface ToastAction {
  label: string;
  onClick: () => void;
}

interface ToastOptions {
  description?: string;
  /** Up to two actions. */
  action?: ToastAction;
  secondary?: ToastAction;
  id?: string | number;
}

const opts = (o: ToastOptions = {}, duration: number) => ({
  ...(o.description ? { description: o.description } : {}),
  ...(o.id !== undefined ? { id: o.id } : {}),
  ...(o.action ? { action: { label: o.action.label, onClick: o.action.onClick } } : {}),
  ...(o.secondary ? { cancel: { label: o.secondary.label, onClick: o.secondary.onClick } } : {}),
  duration,
});

/** Success toasts stay 6 s; errors stay until dismissed; hover pauses the timer (Sonner). */
export const notify = {
  success: (title: string, o?: ToastOptions) => sonner.success(title, opts(o, 6000)),
  info: (title: string, o?: ToastOptions) => sonner.info(title, opts(o, 6000)),
  warning: (title: string, o?: ToastOptions) => sonner.warning(title, opts(o, 8000)),
  error: (title: string, o?: ToastOptions) =>
    sonner.error(title, { ...opts(o, Number.POSITIVE_INFINITY), closeButton: true }),
  dismiss: (id?: string | number) => sonner.dismiss(id),
};
