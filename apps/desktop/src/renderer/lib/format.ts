// Numbers, sizes, durations and dates in the interface language: digits and separators from
// `Intl`, unit labels and relative phrases from the catalogs (docs/I18N.md).
import { currentLanguage, i18n } from './i18n';

const UNITS = ['bytes', 'kilobytes', 'megabytes', 'gigabytes', 'terabytes'] as const;

const number = (value: number, locale: string, digits = 0) =>
  value.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** PART 9 §7: binary units with one decimal place (bytes stay whole). */
export function formatBytes(bytes: number, locale: string = currentLanguage()): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  return i18n.t(`format.${UNITS[unit]!}`, { value: number(value, locale, unit === 0 ? 0 : 1) });
}

export function formatNumber(n: number, locale: string = currentLanguage()): string {
  return n.toLocaleString(locale);
}

/** 0.42 → "42%" (the language's percent style). */
export function formatPercent(ratio: number, locale: string = currentLanguage()): string {
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(
    ratio,
  );
}

/** "1.2 s", "2 min 5 s". */
export function formatDuration(ms: number, locale: string = currentLanguage()): string {
  if (ms < 1000)
    return i18n.t('format.milliseconds', { value: number(Math.max(0, Math.round(ms)), locale) });
  const s = ms / 1000;
  if (s < 60) return i18n.t('format.seconds', { value: number(s, locale, 1) });
  const m = Math.floor(s / 60);
  return i18n.t('format.minutesSeconds', {
    minutes: number(m, locale),
    seconds: number(Math.round(s - m * 60), locale),
  });
}

/** Middle truncation for paths: `C:\Users\…\index.html`. Keeps the last segment whole. */
export function truncateMiddle(path: string, max = 48): string {
  if (path.length <= max) return path;
  const sep = path.includes('\\') && !path.includes('/') ? '\\' : '/';
  const parts = path.split(sep);
  const last = parts.pop() ?? '';
  if (last.length + 2 >= max) return `…${last.slice(-(max - 1))}`;
  let head = '';
  for (const part of parts) {
    const next = head ? `${head}${sep}${part}` : part;
    if (next.length + last.length + 3 > max) break;
    head = next;
  }
  return `${head}${sep}…${sep}${last}`;
}

/** Relative time for lists ("just now", "5 min ago", "Yesterday", date). */
export function formatRelative(
  ts: number,
  now = Date.now(),
  locale: string = currentLanguage(),
): string {
  const diff = now - ts;
  if (diff < 45_000) return i18n.t('format.justNow');
  if (diff < 3_600_000) return i18n.t('format.minutesAgo', { count: Math.round(diff / 60_000) });
  if (diff < 86_400_000) return i18n.t('format.hoursAgo', { count: Math.round(diff / 3_600_000) });
  if (diff < 2 * 86_400_000) return i18n.t('format.yesterday');
  // The year only when it isn't this year: "Dec 24", "Dec 24, 2025" (the full date is in a tooltip).
  const date = new Date(ts);
  return date.toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    ...(date.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }),
  });
}

/** Date and time, or the time alone, in the interface language. */
export function formatDateTime(ts: number, locale: string = currentLanguage()): string {
  return new Date(ts).toLocaleString(locale);
}

export function formatTime(ts: number, locale: string = currentLanguage()): string {
  return new Date(ts).toLocaleTimeString(locale);
}
