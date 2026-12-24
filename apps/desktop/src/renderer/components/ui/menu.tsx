import { Check } from 'lucide-react';
import { DropdownMenu as M, Popover as P } from 'radix-ui';
import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';
import { Kbd } from './kbd';
import { useLayer, useLayerState } from './layer';

const panel =
  'z-50 min-w-44 rounded-md border border-border bg-surface p-1 shadow-e2 data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out';

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  shortcut?: string;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
  /** Renders a checkbox item (`menuitemcheckbox`) with a check mark when true. */
  checked?: boolean;
  /** With `checked`: one of a single choice (`menuitemradio`), such as a page or a filter. */
  radio?: boolean;
  /** Keeps the menu open after selecting (multi-select filters). */
  keepOpen?: boolean;
}

const itemClass = (danger?: boolean) =>
  cn(
    'flex h-8 items-center gap-2 rounded-md px-2 text-body outline-none [&_svg]:size-4',
    'data-[highlighted]:bg-surface-2 data-[disabled]:opacity-40',
    danger ? 'text-danger' : 'text-fg',
  );

/** Dropdown menu: shadow-2, radius-md, 4 px padding, 32 px items. */
export function DropdownMenu({
  trigger,
  items,
  align = 'end',
}: {
  trigger: ReactNode;
  items: ReadonlyArray<MenuItem | 'separator'>;
  align?: 'start' | 'end';
}) {
  const layer = useLayer();
  return (
    <M.Root onOpenChange={layer}>
      <M.Trigger asChild>{trigger}</M.Trigger>
      <M.Portal>
        <M.Content align={align} sideOffset={4} className={panel}>
          {items.map((item, i) =>
            item === 'separator' ? (
              <M.Separator key={`sep-${i}`} className="my-1 h-px bg-border" />
            ) : item.checked !== undefined ? (
              <M.CheckboxItem
                key={item.label}
                checked={item.checked}
                disabled={item.disabled}
                {...(item.radio ? { role: 'menuitemradio' } : {})}
                onSelect={(e) => {
                  if (item.keepOpen) e.preventDefault();
                  item.onSelect();
                }}
                className={itemClass(item.danger)}
              >
                <span className="flex size-4 items-center justify-center">
                  <M.ItemIndicator>
                    <Check aria-hidden />
                  </M.ItemIndicator>
                </span>
                <span className="flex-1">{item.label}</span>
              </M.CheckboxItem>
            ) : (
              <M.Item
                key={item.label}
                disabled={item.disabled}
                onSelect={item.onSelect}
                className={itemClass(item.danger)}
              >
                {item.icon}
                <span className="flex-1">{item.label}</span>
                {item.shortcut ? <Kbd>{item.shortcut}</Kbd> : null}
              </M.Item>
            ),
          )}
        </M.Content>
      </M.Portal>
    </M.Root>
  );
}

/** Popover panel (activity list, filter chips). */
export function Popover({
  trigger,
  children,
  open,
  onOpenChange,
  side = 'bottom',
  align = 'start',
  className,
  label,
}: {
  trigger: ReactNode;
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  className?: string;
  label: string;
}) {
  const layer = useLayer();
  useLayerState(open ?? false);
  return (
    <P.Root
      {...(open !== undefined ? { open } : {})}
      onOpenChange={(next) => {
        if (open === undefined) layer(next);
        onOpenChange?.(next);
      }}
    >
      <P.Trigger asChild>{trigger}</P.Trigger>
      <P.Portal>
        <P.Content
          side={side}
          align={align}
          sideOffset={6}
          aria-label={label}
          className={cn(panel, 'p-2', className)}
        >
          {children}
        </P.Content>
      </P.Portal>
    </P.Root>
  );
}
