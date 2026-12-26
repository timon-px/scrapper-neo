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
import { Tooltip } from '../../components/ui/tooltip';
import { notify } from '../../components/ui/toast';
import { canPreview, openFolder, usePreviewOpener } from '../../app/events';
import { ApiError, call } from '../../lib/api';
import { formatBytes, formatNumber, formatTime } from '../../lib/format';
import { i18n, issueText } from '../../lib/i18n';
import { useJobAssets, useJobLogs } from '../../lib/queries';
import { cn } from '../../lib/utils';
import { TruncatedText } from '../../components/ui/truncated-text';
import { useTranslation } from 'react-i18next';

const ACTIVE = new Set(['queued', 'running', 'awaiting_capture']);

type TabId = 'outputs' | 'assets' | 'log';

const reveal = (path: string) =>
  void call('app.showItemInFolder', { path }).catch((e: unknown) =>
    notify.error(e instanceof ApiError ? e.message : i18n.t('jobTabs.revealFailed')),
  );

export function JobTabs({ job, outputs }: { job: JobDTO; outputs: JobOutput[] }) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<TabId>('outputs');
  const isScrape = job.type === 'scrape';
  const tabs = [
    {
      value: 'outputs' as const,
      label: isScrape ? t('job.tiles.pages') : t('uniqueize.sites'),
      count: outputs.length,
      content: isScrape ? (
        <PagesTable job={job} outputs={outputs} />
      ) : (
        <SitesTable job={job} outputs={outputs} />
      ),
    },
    ...(isScrape
      ? [{ value: 'assets' as const, label: t('jobTabs.assets'), content: <AssetsTab job={job} /> }]
      : []),
    { value: 'log' as const, label: t('jobTabs.log'), content: <LogTab job={job} /> },
  ];
  return <Tabs aria-label={t('jobTabs.label')} value={tab} onValueChange={setTab} tabs={tabs} />;
}

const OUTPUT_TONE: Record<JobOutput['status'], Tone> = {
  ok: 'success',
  failed: 'danger',
  skipped: 'neutral',
};
const outputLabel = (status: JobOutput['status']) => i18n.t(`jobTabs.output.${status}`);

/** The Assets table shows its Error column from 1000 px; below that the status badge carries the reason. */
const errorColumnHidden = () => !window.matchMedia?.('(min-width: 1000px)').matches;

const isZip = (p: string) => /\.zip$/i.test(p);

function baseName(p: string): string {
  return p.split(/[\\/]/).pop() ?? p;
}

function NoRows({ text }: { text: string }) {
  return <p className="py-8 text-center text-body text-muted">{text}</p>;
}

