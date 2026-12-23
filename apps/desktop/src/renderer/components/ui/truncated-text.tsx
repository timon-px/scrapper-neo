import { useRef, type ElementType, type ReactNode } from 'react';
import { cn } from '../../lib/utils';
import { Tooltip } from './tooltip';

type TruncatedTextProps = {
  children: ReactNode;
  /** The tooltip, when it should differ from the text (defaults to the text). */
  tooltip?: ReactNode;
  className?: string;
  /** The element or component to render (a span by default; a heading, a router Link, …). */
  as?: ElementType;
  side?: 'top' | 'right' | 'bottom' | 'left';
} & Record<string, unknown>;

/**
 * One line of text that ends in "…" when it doesn't fit, with the full text in a tooltip.
 * The tooltip only opens while the text is actually cut off; the whole text stays in the DOM,
 * so screen readers and copy get all of it.
 */
export function TruncatedText({
  children,
  tooltip,
  className,
  as: Tag = 'span',
  side,
  ...rest
}: TruncatedTextProps) {
  const ref = useRef<HTMLElement>(null);
  const cutOff = () => {
    const el = ref.current;
    return el !== null && el.scrollWidth > el.clientWidth + 1;
  };
  return (
    <Tooltip content={tooltip ?? children} side={side} shouldOpen={cutOff}>
      <Tag ref={ref} className={cn('truncate', className)} {...rest}>
        {children}
      </Tag>
    </Tooltip>
  );
}
