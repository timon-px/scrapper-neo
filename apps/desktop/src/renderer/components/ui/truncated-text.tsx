import { useLayoutEffect, useRef, useState, type ElementType, type ReactNode } from 'react';
import { cn } from '../../lib/utils';
import { Tooltip } from './tooltip';

type TruncatedTextProps = {
  children: ReactNode;
  /** The tooltip, when it should differ from the text (defaults to the text). */
  tooltip?: ReactNode;
  /**
   * Open the tooltip on hover even when the text fits. Only for a tooltip that adds to the text,
   * such as the full path behind a file name; a tooltip that repeats the text stays for cut-off text.
   */
  always?: boolean;
  className?: string;
  /** The element or component to render (a span by default; a heading, a router Link, …). */
  as?: ElementType;
  side?: 'top' | 'right' | 'bottom' | 'left';
} & Record<string, unknown>;

/** Controls that take the keyboard focus themselves (a tab panel does too, but only holds content). */
const FOCUSABLE =
  'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"], [role="tabpanel"]), [role="button"], [role="link"]';

/** One ResizeObserver for every instance: a table page can hold thousands of them. */
const onResize = new WeakMap<Element, () => void>();
let sizes: ResizeObserver | null = null;
function watchSize(el: Element, callback: () => void): () => void {
  sizes ??= new ResizeObserver((entries) => {
    for (const entry of entries) onResize.get(entry.target)?.();
  });
  onResize.set(el, callback);
  sizes.observe(el);
  return () => {
    sizes?.unobserve(el);
    onResize.delete(el);
  };
}

/**
 * One line of text that ends in "…" when it doesn't fit, with the full text in a tooltip.
 * The tooltip only exists while the text is actually cut off (or with `always`), so text that fits
 * never repeats itself on hover, and a long table stays cheap. The whole text stays in the DOM,
 * so screen readers and copy get all of it. Keyboard users see it too: cut-off text can take the
 * focus, and inside a button or link it opens when that control gets the keyboard focus.
 */
export function TruncatedText({
  children,
  tooltip,
  always = false,
  className,
  as: Tag = 'span',
  side,
  ...rest
}: TruncatedTextProps) {
  const ref = useRef<HTMLElement>(null);
  /** The tooltip's trigger inside the element, while there is a tooltip. */
  const inner = useRef<HTMLSpanElement>(null);
  const [cut, setCut] = useState(false);
  /** The control around the text (or the text itself, when it is a link), if any. */
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [focused, setFocused] = useState(false);
  const cutOff = () => {
    // With a tooltip, the inner trigger is the box that cuts the text off.
    const el = inner.current ?? ref.current;
    return el !== null && el.scrollWidth > el.clientWidth + 1;
  };

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Measured now, when the box resizes and when the text (or the trigger inside) changes.
    const measure = () => setCut(cutOff());
    measure();
    const stop = watchSize(el, measure);
    const mo = new MutationObserver(measure);
    mo.observe(el, { characterData: true, childList: true, subtree: true });
    const control = el.closest<HTMLElement>(FOCUSABLE);
    setHost(control);
    // The control around the text, or the text itself once it is a tab stop.
    const target = control ?? el;
    const onFocus = () => setFocused(target.matches(':focus-visible'));
    const onBlur = () => setFocused(false);
    target.addEventListener('focus', onFocus);
    target.addEventListener('blur', onBlur);
    return () => {
      stop();
      mo.disconnect();
      target.removeEventListener('focus', onFocus);
      target.removeEventListener('blur', onBlur);
    };
    // Mount only: the observers keep the measurement current.
  }, []);

  // Plain text that is cut off becomes a tab stop, so the focus can open its tooltip.
  const tabbable = cut && host === null;
  return (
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
      {cut || always ? (
        <Tooltip
          content={tooltip ?? children}
          side={side}
          shouldOpen={always ? undefined : cutOff}
          forceOpen={focused}
        >
          {/* The element itself never remounts: only this trigger comes and goes inside it. */}
          <span ref={inner} className="inline-block max-w-full truncate align-top">
            {children}
          </span>
        </Tooltip>
      ) : (
        children
      )}
    </Tag>
  );
}
