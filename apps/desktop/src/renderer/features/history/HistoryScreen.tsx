import {
  hasJobFolder,
  type JobDTO,
  type JobStatus,
  type JobType,
  type ScrapeInput,
  type UniqueizeInput,
} from '@scrapper/contracts';
import { keepPreviousData, useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import {
  ChevronDown,
  FolderOpen,
  History as HistoryIcon,
  MoreHorizontal,
  RotateCcw,
  Search,
  SearchX,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { canPreview, openJobFolder, openPreview } from '../../app/events';
import { UsedProxyTag, useJobProxy } from '../proxies/UsedProxy';
import { StatusPill } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { Dialog } from '../../components/ui/dialog';
import { IconButton } from '../../components/ui/icon-button';
import { Input } from '../../components/ui/input';
import { DropdownMenu, type MenuItem } from '../../components/ui/menu';
import { EmptyState, Page, PageHeader, Skeleton } from '../../components/ui/misc';
import { Switch } from '../../components/ui/switch';
import { TBody, Td, Th, THead, Table, Tr } from '../../components/ui/table';
import { notify } from '../../components/ui/toast';
import { ApiError, call } from '../../lib/api';
import { formatDateTime, formatDuration, formatNumber, formatRelative } from '../../lib/format';
import { i18n } from '../../lib/i18n';
import { keys } from '../../lib/queries';
import { cn } from '../../lib/utils';
import { TruncatedText } from '../../components/ui/truncated-text';
import { useTranslation } from 'react-i18next';

export const PAGE_SIZE = 50;
const SEARCH_DEBOUNCE_MS = 250;

type DateRange = 'any' | 'today' | '7d' | '30d';

export interface HistoryFilters {
  q: string;
  type: JobType | null;
  status: JobStatus[];
  date: DateRange;
}

const EMPTY_FILTERS: HistoryFilters = { q: '', type: null, status: [], date: 'any' };

/** The status filter's choices; labels are `status.*`. */
const STATUS_OPTIONS: readonly JobStatus[] = [
  'succeeded',
  'partial',
  'failed',
  'cancelled',
  'running',
  'queued',
  'awaiting_capture',
];

const DATE_RANGES: readonly DateRange[] = ['any', 'today', '7d', '30d'];
const dateLabel = (d: DateRange) => i18n.t(`history.dates.${d}`);

const ACTIVE = new Set<JobStatus>(['queued', 'running', 'awaiting_capture']);

/** The `from` timestamp of a date filter. */
export function dateFrom(range: DateRange, now = new Date()): number | undefined {
  if (range === 'any') return undefined;
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (range === '7d') start.setDate(start.getDate() - 6);
  if (range === '30d') start.setDate(start.getDate() - 29);
  return start.getTime();
}

export function typeLabel(job: Pick<JobDTO, 'type' | 'mode'>): string {
  if (job.type === 'uniqueize') return i18n.t('nav.uniqueize');
  return job.mode === 'interactive'
    ? i18n.t('history.types.interactive')
    : i18n.t('history.types.static');
}

/** "3 pages · 142 assets · 2 failed" or "12 sites" (PART 9 §6.5). */
/** The Result column: what the job made, and below it what failed (if anything). */
export function resultText(job: JobDTO): { made: string; failed?: string } {
  const s = job.summary;
  if (!s) return { made: '—' };
  const failed = (n: number) =>
    n ? { failed: i18n.t('history.failed', { count: n, value: formatNumber(n) }) } : {};
  if (job.type === 'uniqueize') {
    const n = s.files ?? 0;
    return {
      made: i18n.t('history.sites', { count: n, value: formatNumber(n) }),
      ...failed(s.filesFailed ?? 0),
    };
  }
  const pages = s.pages ?? 0;
  const assets = s.assetsDownloaded ?? 0;
  return {
    made: [
      i18n.t('capture.pages', { count: pages, value: formatNumber(pages) }),
      i18n.t('capture.assets', { count: assets, value: formatNumber(assets) }),
    ].join(' · '),
    ...failed(s.assetsFailed ?? 0),
  };
}

/** The muted second line: the URL for captures, the folder for uniqueize jobs. */
function secondLine(job: JobDTO): string {
  if (job.type === 'scrape') return (job.input as ScrapeInput).url;
  return job.outputDir ?? (job.input as UniqueizeInput).outputDir;
}

function useHistory(filters: HistoryFilters) {
  return useInfiniteQuery({
    queryKey: [...keys.jobs, 'history', filters],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => {
      const from = dateFrom(filters.date);
      return call('jobs.list', {
        limit: PAGE_SIZE,
        ...(filters.q.trim() ? { q: filters.q.trim() } : {}),
        ...(filters.type ? { type: filters.type } : {}),
        ...(filters.status.length ? { status: filters.status } : {}),
        ...(from !== undefined ? { from } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
      });
    },
    getNextPageParam: (last) => last.nextCursor,
    // Keep the rows on screen while a new search or filter loads.
    placeholderData: keepPreviousData,
  });
}

/** PART 9 §6.5 History. */
export function HistoryScreen() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<HistoryFilters>(EMPTY_FILTERS);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleteIds, setDeleteIds] = useState<string[] | null>(null);
  const anchor = useRef<number | null>(null);

  // Debounced search.
  useEffect(() => {
    const timer = setTimeout(
      () => setFilters((f) => (f.q === search ? f : { ...f, q: search })),
      SEARCH_DEBOUNCE_MS,
    );
    return () => clearTimeout(timer);
  }, [search]);

  const query = useHistory(filters);
  const jobs = useMemo(() => query.data?.pages.flatMap((p) => p.items) ?? [], [query.data]);
  const total = query.data?.pages[0]?.total;
  const filtered =
    filters.q.trim() !== '' ||
    filters.type !== null ||
    filters.status.length > 0 ||
    filters.date !== 'any';

  // Selection only keeps rows that are still listed.
  const visibleSelected = jobs.filter((j) => selected.has(j.id));
  const allSelected = jobs.length > 0 && visibleSelected.length === jobs.length;

  const toggle = (index: number, e: MouseEvent | KeyboardEvent | null, value?: boolean) => {
    const job = jobs[index]!;
    const next = new Set(selected);
    const on = value ?? !next.has(job.id);
    if (e?.shiftKey && anchor.current !== null) {
      const [a, b] = [anchor.current, index].sort((x, y) => x - y) as [number, number];
      for (let i = a; i <= b; i++) {
        if (on) next.add(jobs[i]!.id);
        else next.delete(jobs[i]!.id);
      }
    } else if (on) next.add(job.id);
    else next.delete(job.id);
    anchor.current = index;
    setSelected(next);
  };

  const rerun = async (job: JobDTO) => {
    try {
      const { job: next } = await call('jobs.rerun', { id: job.id });
      void qc.invalidateQueries({ queryKey: keys.jobs });
      void navigate({ to: '/jobs/$jobId', params: { jobId: next.id } });
    } catch (e) {
      if (
        e instanceof ApiError &&
        e.issues.some((i) => i.path[0] === 'outputDir' || i.path[0] === 'sources')
      ) {
        void navigate(
          job.type === 'scrape'
            ? { to: '/capture', search: { rerun: job.id } }
            : { to: '/uniqueize', search: { rerun: job.id } },
        );
        return;
      }
      notify.error(e instanceof ApiError ? e.message : t('history.rerunFailed'));
    }
  };

  const clearFilters = () => {
    setSearch('');
    setFilters(EMPTY_FILTERS);
  };

  const typeItems: MenuItem[] = [
    {
      label: t('history.allTypes'),
      checked: filters.type === null,
      radio: true,
      onSelect: () => setFilters((f) => ({ ...f, type: null })),
    },
    {
      label: t('nav.capture'),
      checked: filters.type === 'scrape',
      radio: true,
      onSelect: () => setFilters((f) => ({ ...f, type: 'scrape' as const })),
    },
    {
      label: t('nav.uniqueize'),
      checked: filters.type === 'uniqueize',
      radio: true,
      onSelect: () => setFilters((f) => ({ ...f, type: 'uniqueize' })),
    },
  ];
  const statusItems: MenuItem[] = STATUS_OPTIONS.map((value) => ({
    label: t(`status.${value}`),
    checked: filters.status.includes(value),
    keepOpen: true,
    onSelect: () =>
      setFilters((f) => ({
        ...f,
        status: f.status.includes(value)
          ? f.status.filter((s) => s !== value)
          : [...f.status, value],
      })),
  }));
  const dateItems: MenuItem[] = DATE_RANGES.map((d) => ({
    label: dateLabel(d),
    checked: filters.date === d,
    radio: true,
    onSelect: () => setFilters((f) => ({ ...f, date: d })),
  }));

  const statusChip =
    filters.status.length === 0
      ? t('history.status')
      : t('history.chip', {
          name: t('history.status'),
          value:
            filters.status.length === 1
              ? t(`status.${filters.status[0]!}`)
              : formatNumber(filters.status.length),
        });

  return (
    <Page>
      <PageHeader
        title={t('nav.history')}
        subtitle={
          total === undefined
            ? ' '
            : t('history.jobs', { count: total, value: formatNumber(total) })
        }
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Input
          aria-label={t('history.search')}
          className="w-72"
          placeholder={t('history.searchPlaceholder')}
          leadingIcon={<Search />}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          trailing={
            search ? (
              <IconButton
                label={t('history.clearSearch')}
                icon={<X />}
                size="sm"
                onClick={() => setSearch('')}
              />
            ) : null
          }
        />
        <FilterChip
          label={
            filters.type
              ? t('history.chip', {
                  name: t('history.type'),
                  value: filters.type === 'scrape' ? t('nav.capture') : t('nav.uniqueize'),
                })
              : t('history.type')
          }
          active={filters.type !== null}
          items={typeItems}
        />
        <FilterChip label={statusChip} active={filters.status.length > 0} items={statusItems} />
        <FilterChip
          label={filters.date === 'any' ? t('history.date') : dateLabel(filters.date)}
          active={filters.date !== 'any'}
          items={dateItems}
        />
        {filtered ? (
          <Button size="sm" variant="ghost" onClick={clearFilters}>
            {t('history.clearFilters')}
          </Button>
        ) : null}
        {visibleSelected.length > 0 ? (
          <div
            className="ms-auto flex items-center gap-2"
            role="group"
            aria-label={t('history.selection')}
          >
            <span className="tabular text-small text-muted">
              {t('history.selected', { count: visibleSelected.length })}
            </span>
            <Button
              size="sm"
              icon={<Trash2 />}
              className="text-danger"
              onClick={() => setDeleteIds(visibleSelected.map((j) => j.id))}
            >
              {t('history.deleteMore')}
            </Button>
          </div>
        ) : null}
      </div>

      {query.isPending ? (
        <div className="flex flex-col gap-1" aria-busy="true" aria-label={t('history.loading')}>
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-11" />
          ))}
        </div>
      ) : query.isError && jobs.length === 0 ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-3">
          <p className="text-body text-danger">{t('history.loadFailed')}</p>
          <Button size="sm" icon={<RotateCcw />} onClick={() => void query.refetch()}>
            {t('history.retry')}
          </Button>
        </div>
      ) : jobs.length === 0 ? (
        filtered ? (
          <EmptyState
            icon={<SearchX />}
            title={t('history.noMatch')}
            description={t('history.noMatchHint')}
            action={<Button onClick={clearFilters}>{t('history.clearFilters')}</Button>}
          />
        ) : (
          <EmptyState
            icon={<HistoryIcon />}
            title={t('history.empty')}
            description={t('history.emptyHint')}
            action={
              <div className="flex gap-2">
                <Button variant="primary" onClick={() => void navigate({ to: '/capture' })}>
                  {t('history.newCapture')}
                </Button>
                <Button onClick={() => void navigate({ to: '/uniqueize' })}>
                  {t('palette.uniqueizeSites')}
                </Button>
              </div>
            }
          />
        )
      ) : (
        <div className="@container overflow-x-auto rounded-lg border border-border bg-surface">
          {/* Fixed columns take 600 px, the Type column 160 more: it shows only when the table has room
              for it and 160 px of Title. Narrower, the table keeps 760 px and the wrapper scrolls. */}
          <Table aria-label={t('history.table')} className="min-w-[47.5rem] table-fixed">
            <THead>
              <Tr>
                <Th className="w-10">
                  <Checkbox
                    aria-label={t('history.selectAll')}
                    checked={allSelected ? true : visibleSelected.length ? 'indeterminate' : false}
                    onCheckedChange={(v) =>
                      setSelected(v ? new Set(jobs.map((j) => j.id)) : new Set())
                    }
                  />
                </Th>
                <Th className="w-32">{t('history.columns.status')}</Th>
                <Th>{t('history.columns.title')}</Th>
                <Th className="w-40 @max-[919px]:hidden">{t('history.columns.type')}</Th>
                <Th className="w-52">{t('history.columns.result')}</Th>
                <Th className="w-28">{t('history.columns.started')}</Th>
                <Th className="w-28">
                  <span className="sr-only">{t('history.columns.actions')}</span>
                </Th>
              </Tr>
            </THead>
            <TBody>
              {jobs.map((job, i) => (
                <HistoryRow
                  key={job.id}
                  job={job}
                  selected={selected.has(job.id)}
                  onToggle={(e, v) => toggle(i, e, v)}
                  onOpen={() => void navigate({ to: '/jobs/$jobId', params: { jobId: job.id } })}
                  onRerun={() => void rerun(job)}
                  onDelete={() => setDeleteIds([job.id])}
                />
              ))}
            </TBody>
          </Table>
          {query.hasNextPage ? (
            <div className="flex justify-center border-t border-border p-2">
              <Button
                size="sm"
                variant="ghost"
                loading={query.isFetchingNextPage}
                onClick={() => void query.fetchNextPage()}
              >
                {t('history.loadMore')}
              </Button>
            </div>
          ) : null}
        </div>
      )}

      <DeleteJobsDialog
        ids={deleteIds}
        jobs={jobs}
        onDone={(deleted) => {
          setDeleteIds(null);
          if (deleted) setSelected(new Set());
        }}
      />
    </Page>
  );
}

