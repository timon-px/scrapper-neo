import {
  hasJobFolder,
  jobFolderTarget,
  type JobDTO,
  type JobOutput,
  type JobProgress,
  type ScrapeInput,
} from '@scrapper/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useRouter } from '@tanstack/react-router';
import {
  ArrowLeft,
  CircleX,
  Copy,
  Eye,
  ExternalLink,
  FileSearch,
  FolderOpen,
  MoreHorizontal,
  RefreshCw,
  RotateCcw,
  Shuffle,
  Square,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { useState } from 'react';
import { StatusPill } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Dialog } from '../../components/ui/dialog';
import { IconButton } from '../../components/ui/icon-button';
import { DropdownMenu, type MenuItem } from '../../components/ui/menu';
import { EmptyState, Page, Skeleton } from '../../components/ui/misc';
import { Progress, SCRAPE_STAGES, StageStepper } from '../../components/ui/progress';
import { Switch } from '../../components/ui/switch';
import { PathText } from '../../components/ui/table';
import { notify } from '../../components/ui/toast';
import { canPreview, openJobFolder, usePreviewOpener } from '../../app/events';
import { ApiError, call } from '../../lib/api';
import { whatYouCanTry } from '../../lib/error-help';
import { formatBytes, formatDuration, formatNumber, formatRelative } from '../../lib/format';
import { keys, useCaptureState, useJob } from '../../lib/queries';
import { useUi } from '../../lib/store';
import { cn } from '../../lib/utils';
import { UsedProxyTag, useJobProxy, usedProxyText } from '../proxies/UsedProxy';
import { JobTabs } from './JobTabs';
import { TruncatedText } from '../../components/ui/truncated-text';

const ACTIVE = new Set(['queued', 'running', 'awaiting_capture']);
const UNIQUEIZE_STAGES = [
  { id: 'rewriting', label: 'Rewrite' },
  { id: 'saving', label: 'Save' },
] as const;
const STAGE_LABEL: Record<string, string> = {
  queued: 'Queued',
  capturing: 'Capturing',
  fetching: 'Fetching the page',
  discovering: 'Finding assets',
  downloading: 'Downloading assets',
  rewriting: 'Rewriting links',
  saving: 'Saving files',
  done: 'Done',
};

async function copyText(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    notify.success(`${what} copied`);
  } catch {
    notify.error("The clipboard couldn't be written.");
  }
}

export function jobMeta(job: JobDTO): string {
  const kind =
    job.type === 'scrape'
      ? `Capture · ${job.mode === 'interactive' ? 'Interactive' : 'Static'}`
      : 'Uniqueize';
  const parts = [kind, `Started ${formatRelative(job.startedAt ?? job.createdAt)}`];
  if (job.summary) parts.push(formatDuration(job.summary.durationMs));
  else if (job.startedAt && job.finishedAt)
    parts.push(formatDuration(job.finishedAt - job.startedAt));
  return parts.join(' · ');
}

export function summaryText(job: JobDTO, outputs: JobOutput[]): string {
  const s = job.summary;
  const lines = [`${job.title} — ${job.status}`, jobMeta(job)];
  if (job.type === 'scrape') {
    lines.push(
      job.proxy
        ? `Proxy: ${usedProxyText(job.proxy).replace(/^Through /, '')}`
        : (job.input as ScrapeInput).proxyId
          ? 'Proxy: a saved proxy (not recorded)'
          : 'Proxy: none',
    );
  }
  if (job.outputDir) lines.push(`Output: ${job.outputDir}`);
  if (s) {
    if (job.type === 'scrape') {
      lines.push(
        `Pages: ${s.pages ?? outputs.length}`,
        `Assets downloaded: ${s.assetsDownloaded ?? 0} of ${s.assetsTotal ?? 0}`,
        `Failed: ${s.assetsFailed ?? 0}`,
      );
    } else {
      lines.push(`Sites: ${s.files ?? outputs.length}`, `Failed: ${s.filesFailed ?? 0}`);
    }
    if (s.bytes !== undefined) lines.push(`Size: ${formatBytes(s.bytes)}`);
    for (const w of s.warnings) lines.push(`Warning: ${w}`);
  }
  if (job.error) lines.push(`Error (${job.error.code}): ${job.error.message}`);
  return lines.join('\n');
}

