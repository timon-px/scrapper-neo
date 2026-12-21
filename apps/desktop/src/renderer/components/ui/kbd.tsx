import type { HTMLAttributes } from 'react';
import { cn, isMac } from '../../lib/utils';

/** Turns `Mod+Shift+U` into the platform form (⌘⇧U on macOS, Ctrl+Shift+U elsewhere). */
export function formatShortcut(shortcut: string): string {
  if (!isMac()) return shortcut.replace(/\bMod\b/g, 'Ctrl');
  return shortcut
    .replace(/\bMod\b/g, '⌘')
    .replace(/\bShift\b/g, '⇧')
    .replace(/\bAlt\b/g, '⌥')
    .replace(/\+/g, '');
}

/** Mono caption on surface-2 with a border (PART 9 §4). */
export function Kbd({ className, children, ...props }: HTMLAttributes<HTMLElement>) {
  return (
    <kbd
      className={cn(
        'inline-flex h-5 min-w-5 items-center justify-center rounded-sm border border-border bg-surface-2 px-1',
        'font-mono text-[11px] leading-4 font-medium text-muted',
        className,
      )}
      {...props}
    >
      {typeof children === 'string' ? formatShortcut(children) : children}
    </kbd>
  );
}
