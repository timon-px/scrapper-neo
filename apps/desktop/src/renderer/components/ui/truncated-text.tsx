import { useLayoutEffect, useRef, useState, type ElementType, type ReactNode } from 'react';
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

/** Elements that take the keyboard focus themselves. */
const FOCUSABLE =
  'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"]), [role="button"], [role="link"]';

/**
 * One line of text that ends in "…" when it doesn't fit, with the full text in a tooltip.
 * The tooltip only opens while the text is actually cut off; the whole text stays in the DOM,
 * so screen readers and copy get all of it. Keyboard users see it too: cut-off text can take
 * the focus, and inside a button or link it opens when that control gets the keyboard focus.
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
  const [cut, setCut] = useState(false);
  /** The control around the text (or the text itself, when it is a link), if any. */
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [hostFocused, setHostFocused] = useState(false);
  const cutOff = () => {
    const el = ref.current;
    return el !== null && el.scrollWidth > el.clientWidth + 1;
  };

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Measured when the box resizes (also once at the start) and when the text changes.
    const measure = () => setCut(cutOff());
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const mo = new MutationObserver(measure);
    mo.observe(el, { characterData: true, childList: true, subtree: true });
    const control = el.closest<HTMLElement>(FOCUSABLE);
    setHost(control);
    const around = control && control !== el ? control : null;
    const onFocus = () => setHostFocused(around?.matches(':focus-visible') ?? false);
    const onBlur = () => setHostFocused(false);
    around?.addEventListener('focus', onFocus);
    around?.addEventListener('blur', onBlur);
    return () => {
      ro.disconnect();
      mo.disconnect();
      around?.removeEventListener('focus', onFocus);
      around?.removeEventListener('blur', onBlur);
    };
  }, []);

  // Plain text that is cut off becomes a tab stop, so the focus can open its tooltip.
  const tabbable = cut && host === null;
  return (
    <Tooltip
      content={tooltip ?? children}
      side={side}
      shouldOpen={cutOff}
      forceOpen={cut && hostFocused}
    >
      <Tag
        ref={ref}
        className={cn(
          'truncate',
          tabbable && 'rounded-xs focus-visible:outline-2 focus-visible:outline-accent',
          className,
        )}
        {...(tabbable ? { tabIndex: 0 } : {})}
        {...rest}
      >
        {children}
      </Tag>
    </Tooltip>
  );
}