function FilterChip({
  label,
  active,
  items,
}: {
  label: string;
  active: boolean;
  items: MenuItem[];
}) {
  return (
    <DropdownMenu
      align="start"
      items={items}
      trigger={
        <Button
          size="sm"
          variant={active ? 'secondary' : 'ghost'}
          className={cn('rounded-full', active && 'border-accent text-accent')}
        >
          {label}
          <ChevronDown aria-hidden />
        </Button>
      }
    />
  );
}

function HistoryRow({
  job,
  selected,
  onToggle,
  onOpen,
  onRerun,
  onDelete,
}: {
  job: JobDTO;
  selected: boolean;
  onToggle: (e: MouseEvent | KeyboardEvent | null, value?: boolean) => void;
  onOpen: () => void;
  onRerun: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const active = ACTIVE.has(job.status);
  const more: Array<MenuItem | 'separator'> = [
    ...(canPreview(job)
      ? [{ label: t('capture.preview'), onSelect: () => void openPreview(job.id) }]
      : []),
    { label: t('history.openDetails'), onSelect: onOpen },
    'separator',
    {
      label: t('history.deleteMore'),
      icon: <Trash2 />,
      danger: true,
      disabled: active,
      onSelect: onDelete,
    },
  ];
  const started = job.startedAt ?? job.createdAt;
  const result = resultText(job);
  const proxy = useJobProxy(job);
  return (
    <Tr
      interactive
      selected={selected}
      tabIndex={0}
      aria-label={job.title}
      className="group h-12 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
      onClick={(e) => {
        if (e.shiftKey || e.metaKey || e.ctrlKey) {
          e.preventDefault();
          onToggle(e);
          return;
        }
        onOpen();
      }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter') onOpen();
        if (e.key === ' ') {
          e.preventDefault();
          onToggle(e);
        }
      }}
    >
      <Td onClick={(e) => e.stopPropagation()}>
        <Checkbox
          aria-label={t('history.select', { title: job.title })}
          checked={selected}
          onCheckedChange={(v) => onToggle(null, v)}
        />
      </Td>
      <Td>
        <StatusPill status={job.status} errorCode={job.error?.code} />
      </Td>
      <Td>
        <TruncatedText className="block font-medium text-fg">{job.title}</TruncatedText>
        <span className="flex min-w-0 items-center gap-2 text-muted">
          <TruncatedText className="min-w-0 font-mono text-code" tooltip={secondLine(job)}>
            <span className="@min-[920px]:hidden">{typeLabel(job)} · </span>
            {secondLine(job)}
          </TruncatedText>
          {/* While the Type column is hidden, the proxy (if any) follows the address. */}
          <UsedProxyTag proxy={proxy} compact className="shrink-0 @min-[920px]:hidden" />
        </span>
      </Td>
      <Td className="text-muted @max-[919px]:hidden">
        <TruncatedText className="block">{typeLabel(job)}</TruncatedText>
        {/* The proxy a capture went through; nothing for a direct one. */}
        <UsedProxyTag proxy={proxy} className="flex max-w-full text-small" />
      </Td>
      {/* What the job made, with what failed on a second line, like Started and its duration. */}
      <Td className="tabular text-muted">
        <TruncatedText className="block">{result.made}</TruncatedText>
        {result.failed ? (
          <TruncatedText className="block text-small text-danger">{result.failed}</TruncatedText>
        ) : null}
      </Td>
      {/* Started, with how long the job took below it (the Title column gets the room). */}
      <Td className="tabular text-muted">
        {/* The date with its time on hover: the tooltip adds to the text, so it always opens. */}
        <TruncatedText className="block" always tooltip={formatDateTime(started)}>
          {formatRelative(started)}
        </TruncatedText>
        {job.summary ? (
          <TruncatedText className="block text-small text-muted">
            <span className="sr-only">{t('history.took')} </span>
            {formatDuration(job.summary.durationMs)}
          </TruncatedText>
        ) : null}
      </Td>
      <Td onClick={(e) => e.stopPropagation()}>
        <span className="flex items-center justify-end opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
          {hasJobFolder(job) ? (
            <IconButton
              label={t('history.openFolderOf', { title: job.title })}
              icon={<FolderOpen />}
              size="sm"
              onClick={() => void openJobFolder(job)}
            />
          ) : null}
          {!active ? (
            <IconButton
              label={t('history.rerun', { title: job.title })}
              icon={<RotateCcw />}
              size="sm"
              onClick={onRerun}
            />
          ) : null}
          <DropdownMenu
            items={more}
            trigger={
              <IconButton
                label={t('history.moreActions', { title: job.title })}
                icon={<MoreHorizontal />}
                size="sm"
              />
            }
          />
        </span>
      </Td>
    </Tr>
  );
}

