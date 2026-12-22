import type { JobDTO } from '@scrapper/contracts';
import { Link } from '@tanstack/react-router';
import { ChevronRight, Eye, FolderOpen } from 'lucide-react';
import { StatusPill } from '../../components/ui/badge';
import { IconButton } from '../../components/ui/icon-button';
import { Skeleton } from '../../components/ui/misc';
import { formatNumber, formatRelative } from '../../lib/format';
import { useRecentScrapes } from '../../lib/queries';
import { canPreview, openFolder, openPreview } from '../../app/events';

function counts(job: JobDTO): string | null {
  const s = job.summary;
  if (!s) return null;
  const pages = s.pages ?? 0;
  const assets = s.assetsDownloaded ?? 0;
  return `${formatNumber(pages)} ${pages === 1 ? 'page' : 'pages'} · ${formatNumber(assets)} ${
    assets === 1 ? 'asset' : 'assets'
  }`;
}

/** PART 9 §6.1: the last 5 scrape jobs. */
export function RecentCaptures() {
  const recent = useRecentScrapes(5);
  return (
    <section aria-labelledby="recent-captures" className="mt-4">
      <h2 id="recent-captures" className="mb-2 text-title text-fg">
        Recent captures
      </h2>
      {recent.isPending ? (
        <div className="flex flex-col gap-1.5">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-11" />
          ))}
        </div>
      ) : !recent.data?.length ? (
        <p className="rounded-lg border border-dashed border-border-strong px-4 py-6 text-center text-body text-muted">
          Your captures will appear here.
        </p>
      ) : (
        // One grid for the whole list (rows are subgrids), so every column is as wide as its
        // widest cell: titles start at the same x whatever the status, and counts, times and
        // actions line up even when a row has no counts or fewer actions.
        <ul className="grid grid-cols-[max-content_minmax(0,1fr)_max-content_max-content] divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface min-[960px]:grid-cols-[max-content_minmax(0,1fr)_max-content_max-content_max-content]">
          {recent.data.map((job) => (
            <li
              key={job.id}
              className="group relative col-span-full grid h-11 grid-cols-subgrid items-center gap-x-3 px-3 hover:bg-surface-2"
            >
              <span className="flex">
                <StatusPill status={job.status} errorCode={job.error?.code} />
              </span>
              <Link
                to="/jobs/$jobId"
                params={{ jobId: job.id }}
                className="min-w-0 truncate text-body font-medium text-fg after:absolute after:inset-0"
              >
                {job.title}
              </Link>
              <span className="tabular hidden text-right text-small text-muted min-[960px]:inline">
                {counts(job)}
              </span>
              <span className="tabular text-right text-small text-muted">
                {formatRelative(job.createdAt)}
              </span>
              <span className="relative z-10 flex items-center justify-end opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                {job.outputDir ? (
                  <IconButton
                    label="Open folder"
                    icon={<FolderOpen />}
                    size="sm"
                    onClick={() => void openFolder(job.outputDir)}
                  />
                ) : null}
                {canPreview(job) ? (
                  <IconButton
                    label="Preview"
                    icon={<Eye />}
                    size="sm"
                    onClick={() => void openPreview(job.id)}
                  />
                ) : null}
                <ChevronRight className="mx-1.5 size-4 text-subtle" aria-hidden />
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