function PagesTable({ job, outputs }: { job: JobDTO; outputs: JobOutput[] }) {
  const { t } = useTranslation();
  const previews = usePreviewOpener();
  const preview = canPreview(job);
  if (!outputs.length) return <NoRows text={t('jobTabs.noPages')} />;
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-surface">
      <Table className="table-fixed">
        <THead>
          <tr>
            <Th className="w-12">#</Th>
            <Th className="w-[22%]">{t('jobTabs.file')}</Th>
            <Th>{t('jobTabs.sourceUrl')}</Th>
            <Th className="w-36">{t('history.columns.status')}</Th>
            <Th className="w-24 text-end">{t('job.tiles.size')}</Th>
            <Th className="w-20">
              <span className="sr-only">{t('history.columns.actions')}</span>
            </Th>
          </tr>
        </THead>
        <TBody>
          {outputs.map((o) => (
            <Tr key={o.id}>
              <Td className="tabular text-muted">{o.ordinal + 1}</Td>
              <Td className="font-mono text-code">
                {/* The file name, with where it was saved on hover. */}
                <TruncatedText className="block" always tooltip={o.path} data-selectable>
                  {baseName(o.path)}
                </TruncatedText>
              </Td>
              <Td className="font-mono text-code text-muted">{o.source}</Td>
              <Td>
                <Badge tone={OUTPUT_TONE[o.status]}>{outputLabel(o.status)}</Badge>
              </Td>
              <Td className="tabular text-end text-muted">
                {o.bytes !== undefined ? formatBytes(o.bytes) : '—'}
              </Td>
              <Td>
                {o.status === 'ok' ? (
                  <span className="flex items-center">
                    {preview ? (
                      <IconButton
                        label={t('jobTabs.preview', { name: baseName(o.path) })}
                        icon={<Eye />}
                        size="sm"
                        loading={previews.isOpening(job.id, o.ordinal)}
                        onClick={() => void previews.open(job.id, o.ordinal)}
                      />
                    ) : null}
                    <IconButton
                      label={t('jobTabs.reveal', { name: baseName(o.path) })}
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
  const { t } = useTranslation();
  const previews = usePreviewOpener();
  const inputs = 'sources' in job.input ? job.input.sources : [];
  const bySource = new Map(outputs.map((o) => [o.source, o]));
  const running = ACTIVE.has(job.status);
  if (!inputs.length) return <NoRows text={t('jobTabs.noSites')} />;
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-surface">
      <Table className="table-fixed" aria-label={t('uniqueize.sites')}>
        <THead>
          <tr>
            <Th className="w-[34%]">{t('jobTabs.site')}</Th>
            <Th>{t('jobTabs.copy')}</Th>
            <Th className="w-24 text-end">{t('job.tiles.size')}</Th>
            <Th className="w-36">{t('history.columns.status')}</Th>
            <Th className="w-24">
              <span className="sr-only">{t('history.columns.actions')}</span>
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
                    <TruncatedText always tooltip={input} data-selectable>
                      {baseName(input)}
                    </TruncatedText>
                  </div>
                </Td>
                <Td>
                  {o?.status === 'ok' ? (
                    <TruncatedText
                      className="block font-mono text-code text-fg"
                      always
                      tooltip={o.path}
                      data-selectable
                    >
                      {copy}
                    </TruncatedText>
                  ) : o?.error ? (
                    // A failed site has no copy: its reason takes the place.
                    <TruncatedText className="block text-danger" data-selectable>
                      {issueText(o.error)}
                    </TruncatedText>
                  ) : (
                    <span className="text-muted">
                      {o ? '—' : running ? t('jobTabs.waiting') : t('jobTabs.notProcessed')}
                    </span>
                  )}
                </Td>
                <Td className="tabular text-end text-muted">
                  {o?.bytes !== undefined ? formatBytes(o.bytes) : '—'}
                </Td>
                <Td>
                  {o ? (
                    <Badge tone={OUTPUT_TONE[o.status]}>{outputLabel(o.status)}</Badge>
                  ) : (
                    <Badge tone="neutral">
                      {running ? t('jobTabs.asset.pending') : t('jobTabs.output.skipped')}
                    </Badge>
                  )}
                </Td>
                <Td className="px-2">
                  {o?.status === 'ok' ? (
                    <span className="flex items-center justify-end">
                      <IconButton
                        label={t('jobTabs.preview', { name: copy })}
                        icon={<Eye />}
                        size="sm"
                        loading={previews.isOpening(job.id, o.ordinal)}
                        onClick={() => void previews.open(job.id, o.ordinal)}
                      />
                      {zip ? (
                        <IconButton
                          label={t('jobTabs.showInFolder', { name: copy })}
                          icon={<FolderSearch />}
                          size="sm"
                          onClick={() => reveal(o.path)}
                        />
                      ) : (
                        <IconButton
                          label={t('jobTabs.open', { name: copy })}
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
const assetLabel = (status: AssetStatus) => i18n.t(`jobTabs.asset.${status}`);
const ASSET_TYPES: readonly AssetType[] = [
  'stylesheet',
  'script',
  'image',
  'font',
  'video',
  'audio',
  'asset',
];
const typeLabel = (type: AssetType) =>
  ASSET_TYPES.includes(type) ? i18n.t(`jobTabs.types.${type}`) : type;
const ORDER: Record<AssetStatus, number> = { failed: 0, pending: 1, downloaded: 2, skipped: 3 };

export function sortAssets(items: JobAsset[]): JobAsset[] {
  return [...items].sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.url.localeCompare(b.url));
}

function AssetsTab({ job }: { job: JobDTO }) {
  const { t } = useTranslation();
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
          aria-label={t('jobTabs.searchAssets')}
          placeholder={t('jobTabs.searchUrls')}
          leadingIcon={<Search />}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="w-64"
        />
        <Select
          aria-label={t('history.status')}
          className="w-40"
          value={status}
          onValueChange={setStatus}
          options={[
            { value: 'all', label: t('jobTabs.allStatuses') },
            { value: 'failed', label: assetLabel('failed') },
            { value: 'downloaded', label: assetLabel('downloaded') },
            { value: 'skipped', label: assetLabel('skipped') },
            { value: 'pending', label: assetLabel('pending') },
          ]}
        />
        <Select
          aria-label={t('history.type')}
          className="w-40"
          value={type}
          onValueChange={setType}
          options={[
            { value: 'all', label: t('history.allTypes') },
            ...ASSET_TYPES.map((value) => ({ value, label: typeLabel(value) })),
          ]}
        />
        {assets.data ? (
          <span className="tabular ms-auto text-small text-muted">
            {t('jobTabs.counts', {
              downloaded: formatNumber(assets.data.counts.downloaded),
              failed: formatNumber(assets.data.counts.failed),
              total: formatNumber(assets.data.counts.total),
            })}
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
          title={
            filtered
              ? t('jobTabs.noMatch')
              : active
                ? t('jobTabs.noAssetsYet')
                : t('jobTabs.noAssets')
          }
          description={filtered ? t('jobTabs.noMatchHint') : t('jobTabs.noAssetsHint')}
        />
      ) : (
        <div className="max-h-[560px] overflow-auto rounded-lg border border-border bg-surface">
          <Table className="table-fixed">
            <THead>
              <tr>
                <Th className="w-44">{t('history.columns.status')}</Th>
                <Th className="w-28">{t('history.columns.type')}</Th>
                <Th>URL</Th>
                <Th className="w-[20%]">{t('jobTabs.localPath')}</Th>
                <Th className="w-16 text-end">HTTP</Th>
                <Th className="hidden w-24 text-end min-[1000px]:table-cell">
                  {t('job.tiles.size')}
                </Th>
                <Th className="hidden w-[16%] min-[1000px]:table-cell">{t('jobTabs.error')}</Th>
              </tr>
            </THead>
            <TBody>
              {rows.map((a) => {
                const row = (
                  <Tr key={a.id}>
                    <Td>
                      {a.error ? (
                        // The reason, while the Error column is hidden (narrow windows).
                        <Tooltip content={a.error} shouldOpen={errorColumnHidden}>
                          <span className="inline-flex">
                            <Badge tone={ASSET_TONE[a.status]}>{assetLabel(a.status)}</Badge>
                          </span>
                        </Tooltip>
                      ) : (
                        <Badge tone={ASSET_TONE[a.status]}>{assetLabel(a.status)}</Badge>
                      )}
                    </Td>
                    <Td className="text-muted">{typeLabel(a.type)}</Td>
                    <Td className="font-mono text-code">{a.url}</Td>
                    <Td className="font-mono text-code text-muted">{a.localPath ?? '—'}</Td>
                    <Td
                      className={cn(
                        'tabular text-end',
                        (a.httpStatus ?? 0) >= 400 && 'text-danger',
                      )}
                    >
                      {a.httpStatus ?? '—'}
                    </Td>
                    <Td className="tabular hidden text-end text-muted min-[1000px]:table-cell">
                      {a.bytes !== undefined ? formatBytes(a.bytes) : '—'}
                    </Td>
                    <Td className="hidden text-danger min-[1000px]:table-cell">{a.error ?? ''}</Td>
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
  const { t } = useTranslation();
  const logs = useJobLogs(job.id);
  if (logs.isPending) return <Skeleton className="h-48" />;
  if (!logs.data?.length) return <NoRows text={t('jobTabs.noLog')} />;
  return (
    <div
      role="log"
      aria-label={t('jobTabs.logLabel')}
      data-selectable
      className="max-h-[480px] overflow-auto rounded-lg border border-border bg-surface p-3 font-mono text-code"
    >
      {logs.data.map((l) => (
        <div key={l.id} className="flex gap-3 whitespace-pre-wrap">
          <span className="tabular shrink-0 text-muted">{formatTime(l.ts)}</span>
          <span className={cn('w-11 shrink-0 uppercase', LEVEL_CLASS[l.level])}>{l.level}</span>
          <span className="min-w-0 break-all text-fg">{l.message}</span>
        </div>
      ))}
    </div>
  );
}