function DeleteJobsDialog({
  ids,
  jobs,
  onDone,
}: {
  ids: string[] | null;
  jobs: JobDTO[];
  onDone: (deleted: boolean) => void;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [withFiles, setWithFiles] = useState(false);
  const [busy, setBusy] = useState(false);
  const n = ids?.length ?? 0;
  const running = jobs.filter((j) => ids?.includes(j.id) && ACTIVE.has(j.status)).length;

  const remove = async () => {
    if (!ids) return;
    setBusy(true);
    try {
      const r = await call('jobs.delete', { ids, deleteFiles: withFiles });
      for (const id of ids) qc.removeQueries({ queryKey: keys.job(id) });
      void qc.invalidateQueries({ queryKey: keys.jobs });
      if (r.skipped.length) {
        notify.warning(
          t('history.deletedSkipped', { count: r.skipped.length, deleted: r.deleted }),
          { description: t('history.runningNotDeleted') },
        );
      } else {
        notify.success(t('history.deleted', { count: r.deleted }), {
          ...(withFiles ? { description: t('history.filesTrashed') } : {}),
        });
      }
      setWithFiles(false);
      onDone(true);
    } catch (e) {
      notify.error(e instanceof ApiError ? e.message : t('history.deleteFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={ids !== null}
      onOpenChange={(open) => {
        if (!open) onDone(false);
      }}
      size="confirm"
      title={t('history.deleteTitle', { count: n })}
      description={
        running ? t('history.runningSkipped', { count: running }) : t('history.deleteHint')
      }
      footer={
        <>
          <Button onClick={() => onDone(false)}>{t('history.keep')}</Button>
          <Button variant="danger" loading={busy} onClick={() => void remove()}>
            {t('common.delete')}
          </Button>
        </>
      }
    >
      <Switch checked={withFiles} onCheckedChange={setWithFiles} label={t('history.withFiles')} />
    </Dialog>
  );
}
