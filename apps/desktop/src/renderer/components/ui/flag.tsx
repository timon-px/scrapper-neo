import { CircleOff, Globe } from 'lucide-react';
import { currentLanguage } from '../../lib/i18n';
import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';

// flag-icons (MIT): one 4:3 SVG per ISO 3166-1 code. Only the files' URLs are bundled here; an
// image loads when a flag is shown.
const FILES = import.meta.glob<string>('../../../../node_modules/flag-icons/flags/4x3/*.svg', {
  eager: true,
  query: '?url',
  import: 'default',
});
const BY_CODE = new Map(
  Object.entries(FILES).map(([path, url]) => [
    path.slice(path.lastIndexOf('/') + 1, -'.svg'.length).toUpperCase(),
    url,
  ]),
);

const names = new Map<string, Intl.DisplayNames>();

/** "Germany" for "DE" (in the interface language); the code when the runtime has no name. */
export function countryName(code: string, locale: string = currentLanguage()): string {
  try {
    let display = names.get(locale);
    if (!display)
      names.set(locale, (display = new Intl.DisplayNames([locale], { type: 'region' })));
    return display.of(code) ?? code;
  } catch {
    return code;
  }
}

/**
 * The icon of a proxy option in a select: its flag, a globe while its exit is unknown, or a
 * crossed circle for "No proxy". Every option gets one, so the labels line up.
 */
export function proxyOptionIcon(country: string | null | undefined): ReactNode {
  if (country === null) return <CircleOff aria-hidden className="size-4 shrink-0 text-muted" />;
  if (!country) return <Globe aria-hidden className="size-4 shrink-0 text-muted" />;
  return <Flag country={country} />;
}

/**
 * A country flag, 4:3 with a hairline edge so white flags show on white. Decorative unless
 * `label`: say the country in text next to it.
 */
export function Flag({
  country,
  label = false,
  className,
}: {
  country: string;
  label?: boolean;
  className?: string;
}) {
  const url = BY_CODE.get(country.toUpperCase());
  const size = 'h-3 w-4 shrink-0';
  if (!url) return <Globe aria-hidden className={cn(size, 'text-muted', className)} />;
  return (
    <img
      src={url}
      alt={label ? countryName(country) : ''}
      data-country={country.toUpperCase()}
      draggable={false}
      className={cn(
        size,
        'rounded-[2px] object-cover shadow-[0_0_0_1px_rgb(0_0_0/0.12)] dark:shadow-[0_0_0_1px_rgb(255_255_255/0.14)]',
        className,
      )}
    />
  );
}
