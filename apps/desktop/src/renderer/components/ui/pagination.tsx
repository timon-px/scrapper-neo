import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatNumber } from '../../lib/format';
import { cn } from '../../lib/utils';
import { IconButton } from './icon-button';
import { Select } from './select';

export const PAGE_SIZES = [10, 25, 50] as const;
export type PageSize = (typeof PAGE_SIZES)[number];

/** How many pages `total` items fill (at least one, so an empty list still has page 1). */
export function pageCount(total: number, size: number): number {
  return Math.max(1, Math.ceil(total / size));
}

/** The page that holds item `index` (0-based); pages count from 1. */
export function pageOf(index: number, size: number): number {
  return Math.floor(Math.max(0, index) / size) + 1;
}

/**
 * Page buttons to show: always the first and last, the current one with a neighbour on each side,
 * and a gap for each run that is left out; at most 7 entries, so the bar never changes width
 * much. 1 2 3 4 5 · 1 … 4 5 6 … 20 · 1 … 16 17 18 19 20.
 */
export function pageItems(current: number, count: number): Array<number | 'gap'> {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i + 1);
  if (current <= 4) return [1, 2, 3, 4, 5, 'gap', count];
  if (current >= count - 3) return [1, 'gap', count - 4, count - 3, count - 2, count - 1, count];
  return [1, 'gap', current - 1, current, current + 1, 'gap', count];
}

/**
 * Below a paged list: "11–20 of 57", the page size, previous / next and the page numbers. `page`
 * is expected in range (see `pageCount`); the caller clamps it when the list shrinks.
 */
export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  label,
  sizeLabel,
}: {
  page: number;
  pageSize: PageSize;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: PageSize) => void;
  /** The navigation landmark's name, e.g. "Saved proxies pages". */
  label: string;
  /** The size picker's name, e.g. "Proxies per page". */
  sizeLabel: string;
}) {
  const { t } = useTranslation();
  const count = pageCount(total, pageSize);
  const first = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = Math.min(total, page * pageSize);
  return (
    <nav aria-label={label} className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3 text-small text-muted">
        <span aria-live="polite" className="tabular-nums">
          {t('pagination.range', {
            first: formatNumber(first),
            last: formatNumber(last),
            total: formatNumber(total),
          })}
        </span>
        <Select
          aria-label={sizeLabel}
          className="h-7 w-[132px]"
          value={String(pageSize)}
          onValueChange={(v) => onPageSizeChange(Number(v) as PageSize)}
          options={PAGE_SIZES.map((s) => ({
            value: String(s),
            label: t('pagination.perPage', { count: s }),
          }))}
        />
      </div>
      <div className="flex items-center gap-1">
        <IconButton
          label={t('pagination.previous')}
          icon={<ChevronLeft className="rtl:-scale-x-100" />}
          size="sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        />
        {pageItems(page, count).map((p, i) =>
          p === 'gap' ? (
            <span key={`gap-${i}`} aria-hidden className="w-7 text-center text-small text-subtle">
              …
            </span>
          ) : (
            <button
              key={p}
              type="button"
              aria-label={t('pagination.page', { page: p })}
              aria-current={p === page ? 'page' : undefined}
              onClick={() => onPageChange(p)}
              className={cn(
                'h-7 min-w-7 rounded-md px-1.5 text-small tabular-nums transition-colors',
                p === page
                  ? 'bg-accent-soft font-semibold text-accent'
                  : 'text-muted hover:bg-surface-2 hover:text-fg',
              )}
            >
              {p}
            </button>
          ),
        )}
        <IconButton
          label={t('pagination.next')}
          icon={<ChevronRight className="rtl:-scale-x-100" />}
          size="sm"
          disabled={page >= count}
          onClick={() => onPageChange(page + 1)}
        />
      </div>
    </nav>
  );
}
