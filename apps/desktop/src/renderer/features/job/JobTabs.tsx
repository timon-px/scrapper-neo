import type { AssetStatus, AssetType, JobAsset, JobDTO, JobOutput } from '@scrapper/contracts';
import { Eye, FileArchive, Folder, FolderOpen, FolderSearch, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge, type Tone } from '../../components/ui/badge';
import { IconButton } from '../../components/ui/icon-button';
import { Input } from '../../components/ui/input';
import { EmptyState, Skeleton } from '../../components/ui/misc';
import { Select } from '../../components/ui/select';
import { Table, TBody, Td, Th, THead, Tr } from '../../components/ui/table';
import { Tabs } from '../../components/ui/tabs';
import { notify } from '../../components/ui/toast';
import { canPreview, openFolder, usePreviewOpener } from '../../app/events';
import { ApiError, call } from '../../lib/api';
import { formatBytes } from '../../lib/format';
import { useJobAssets, useJobLogs } from '../../lib/queries';
import { cn } from '../../lib/utils';
import { TruncatedText } from '../../components/ui/truncated-text';

const ACTIVE = new Set(['queued', 'running', 'awaiting_capture']);

type TabId = 'outputs' | 'assets' | 'log';

const reveal = (path: string) =>
  void call('app.showItemInFolder', { path }).catch((e: unknown) =>
    notify.error(e instanceof ApiError ? e.message : "The file couldn't be shown."),
  );

export function JobTabs({ job, outputs }: { job: JobDTO; outputs: JobOutput[] }) {
  const [tab, setTab] = useState<TabId>('outputs');
  const isScrape = job.type === 'scrape';
  const tabs = [
    {
      value: 'outputs' as const,
      label: isScrape ? 'Pages' : 'Sites',
      count: outputs.length,
      content: isScrape ? (
        <PagesTable job={job} outputs={outputs} />
      ) : (
        <SitesTable job={job} outputs={outputs} />
      ),
    },
    ...(isScrape
      ? [{ value: 'assets' as const, label: 'Assets', content: <AssetsTab job={job} /> }]
      : []),
    { value: 'log' as const, label: 'Log', content: <LogTab job={job} /> },
  ];
  return <Tabs aria-label="Job details" value={tab} onValueChange={setTab} tabs={tabs} />;
}

const OUTPUT_TONE: Record<JobOutput['status'], Tone> = {
  ok: 'success',
  failed: 'danger',
  skipped: 'neutral',
};
const OUTPUT_LABEL: Record<JobOutput['status'], string> = {
  ok: 'Saved',
  failed: 'Failed',
  skipped: 'Skipped',
};

const isZip = (p: string) => /\.zip$/i.test(p);

function baseName(p: string): string {
  return p.split(/[\\/]/).pop() ?? p;
}

function NoRows({ text }: { text: string }) {
  return <p className="py-8 text-center text-body text-muted">{text}</p>;
}

function PagesTable({ job, outputs }: { job: JobDTO; outputs: JobOutput[] }) {
  const previews = usePreviewOpener();
  const preview = canPreview(job);
  if (!outputs.length) return <NoRows text="No pages yet." />;
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-surface">
      <Table className="table-fixed">
        <THead>
          <tr>
            <Th className="w-12">#</Th>
            <Th className="w-[22%]">File</Th>
            <Th>Source URL</Th>
            <Th className="w-28">Status</Th>
            <Th className="w-24 text-right">Size</Th>
            <Th className="w-20">
              <span className="sr-only">Actions</span>
            </Th>
          </tr>
        </THead>
        <TBody>
          {outputs.map((o) => (
            <Tr key={o.id}>
              <Td className="tabular text-muted">{o.ordinal + 1}</Td>
              <Td className="font-mono text-code" title={o.path}>
                {baseName(o.path)}
              </Td>
              <Td className="font-mono text-code text-muted" title={o.source}>
                {o.source}
              </Td>
              <Td>
                <Badge tone={OUTPUT_TONE[o.status]}>{OUTPUT_LABEL[o.status]}</Badge>
              </Td>
              <Td className="tabular text-right text-muted">
                {o.bytes !== undefined ? formatBytes(o.bytes) : '—'}
              </Td>
              <Td>
                {o.status === 'ok' ? (
                  <span className="flex items-center">
                    {preview ? (
                      <IconButton
                        label={`Preview ${baseName(o.path)}`}
                        icon={<Eye />}
                        size="sm"
                        loading={previews.isOpening(job.id, o.ordinal)}
                        onClick={() => void previews.open(job.id, o.ordinal)}
                      />
                    ) : null}
                    <IconButton
                      label={`Reveal ${baseName(o.path)}`}
                      icon={<FolderSearch />}
                      size="sm"
                      onClick={() => reveal(o.path)}
                    />
                  </span>
                ) : null}
              </Td>
            </Tr>
          ))}
        </TBody>
      </Table>
    </div>
  );
}