/** PART 9 §6.3 Job detail. */
export function JobScreen({ jobId }: { jobId: string }) {
  const q = useJob(jobId);
  const router = useRouter();
  const back = () =>
    router.history.canGoBack() ? router.history.back() : void router.navigate({ to: '/history' });

  if (q.isPending) {
    return (
      <Page>
        <Skeleton className="mb-2 h-5 w-24" />
        <Skeleton className="mb-6 h-9 w-80" />
        <Skeleton className="mb-4 h-36" />
        <Skeleton className="h-64" />
      </Page>
    );
  }
  if (q.error) {
    const missing = q.error instanceof ApiError && q.error.code === 'NOT_FOUND';
    return (
      <Page>
        <EmptyState
          icon={<FileSearch />}
          title={missing ? 'This job no longer exists' : "This job couldn't be loaded"}
          description={missing ? 'It was deleted from the history.' : q.error.message}
          action={
            <Button asChild variant="primary">
              <Link to="/history">Back to History</Link>
            </Button>
          }
        />
      </Page>
    );
  }
  const { job, outputs } = q.data;
  return (
    <Page>
      <div className="flex flex-col gap-4">
        <Header job={job} outputs={outputs} onBack={back} />
        {job.status === 'failed' ? <FailedCallout job={job} outputs={outputs} /> : null}
        {ACTIVE.has(job.status) ? <ProgressCard job={job} /> : null}
        {!ACTIVE.has(job.status) && job.status !== 'failed' && job.summary ? (
          <ResultCard job={job} outputs={outputs} />
        ) : null}
        <JobTabs job={job} outputs={outputs} />
      </div>
    </Page>
  );
}

function Header({
  job,
  outputs,
  onBack,
}: {
  job: JobDTO;
  outputs: JobOutput[];
  onBack: () => void;
}) {
  const navigate = useNavigate();
  const previews = usePreviewOpener();
  const qc = useQueryClient();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState<'cancel' | 'rerun' | 'retry' | null>(null);
  const active = ACTIVE.has(job.status);
  const proxy = useJobProxy(job);

  const cancel = async () => {
    setBusy('cancel');
    try {
      await call('jobs.cancel', { id: job.id });
    } catch (e) {
      notify.error(e instanceof ApiError ? e.message : "The job couldn't be cancelled.");
    } finally {
      setBusy(null);
      setConfirmCancel(false);
    }
  };
  const requestCancel = () => {
    // Confirm only when the job has been running for more than 10 s (PART 9 §6.3).
    const runningFor = job.startedAt ? Date.now() - job.startedAt : 0;
    if (job.status === 'running' && runningFor > 10_000) setConfirmCancel(true);
    else void cancel();
  };
  const rerun = async () => {
    setBusy('rerun');
    try {
      const { job: next } = await call('jobs.rerun', { id: job.id });
      void qc.invalidateQueries({ queryKey: keys.jobs });
      void navigate({ to: '/jobs/$jobId', params: { jobId: next.id } });
    } catch (e) {
      // HIS-3: when the folder is gone, the form opens pre-filled to choose another one.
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
    } finally {
      setBusy(null);
    }
  };
  const retry = async () => {
    setBusy('retry');
    try {
      await call('jobs.retryFailedAssets', { id: job.id });
      void qc.invalidateQueries({ queryKey: keys.job(job.id) });
    } catch (e) {
      notify.error(e instanceof ApiError ? e.message : "The failed assets couldn't be retried.");
    } finally {
      setBusy(null);
    }
  };
  const canRetry =
    job.type === 'scrape' && job.status === 'partial' && (job.summary?.assetsFailed ?? 0) > 0;

  const overflow: Array<MenuItem | 'separator'> = [
    ...(canRetry
      ? [
          {
            label: 'Retry failed assets',
            icon: <RefreshCw />,
            disabled: busy === 'retry',
            onSelect: () => void retry(),
          },
        ]
      : []),
    {
      label: 'Copy summary',
      icon: <Copy />,
      onSelect: () => void copyText(summaryText(job, outputs), 'Summary'),
    },
    'separator',
    { label: 'Delete', icon: <Trash2 />, danger: true, onSelect: () => setConfirmDelete(true) },
  ];

  return (
    <header className="flex flex-col gap-2">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1 self-start rounded-sm text-small text-muted hover:text-fg"
      >
        <ArrowLeft className="size-3.5" aria-hidden />
        Back
      </button>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <TruncatedText as="h1" className="text-display text-fg" side="bottom">
              {job.title}
            </TruncatedText>
            <StatusPill status={job.status} errorCode={job.error?.code} />
          </div>
          <p className="tabular mt-0.5 flex min-w-0 items-center text-body text-muted">
            <span className="shrink-0">{jobMeta(job)}</span>
            {job.type === 'scrape' ? (
              <>
                <span aria-hidden className="shrink-0">
                  &nbsp;·&nbsp;
                </span>
                <UsedProxyTag proxy={proxy} direct />
              </>
            ) : null}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {job.status === 'awaiting_capture' ? null : active ? (
            <Button
              icon={<Square />}
              className="text-danger"
              loading={busy === 'cancel'}
              onClick={requestCancel}
            >
              Cancel
            </Button>
          ) : (
            <>
              {job.type === 'scrape' && (job.status === 'succeeded' || job.status === 'partial') ? (
                <Button
                  icon={<Shuffle />}
                  onClick={() => void navigate({ to: '/uniqueize', search: { from: job.id } })}
                >
                  Uniqueize output
                </Button>
              ) : null}
              {canPreview(job) ? (
                <Button
                  icon={<Eye />}
                  loading={previews.isOpening(job.id)}
                  onClick={() => void previews.open(job.id)}
                >
                  Preview
                </Button>
              ) : null}
              <Button icon={<RotateCcw />} loading={busy === 'rerun'} onClick={() => void rerun()}>
                Re-run
              </Button>
              {hasJobFolder(job) && job.status !== 'failed' ? (
                <Button
                  variant="primary"
                  icon={<FolderOpen />}
                  onClick={() => void openJobFolder(job, outputs)}
                >
                  Open folder
                </Button>
              ) : null}
              <DropdownMenu
                items={overflow}
                trigger={
                  <IconButton label="More actions" icon={<MoreHorizontal />} variant="secondary" />
                }
              />
            </>
          )}
        </div>
      </div>

      <Dialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title="Cancel this job?"
        description={
          job.type === 'scrape'
            ? 'The files downloaded so far will be deleted.'
            : 'Files that are already finished are kept.'
        }
        footer={
          <>
            <Button onClick={() => setConfirmCancel(false)}>Keep running</Button>
            <Button variant="danger" loading={busy === 'cancel'} onClick={() => void cancel()}>
              Cancel job
            </Button>
          </>
        }
      />
      <DeleteDialog job={job} open={confirmDelete} onOpenChange={setConfirmDelete} />
    </header>
  );
}

