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
import { Tooltip } from '../../components/ui/tooltip';
import { ApiError, call } from '../../lib/api';
import { formatDuration, formatNumber, formatRelative } from '../../lib/format';
import { keys } from '../../lib/queries';
import { cn } from '../../lib/utils';
import { TruncatedText } from '../../components/ui/truncated-text';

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

const STATUS_OPTIONS: Array<{ value: JobStatus; label: string }> = [
  { value: 'succeeded', label: 'Succeeded' },
  { value: 'partial', label: 'Partial' },
  { value: 'failed', label: 'Failed' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'running', label: 'Running' },
  { value: 'queued', label: 'Queued' },
  { value: 'awaiting_capture', label: 'Awaiting capture' },
];

const DATE_LABEL: Record<DateRange, string> = {
  any: 'Any time',
  today: 'Today',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
};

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
  if (job.type === 'uniqueize') return 'Uniqueize';
  return job.mode === 'interactive' ? 'Capture/Interactive' : 'Capture/Static';
}

/** "3 pages · 142 assets · 2 failed" or "12 sites" (PART 9 §6.5). */
export function resultText(job: JobDTO): string {
  const s = job.summary;
  if (!s) return '—';
  if (job.type === 'uniqueize') {
    const n = s.files ?? 0;
    const failed = s.filesFailed ?? 0;
    return `${formatNumber(n)} site${n === 1 ? '' : 's'}${failed ? ` · ${failed} failed` : ''}`;
  }
  const pages = s.pages ?? 0;
  const assets = s.assetsDownloaded ?? 0;
  const failed = s.assetsFailed ?? 0;
  return [
    `${pages} page${pages === 1 ? '' : 's'}`,
    `${formatNumber(assets)} asset${assets === 1 ? '' : 's'}`,
    ...(failed ? [`${failed} failed`] : []),
  ].join(' · ');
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
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<HistoryFilters>(EMPTY_FILTERS);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleteIds, setDeleteIds] = useState<string[] | null>(null);
  const anchor = useRef<number | null>(null);

  // Debounced search.
  useEffect(() => {
    const t = setTimeout(
      () => setFilters((f) => (f.q === search ? f : { ...f, q: search })),
      SEARCH_DEBOUNCE_MS,
    );
    return () => clearTimeout(t);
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
      notify.error(e instanceof ApiError ? e.message : "The job couldn't be started again.");
    }
  };

  const clearFilters = () => {
    setSearch('');
    setFilters(EMPTY_FILTERS);
  };

  const typeItems: MenuItem[] = [
    {
      label: 'All types',
      checked: filters.type === null,
      radio: true,
      onSelect: () => setFilters((f) => ({ ...f, type: null })),
    },
    {
      label: 'Capture',
      checked: filters.type === 'scrape',
      radio: true,
      onSelect: () => setFilters((f) => ({ ...f, type: 'scrape' as const })),
    },
    {
      label: 'Uniqueize',
      checked: filters.type === 'uniqueize',
      radio: true,
      onSelect: () => setFilters((f) => ({ ...f, type: 'uniqueize' })),
    },
  ];
  const statusItems: MenuItem[] = STATUS_OPTIONS.map((o) => ({
    label: o.label,
    checked: filters.status.includes(o.value),
    keepOpen: true,
    onSelect: () =>
      setFilters((f) => ({
        ...f,
        status: f.status.includes(o.value)
          ? f.status.filter((s) => s !== o.value)
          : [...f.status, o.value],
      })),
  }));
  const dateItems: MenuItem[] = (Object.keys(DATE_LABEL) as DateRange[]).map((d) => ({
    label: DATE_LABEL[d],
    checked: filters.date === d,
    radio: true,
    onSelect: () => setFilters((f) => ({ ...f, date: d })),
  }));

  const statusChip =
    filters.status.length === 0
      ? 'Status'
      : filters.status.length === 1
        ? `Status: ${STATUS_OPTIONS.find((o) => o.value === filters.status[0])!.label}`
        : `Status: ${filters.status.length}`;

  return (
    <Page>
      <PageHeader
        title="History"
        subtitle={total === undefined ? ' ' : `${formatNumber(total)} job${total === 1 ? '' : 's'}`}
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Input
          aria-label="Search"
          className="w-72"
          placeholder="Search URL or file name"
          leadingIcon={<Search />}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          trailing={
            search ? (
              <IconButton
                label="Clear search"
                icon={<X />}
                size="sm"
                onClick={() => setSearch('')}
              />
            ) : null
          }
        />
        <FilterChip
          label={
            filters.type ? `Type: ${filters.type === 'scrape' ? 'Capture' : 'Uniqueize'}` : 'Type'
          }
          active={filters.type !== null}
          items={typeItems}
        />
        <FilterChip label={statusChip} active={filters.status.length > 0} items={statusItems} />
        <FilterChip
          label={filters.date === 'any' ? 'Date' : DATE_LABEL[filters.date]}
          active={filters.date !== 'any'}
          items={dateItems}
        />
        {filtered ? (
          <Button size="sm" variant="ghost" onClick={clearFilters}>
            Clear filters
          </Button>
        ) : null}
        {visibleSelected.length > 0 ? (
          <div className="ml-auto flex items-center gap-2" role="group" aria-label="Selection">
            <span className="tabular text-small text-muted">{visibleSelected.length} selected</span>
            <Button
              size="sm"
              icon={<Trash2 />}
              className="text-danger"
              onClick={() => setDeleteIds(visibleSelected.map((j) => j.id))}
            >
              Delete…
            </Button>
          </div>
        ) : null}
      </div>

      {query.isPending ? (
        <div className="flex flex-col gap-1" aria-busy="true" aria-label="Loading history">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-11" />
          ))}
        </div>
      ) : query.isError && jobs.length === 0 ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-3">
          <p className="text-body text-danger">The history couldn't be loaded.</p>
          <Button size="sm" icon={<RotateCcw />} onClick={() => void query.refetch()}>
            Retry
          </Button>
        </div>
      ) : jobs.length === 0 ? (
        filtered ? (
          <EmptyState
            icon={<SearchX />}
            title="No jobs match these filters"
            description="Try another search or remove a filter."
            action={<Button onClick={clearFilters}>Clear filters</Button>}
          />
        ) : (
          <EmptyState
            icon={<HistoryIcon />}
            title="No jobs yet"
            description={'Your captures and uniqueize jobs will appear here.'}
            action={
              <div className="flex gap-2">
                <Button variant="primary" onClick={() => void navigate({ to: '/capture' })}>
                  New capture
                </Button>
                <Button onClick={() => void navigate({ to: '/uniqueize' })}>Uniqueize sites</Button>
              </div>
            }
          />
        )
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface">
          <Table aria-label="Jobs" className="table-fixed">
            <THead>
              <Tr>
                <Th className="w-10">
                  <Checkbox
                    aria-label="Select all"
                    checked={allSelected ? true : visibleSelected.length ? 'indeterminate' : false}
                    onCheckedChange={(v) =>
                      setSelected(v ? new Set(jobs.map((j) => j.id)) : new Set())
                    }
                  />
                </Th>
                <Th className="w-32">Status</Th>
                <Th>Title</Th>
                <Th className="w-40 max-[1000px]:hidden">Type</Th>
                <Th className="w-52">Result</Th>
                <Th className="w-28">Started</Th>
                <Th className="w-28">
                  <span className="sr-only">Actions</span>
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
                Load more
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
  const active = ACTIVE.has(job.status);
  const more: Array<MenuItem | 'separator'> = [
    ...(canPreview(job) ? [{ label: 'Preview', onSelect: () => void openPreview(job.id) }] : []),
    { label: 'Open details', onSelect: onOpen },
    'separator',
    { label: 'Delete…', icon: <Trash2 />, danger: true, disabled: active, onSelect: onDelete },
  ];
  const started = job.startedAt ?? job.createdAt;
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
          aria-label={`Select ${job.title}`}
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
            <span className="min-[1000px]:hidden">{typeLabel(job)} · </span>
            {secondLine(job)}
          </TruncatedText>
          {/* While the Type column is hidden, the proxy (if any) follows the address. */}
          <UsedProxyTag proxy={proxy} compact className="shrink-0 min-[1000px]:hidden" />
        </span>
      </Td>
      <Td className="text-muted max-[1000px]:hidden">
        <TruncatedText className="block">{typeLabel(job)}</TruncatedText>
        {/* The proxy a capture went through; nothing for a direct one. */}
        <UsedProxyTag proxy={proxy} className="flex max-w-full text-small" />
      </Td>
      <Td className="tabular text-muted">{resultText(job)}</Td>
      {/* Started, with how long the job took below it (the Title column gets the room). */}
      <Td className="tabular text-muted">
        <Tooltip content={new Date(started).toLocaleString()}>
          <span className="block truncate">{formatRelative(started)}</span>
        </Tooltip>
        {job.summary ? (
          <span className="block truncate text-small text-muted">
            <span className="sr-only">Took </span>
            {formatDuration(job.summary.durationMs)}
          </span>
        ) : null}
      </Td>
      <Td onClick={(e) => e.stopPropagation()}>
        <span className="flex items-center justify-end opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
          {hasJobFolder(job) ? (
            <IconButton
              label={`Open folder of ${job.title}`}
              icon={<FolderOpen />}
              size="sm"
              onClick={() => void openJobFolder(job)}
            />
          ) : null}
          {!active ? (
            <IconButton
              label={`Re-run ${job.title}`}
              icon={<RotateCcw />}
              size="sm"
              onClick={onRerun}
            />
          ) : null}
          <DropdownMenu
            items={more}
            trigger={
              <IconButton
                label={`More actions for ${job.title}`}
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
        notify.warning(`${r.deleted} deleted, ${r.skipped.length} still running`, {
          description: 'Running jobs cannot be deleted.',
        });
      } else {
        notify.success(r.deleted === 1 ? 'Job deleted' : `${r.deleted} jobs deleted`, {
          ...(withFiles ? { description: 'The output files were moved to the trash.' } : {}),
        });
      }
      setWithFiles(false);
      onDone(true);
    } catch (e) {
      notify.error(e instanceof ApiError ? e.message : "The jobs couldn't be deleted.");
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
      title={n === 1 ? 'Delete this job from history?' : `Delete ${n} jobs from history?`}
      description={
        running
          ? `${running} running job${running === 1 ? ' is' : 's are'} skipped.`
          : 'The records are removed from the history.'
      }
      footer={
        <>
          <Button onClick={() => onDone(false)}>Keep</Button>
          <Button variant="danger" loading={busy} onClick={() => void remove()}>
            Delete
          </Button>
        </>
      }
    >
      <Switch
        checked={withFiles}
        onCheckedChange={setWithFiles}
        label="Also move output files to the trash"
      />
    </Dialog>
  );
}