/** Each site of a uniqueize job and the copy made from it. */
function SitesTable({ job, outputs }: { job: JobDTO; outputs: JobOutput[] }) {
  const previews = usePreviewOpener();
  const inputs = 'sources' in job.input ? job.input.sources : [];
  const bySource = new Map(outputs.map((o) => [o.source, o]));
  const running = ACTIVE.has(job.status);
  if (!inputs.length) return <NoRows text="No sites." />;
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-surface">
      <Table className="table-fixed" aria-label="Sites">
        <THead>
          <tr>
            <Th className="w-[34%]">Site</Th>
            <Th>Unique copy</Th>
            <Th className="w-24 text-right">Size</Th>
            <Th className="w-28">Status</Th>
            <Th className="w-24">
              <span className="sr-only">Actions</span>
            </Th>
          </tr>
        </THead>
        <TBody>
          {inputs.map((input) => {
            const o = bySource.get(input);
            const zip = isZip(input);
            const Icon = zip ? FileArchive : Folder;
            const copy = o?.path ? baseName(o.path) : '';
            return (
              <Tr key={input}>
                <Td>
                  <div className="flex min-w-0 items-center gap-2">
                    <Icon aria-hidden className="size-4 shrink-0 text-muted" />
                    <TruncatedText tooltip={input} data-selectable>
                      {baseName(input)}
                    </TruncatedText>
                  </div>
                </Td>
                <Td>
                  {o?.status === 'ok' ? (
                    <TruncatedText
                      className="block font-mono text-code text-fg"
                      tooltip={o.path}
                      data-selectable
                    >
                      {copy}
                    </TruncatedText>
                  ) : o?.error ? (
                    // A failed site has no copy: its reason takes the place.
                    <TruncatedText className="block text-danger" data-selectable>
                      {o.error}
                    </TruncatedText>
                  ) : (
                    <span className="text-muted">
                      {o ? '—' : running ? 'Waiting…' : 'Not processed'}
                    </span>
                  )}
                </Td>
                <Td className="tabular text-right text-muted">
                  {o?.bytes !== undefined ? formatBytes(o.bytes) : '—'}
                </Td>
                <Td>
                  {o ? (
                    <Badge tone={OUTPUT_TONE[o.status]}>{OUTPUT_LABEL[o.status]}</Badge>
                  ) : (
                    <Badge tone="neutral">{running ? 'Pending' : 'Skipped'}</Badge>
                  )}
                </Td>
                <Td className="px-2">
                  {o?.status === 'ok' ? (
                    <span className="flex items-center justify-end">
                      <IconButton
                        label={`Preview ${copy}`}
                        icon={<Eye />}
                        size="sm"
                        loading={previews.isOpening(job.id, o.ordinal)}
                        onClick={() => void previews.open(job.id, o.ordinal)}
                      />
                      {zip ? (
                        <IconButton
                          label={`Show ${copy} in its folder`}
                          icon={<FolderSearch />}
                          size="sm"
                          onClick={() => reveal(o.path)}
                        />
                      ) : (
                        <IconButton
                          label={`Open ${copy}`}
                          icon={<FolderOpen />}
                          size="sm"
                          onClick={() => void openFolder(o.path)}
                        />
                      )}
                    </span>
                  ) : null}
                </Td>
              </Tr>
            );
          })}
        </TBody>
      </Table>
    </div>
  );
}

const ASSET_TONE: Record<AssetStatus, Tone> = {
  downloaded: 'success',
  failed: 'danger',
  skipped: 'neutral',
  pending: 'info',
};
const ASSET_LABEL: Record<AssetStatus, string> = {
  downloaded: 'Downloaded',
  failed: 'Failed',
  skipped: 'Kept remote',
  pending: 'Pending',
};
const TYPE_LABEL: Record<AssetType, string> = {
  stylesheet: 'Stylesheet',
  script: 'Script',
  image: 'Image',
  font: 'Font',
  video: 'Video',
  audio: 'Audio',
  asset: 'Other',
};
const ORDER: Record<AssetStatus, number> = { failed: 0, pending: 1, downloaded: 2, skipped: 3 };

export function sortAssets(items: JobAsset[]): JobAsset[] {
  return [...items].sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.url.localeCompare(b.url));
}

