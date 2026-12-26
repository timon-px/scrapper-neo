import type { JobDTO } from '@scrapper/contracts';
import { Link } from '@tanstack/react-router';
import type { CSSProperties } from 'react';
import { ChevronRight, Eye, FolderOpen } from 'lucide-react';
import { StatusPill } from '../../components/ui/badge';
import { IconButton } from '../../components/ui/icon-button';
import { Skeleton } from '../../components/ui/misc';
import { formatNumber, formatRelative } from '../../lib/format';
import { i18n } from '../../lib/i18n';
import { useRecentScrapes } from '../../lib/queries';
import { canPreview, openFolder, openPreview } from '../../app/events';
import { TruncatedText } from '../../components/ui/truncated-text';
import { useTranslation } from 'react-i18next';

function counts(job: JobDTO): string | null {
  const s = job.summary;
  if (!s) return null;
  const pages = s.pages ?? 0;
  const assets = s.assetsDownloaded ?? 0;
  return `${i18n.t('capture.pages', { count: pages, value: formatNumber(pages) })} · ${i18n.t('capture.assets', { count: assets, value: formatNumber(assets) })}`;
}

/** PART 9 §6.1: the last 5 scrape jobs. */
export function RecentCaptures() {
  const { t } = useTranslation();
  const recent = useRecentScrapes(5);
  return (
    <section aria-labelledby="recent-captures" className="mt-4">
      <h2 id="recent-captures" className="mb-2 text-title text-fg">
        {t('capture.recent')}
      </h2>
      {recent.isPending ? (
        <div className="flex flex-col gap-1.5">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-11" />
          ))}
        </div>
      ) : !recent.data?.length ? (
        <p className="rounded-lg border border-dashed border-border-strong px-4 py-6 text-center text-body text-muted">
          {t('capture.recentEmpty')}
        </p>
      ) : (
        // One grid for the whole list (rows are subgrids), so every column is as wide as its
        // widest cell: titles start at the same x whatever the status, and counts and times line
        // up even when a row has no counts. The row actions take no column: they sit at the right
        // edge, and on hover or focus that row's counts and time slide left to make room.
        <ul className="grid grid-cols-[max-content_minmax(0,1fr)_max-content] divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface min-[960px]:grid-cols-[max-content_minmax(0,1fr)_max-content_max-content]">
          {recent.data.map((job) => (
            <Row key={job.id} job={job} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** 28 px per icon button, 28 px for the chevron, 8 px from the time. */
const BUTTON_W = 28;

function Row({ job }: { job: JobDTO }) {
  const { t } = useTranslation();
  const folder = Boolean(job.outputDir);
  const preview = canPreview(job);
  const shift = (Number(folder) + Number(preview) + 1) * BUTTON_W + 8;
  // Slides left by the actions' width while the row is hovered or holds focus.
  const slide =
    'transition-[translate] duration-150 ease-out motion-reduce:transition-none group-hover:[translate:calc(var(--shift)*-1)_0] group-focus-within:[translate:calc(var(--shift)*-1)_0]';
  return (
    <li
      style={{ '--shift': `${shift}px` } as CSSProperties}
      className="group relative col-span-full grid h-11 grid-cols-subgrid items-center gap-x-3 px-3 hover:bg-surface-2"
    >
      <span className="flex">
        <StatusPill status={job.status} errorCode={job.error?.code} />
      </span>
      <TruncatedText
        as={Link}
        to="/jobs/$jobId"
        params={{ jobId: job.id }}
        // Gives up the room the sliding counts move into, so a long title never runs under them.
        className="min-w-0 text-body font-medium text-fg transition-[padding] duration-150 ease-out after:absolute after:inset-0 group-focus-within:pe-(--shift) group-hover:pe-(--shift) motion-reduce:transition-none"
      >
        {job.title}
      </TruncatedText>
      <span className={`tabular hidden text-end text-small text-muted min-[960px]:inline ${slide}`}>
        {counts(job)}
      </span>
      <span className={`tabular text-end text-small text-muted ${slide}`}>
        {formatRelative(job.createdAt)}
      </span>
      <span className="absolute inset-y-0 end-3 z-10 flex items-center opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100">
        {folder ? (
          <IconButton
            label={t('settings.general.afterJobOpen')}
            icon={<FolderOpen />}
            size="sm"
            onClick={() => void openFolder(job.outputDir)}
          />
        ) : null}
        {preview ? (
          <IconButton
            label={t('capture.preview')}
            icon={<Eye />}
            size="sm"
            onClick={() => void openPreview(job.id)}
          />
        ) : null}
        <ChevronRight className="mx-1.5 size-4 text-subtle rtl:-scale-x-100" aria-hidden />
      </span>
    </li>
  );
}