function DeleteDialog({
  job,
  open,
  onOpenChange,
}: {
  job: JobDTO;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [withFiles, setWithFiles] = useState(false);
  const [busy, setBusy] = useState(false);
  const remove = async () => {
    setBusy(true);
    try {
      const r = await call('jobs.delete', { ids: [job.id], deleteFiles: withFiles });
      qc.removeQueries({ queryKey: keys.job(job.id) });
      void qc.invalidateQueries({ queryKey: keys.jobs });
      onOpenChange(false);
      if (r.skipped.length) {
        notify.warning('Job deleted; some files were kept', {
          description: `${r.skipped.length} could not be moved to the trash.`,
        });
      } else {
        notify.success('Job deleted');
      }
      void navigate({ to: '/history' });
    } catch (e) {
      notify.error(e instanceof ApiError ? e.message : "The job couldn't be deleted.");
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Delete this job?"
      description="It is removed from the history."
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Keep job</Button>
          <Button variant="danger" loading={busy} onClick={() => void remove()}>
            Delete
          </Button>
        </>
      }
    >
      {job.outputDir ? (
        <Switch
          checked={withFiles}
          onCheckedChange={setWithFiles}
          label="Also move the output files to the trash"
        />
      ) : null}
    </Dialog>
  );
}

function FailedCallout({ job, outputs }: { job: JobDTO; outputs: JobOutput[] }) {
  const tips = whatYouCanTry(job.error?.code);
  return (
    <div role="alert" className="flex gap-3 rounded-lg border border-danger/40 bg-danger-soft p-4">
      <CircleX className="mt-0.5 size-5 shrink-0 text-danger" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-body font-medium text-fg">{job.error?.message ?? 'The job failed.'}</p>
        <p className="mt-2 text-small font-medium text-fg">What you can try</p>
        <ul className="mt-1 list-disc pl-5 text-small text-fg">
          {tips.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </div>
      <Button
        size="sm"
        icon={<Copy />}
        className="shrink-0 self-start"
        onClick={() => void copyText(summaryText(job, outputs), 'Details')}
      >
        Copy details
      </Button>
    </div>
  );
}

function counterText(job: JobDTO, p: JobProgress | undefined): string | null {
  if (!p) return null;
  const c = p.counters;
  if (job.type === 'uniqueize') {
    return c.filesTotal
      ? `Files ${formatNumber(c.filesDone)} / ${formatNumber(c.filesTotal)}`
      : null;
  }
  if (!c.assetsTotal) return null;
  const failed = c.assetsFailed ? ` · ${formatNumber(c.assetsFailed)} failed` : '';
  return `Assets ${formatNumber(c.assetsDone)} / ${formatNumber(c.assetsTotal)}${failed}`;
}

function ProgressCard({ job }: { job: JobDTO }) {
  const progress = useUi((s) => s.progress[job.id]);
  if (job.status === 'awaiting_capture') return <AwaitingCard job={job} />;
  const stage = progress?.stage ?? 'queued';
  const stages = job.type === 'scrape' ? SCRAPE_STAGES : UNIQUEIZE_STAGES;
  const ratio = progress?.ratio;
  const counters = counterText(job, progress);
  return (
    <Card padding="lg" className="flex flex-col gap-3">
      {/* Stage changes are announced; percentages are not. */}
      <p className="sr-only" aria-live="polite">
        {STAGE_LABEL[stage] ?? stage}
      </p>
      <div className="flex items-center justify-between gap-4">
        <StageStepper stage={job.status === 'queued' ? '' : stage} stages={stages} />
        <span className="tabular text-body font-medium text-fg">
          {job.status === 'queued' ? 'Queued' : `${Math.round((ratio ?? 0) * 100)}%`}
        </span>
      </div>
      <Progress value={job.status === 'queued' ? undefined : (ratio ?? 0)} label="Job progress" />
      <div className="flex items-center justify-between gap-4 text-small text-muted">
        <TruncatedText className="min-w-0 font-mono text-code" data-selectable>
          {progress?.message ?? (job.status === 'queued' ? 'Waiting for a free slot' : '')}
        </TruncatedText>
        {counters ? <span className="tabular shrink-0">{counters}</span> : null}
      </div>
    </Card>
  );
}

/** PART 9 §6.3.7: awaiting capture, with the capture window's snapshots mirrored live. */
function AwaitingCard({ job }: { job: JobDTO }) {
  const { data: capture } = useCaptureState(job.id, true);
  const snapshots = capture?.snapshots ?? [];
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const n = snapshots.length;

  const discard = async () => {
    setBusy(true);
    try {
      await call('jobs.cancel', { id: job.id });
    } catch (e) {
      notify.error(e instanceof ApiError ? e.message : "The capture couldn't be discarded.");
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  };
  const focus = () =>
    void call('jobs.focusCapture', { id: job.id }).catch((e: unknown) =>
      notify.error(e instanceof ApiError ? e.message : "The capture window couldn't be shown."),
    );

  return (
    <Card padding="lg" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-body text-fg">
            Waiting for you to capture pages in the capture window
          </p>
          <p className="tabular mt-0.5 text-small text-muted" aria-live="polite">
            {n === 0 ? 'No snapshots yet' : `${n} snapshot${n === 1 ? '' : 's'} captured`}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            icon={<Square />}
            className="text-danger"
            loading={busy}
            onClick={() => (n > 0 ? setConfirm(true) : void discard())}
          >
            Discard
          </Button>
          <Button variant="primary" icon={<ExternalLink />} onClick={focus}>
            Focus capture window
          </Button>
        </div>
      </div>
      {n > 0 ? (
        <ul className="flex gap-3 overflow-x-auto pb-1" aria-label="Snapshots">
          {snapshots.map((s) => (
            <li key={`${s.index}-${s.url}`} className="flex w-[160px] shrink-0 flex-col gap-1">
              <div className="relative h-[100px] w-[160px] overflow-hidden rounded-md border border-border bg-surface-2">
                {s.thumbnailDataUrl ? (
                  <img
                    src={s.thumbnailDataUrl}
                    alt=""
                    className="size-full object-cover object-top"
                    draggable={false}
                  />
                ) : null}
                <span className="tabular absolute top-1 left-1 rounded-sm bg-fg/80 px-1.5 text-caption text-bg">
                  {s.index + 1}
                </span>
              </div>
              <TruncatedText as="p" className="text-small text-fg">
                {s.title || 'Untitled'}
              </TruncatedText>
              <TruncatedText as="p" className="font-mono text-caption text-muted">
                {s.url}
              </TruncatedText>
            </li>
          ))}
        </ul>
      ) : null}
      <Dialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Discard this capture?"
        description={`The ${n} snapshot${n === 1 ? '' : 's'} will be deleted and nothing is saved.`}
        footer={
          <>
            <Button onClick={() => setConfirm(false)}>Keep capturing</Button>
            <Button variant="danger" loading={busy} onClick={() => void discard()}>
              Discard
            </Button>
          </>
        }
      />
    </Card>
  );
}

function StatTile({ label, value, tone }: { label: string; value: string; tone?: 'danger' }) {
  return (
    <div className="rounded-md bg-surface-2 px-3 py-2.5">
      <dt className="text-caption text-muted">{label}</dt>
      <dd className={cn('tabular mt-0.5 text-title text-fg', tone === 'danger' && 'text-danger')}>
        {value}
      </dd>
    </div>
  );
}

function sumBytes(outputs: JobOutput[]): number {
  return outputs.reduce((n, o) => n + (o.status === 'ok' ? (o.bytes ?? 0) : 0), 0);
}

function ResultCard({ job, outputs }: { job: JobDTO; outputs: JobOutput[] }) {
  const s = job.summary!;
  // A one-site uniqueize job points at its copy; other jobs at their output folder.
  const where = jobFolderTarget(job, outputs)?.path;
  const tiles =
    job.type === 'scrape'
      ? [
          { label: 'Pages', value: formatNumber(s.pages ?? outputs.length) },
          { label: 'Assets downloaded', value: formatNumber(s.assetsDownloaded ?? 0) },
          {
            label: 'Failed',
            value: formatNumber(s.assetsFailed ?? 0),
            danger: (s.assetsFailed ?? 0) > 0,
          },
          { label: 'Size', value: s.bytes !== undefined ? formatBytes(s.bytes) : '—' },
        ]
      : [
          { label: 'Copies made', value: formatNumber(s.files ?? outputs.length) },
          {
            label: 'Failed',
            value: formatNumber(s.filesFailed ?? 0),
            danger: (s.filesFailed ?? 0) > 0,
          },
          // Jobs from before 2.0.6 stored no total: the copies' sizes add up to it.
          { label: 'Size', value: formatBytes(s.bytes ?? sumBytes(outputs)) },
        ];
  return (
    <Card padding="lg" className="flex flex-col gap-4">
      <h2 className="sr-only">Result</h2>
      <dl
        className={cn(
          'grid grid-cols-2 gap-3',
          tiles.length === 4 ? 'min-[1100px]:grid-cols-4' : 'min-[1100px]:grid-cols-3',
        )}
      >
        {tiles.map((t) => (
          <StatTile
            key={t.label}
            label={t.label}
            value={t.value}
            {...(t.danger ? { tone: 'danger' as const } : {})}
          />
        ))}
      </dl>
      {s.warnings.length ? (
        <ul className="flex flex-col gap-1.5" aria-label="Warnings">
          {s.warnings.map((w) => (
            <li key={w} className="flex items-start gap-2 text-body text-fg">
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
              {w}
            </li>
          ))}
        </ul>
      ) : null}
      {where ? (
        <div className="flex items-center gap-2 rounded-md border border-border bg-surface-2 py-1 pr-1 pl-3">
          <PathText path={where} max={72} className="min-w-0 flex-1 truncate" />
          <IconButton
            label="Copy path"
            icon={<Copy />}
            size="sm"
            onClick={() => void copyText(where, 'Path')}
          />
          <Button
            size="sm"
            variant="ghost"
            icon={<FolderOpen />}
            onClick={() =>
              void call('app.showItemInFolder', { path: where }).catch((e: unknown) =>
                notify.error(e instanceof ApiError ? e.message : "The folder couldn't be shown."),
              )
            }
          >
            Reveal
          </Button>
        </div>
      ) : null}
    </Card>
  );
}
