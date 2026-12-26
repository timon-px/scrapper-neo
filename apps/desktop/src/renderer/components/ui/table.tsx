import { ArrowDown, ArrowUp } from 'lucide-react';
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactNode,
  type TdHTMLAttributes,
  type ThHTMLAttributes,
} from 'react';
import { truncateMiddle } from '../../lib/format';
import { cn } from '../../lib/utils';
import { Tooltip } from './tooltip';
import { TruncatedText } from './truncated-text';

/** Compact table: 36 px rows, 32 px sticky header on surface-2 (PART 9 §4 Table). */
export function Table({ className, ...props }: HTMLAttributes<HTMLTableElement>) {
  return <table className={cn('w-full border-collapse text-body', className)} {...props} />;
}

export function THead(props: HTMLAttributes<HTMLTableSectionElement>) {
  return <thead className="sticky top-0 z-10 bg-surface-2" {...props} />;
}

export function TBody(props: HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody {...props} />;
}

/** One IntersectionObserver for every row; each row is told once, when it comes near the view. */
const onNear = new WeakMap<Element, () => void>();
let views: IntersectionObserver | null = null;
function watchNear(el: Element, callback: () => void): () => void {
  views ??= new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue;
        views?.unobserve(target);
        onNear.get(target)?.();
      }
    },
    // Ahead of the view inside a scrolling table too, so Tab finds the next cut-off cell ready.
    { rootMargin: '200px', scrollMargin: '200px' } as IntersectionObserverInit,
  );
  onNear.set(el, callback);
  views.observe(el);
  return () => {
    views?.unobserve(el);
    onNear.delete(el);
  };
}

/** Whether the cell's row is, or has been, near the view (always true outside a `Tr`). */
const RowNear = createContext(true);

/**
 * A row. Its plain-text cells get their tooltips once it comes near the view: measuring every cell
 * of a 200-row table at once froze the window for 140 ms.
 */
export function Tr({
  className,
  selected,
  interactive,
  ...props
}: HTMLAttributes<HTMLTableRowElement> & { selected?: boolean; interactive?: boolean }) {
  const ref = useRef<HTMLTableRowElement>(null);
  const [near, setNear] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (!near && ref.current) return watchNear(ref.current, () => setNear(true));
  }, [near]);
  return (
    <RowNear value={near}>
      <tr
        ref={ref}
        aria-selected={selected}
        className={cn(
          'h-9 border-b border-border',
          interactive && 'cursor-pointer hover:bg-surface-2',
          selected && 'bg-accent-soft hover:bg-accent-soft',
          className,
        )}
        {...props}
      />
    </RowNear>
  );
}

export function Th({
  className,
  sort,
  onSort,
  children,
  ...props
}: ThHTMLAttributes<HTMLTableCellElement> & {
  sort?: 'ascending' | 'descending' | 'none';
  onSort?: () => void;
}) {
  return (
    <th
      aria-sort={sort}
      className={cn('h-8 px-3 text-left text-caption font-medium text-muted', className)}
      {...props}
    >
      {onSort ? (
        <button
          type="button"
          onClick={onSort}
          className="inline-flex items-center gap-1 rounded-sm hover:text-fg"
        >
          {children}
          {sort === 'ascending' ? <ArrowUp className="size-3" aria-hidden /> : null}
          {sort === 'descending' ? <ArrowDown className="size-3" aria-hidden /> : null}
        </button>
      ) : (
        children
      )}
    </th>
  );
}

/**
 * One line per cell, cut off with "…" when it doesn't fit. Plain text (a string or a number) gets the
 * full text in a tooltip while it is cut off; richer content brings its own (`TruncatedText`, `PathText`).
 */
export function Td({ className, children, ...props }: TdHTMLAttributes<HTMLTableCellElement>) {
  const near = useContext(RowNear);
  const text = near && (typeof children === 'string' || typeof children === 'number');
  return (
    <td className={cn('max-w-0 truncate px-3 text-fg', className)} {...props}>
      {text ? <TruncatedText className="block">{children}</TruncatedText> : children}
    </td>
  );
}

/**
 * A middle-truncated monospace path (the start and the last folder stay visible). When the room is
 * narrower still, it also ends in "…"; the full path is in a tooltip whenever any of it is hidden.
 */
export function PathText({
  path,
  max = 48,
  className,
}: {
  path: string;
  max?: number;
  className?: string;
}): ReactNode {
  const short = truncateMiddle(path, max);
  const ref = useRef<HTMLSpanElement>(null);
  const hidden = () =>
    short !== path ||
    (ref.current !== null && ref.current.scrollWidth > ref.current.clientWidth + 1);
  return (
    <Tooltip content={<span className="break-all">{path}</span>} shouldOpen={hidden}>
      <span
        ref={ref}
        data-selectable
        className={cn(
          'inline-block max-w-full truncate align-bottom font-mono text-code',
          className,
        )}
      >
        {short}
      </span>
    </Tooltip>
  );
}