function AssetsTab({ job }: { job: JobDTO }) {
  const [status, setStatus] = useState<'all' | AssetStatus>('all');
  const [type, setType] = useState<'all' | AssetType>('all');
  const [q, setQ] = useState('');
  const filter = useMemo(
    () => ({
      ...(status !== 'all' ? { status: [status] } : {}),
      ...(type !== 'all' ? { type: [type] } : {}),
      ...(q.trim() ? { q: q.trim() } : {}),
    }),
    [status, type, q],
  );
  const active = ACTIVE.has(job.status);
  const assets = useJobAssets(job.id, filter, true, active);
  const rows = useMemo(() => sortAssets(assets.data?.items ?? []), [assets.data]);
  const filtered = status !== 'all' || type !== 'all' || q.trim() !== '';

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label="Search assets"
          placeholder="Search URLs"
          leadingIcon={<Search />}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="w-64"
        />
        <Select
          aria-label="Status"
          className="w-40"
          value={status}
          onValueChange={setStatus}
          options={[
            { value: 'all', label: 'All statuses' },
            { value: 'failed', label: 'Failed' },
            { value: 'downloaded', label: 'Downloaded' },
            { value: 'skipped', label: 'Kept remote' },
            { value: 'pending', label: 'Pending' },
          ]}
        />
        <Select
          aria-label="Type"
          className="w-40"
          value={type}
          onValueChange={setType}
          options={[
            { value: 'all', label: 'All types' },
            ...Object.entries(TYPE_LABEL).map(([value, label]) => ({
              value: value as AssetType,
              label,
            })),
          ]}
        />
        {assets.data ? (
          <span className="tabular ml-auto text-small text-muted">
            {assets.data.counts.downloaded} downloaded · {assets.data.counts.failed} failed ·{' '}
            {assets.data.counts.total} total
          </span>
        ) : null}
      </div>
      {assets.isPending ? (
        <div className="flex flex-col gap-1">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-9" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<Search />}
          title={filtered ? 'No matching assets' : active ? 'No assets yet' : 'No assets'}
          description={
            filtered ? 'Try another search or filter.' : 'No assets were found on this page.'
          }
        />
      ) : (
        <div className="max-h-[560px] overflow-auto rounded-lg border border-border bg-surface">
          <Table className="table-fixed">
            <THead>
              <tr>
                <Th className="w-32">Status</Th>
                <Th className="w-28">Type</Th>
                <Th>URL</Th>
                <Th className="w-[20%]">Local path</Th>
                <Th className="w-16 text-right">HTTP</Th>
                <Th className="hidden w-24 text-right min-[1000px]:table-cell">Size</Th>
                <Th className="hidden w-[16%] min-[1000px]:table-cell">Error</Th>
              </tr>
            </THead>
            <TBody>
              {rows.map((a) => {
                const row = (
                  <Tr key={a.id} title={a.error}>
                    <Td>
                      <Badge tone={ASSET_TONE[a.status]}>{ASSET_LABEL[a.status]}</Badge>
                    </Td>
                    <Td className="text-muted">{TYPE_LABEL[a.type] ?? a.type}</Td>
                    <Td className="font-mono text-code" title={a.url}>
                      {a.url}
                    </Td>
                    <Td className="font-mono text-code text-muted" title={a.localPath}>
                      {a.localPath ?? '—'}
                    </Td>
                    <Td
                      className={cn(
                        'tabular text-right',
                        (a.httpStatus ?? 0) >= 400 && 'text-danger',
                      )}
                    >
                      {a.httpStatus ?? '—'}
                    </Td>
                    <Td className="tabular hidden text-right text-muted min-[1000px]:table-cell">
                      {a.bytes !== undefined ? formatBytes(a.bytes) : '—'}
                    </Td>
                    <Td className="hidden text-danger min-[1000px]:table-cell" title={a.error}>
                      {a.error ?? ''}
                    </Td>
                  </Tr>
                );
                return row;
              })}
            </TBody>
          </Table>
        </div>
      )}
    </div>
  );
}

const LEVEL_CLASS: Record<string, string> = {
  debug: 'text-muted',
  info: 'text-muted',
  warn: 'text-warning',
  error: 'text-danger',
};

function LogTab({ job }: { job: JobDTO }) {
  const logs = useJobLogs(job.id);
  if (logs.isPending) return <Skeleton className="h-48" />;
  if (!logs.data?.length) return <NoRows text="No log entries." />;
  return (
    <div
      role="log"
      aria-label="Job log"
      data-selectable
      className="max-h-[480px] overflow-auto rounded-lg border border-border bg-surface p-3 font-mono text-code"
    >
      {logs.data.map((l) => (
        <div key={l.id} className="flex gap-3 whitespace-pre-wrap">
          <span className="tabular shrink-0 text-muted">{new Date(l.ts).toLocaleTimeString()}</span>
          <span className={cn('w-11 shrink-0 uppercase', LEVEL_CLASS[l.level])}>{l.level}</span>
          <span className="min-w-0 break-all text-fg">{l.message}</span>
        </div>
      ))}
    </div>
  );
}
