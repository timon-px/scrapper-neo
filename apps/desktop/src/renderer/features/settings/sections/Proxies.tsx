import { proxyLabel, type ProxyLocation, type PublicProxy } from '@scrapper/contracts';
import { useQueryClient } from '@tanstack/react-query';
import {
  Globe,
  ListPlus,
  MoreHorizontal,
  Pencil,
  PlugZap,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { Checkbox } from '../../../components/ui/checkbox';
import { countryName, Flag } from '../../../components/ui/flag';
import { Spinner } from '../../../components/ui/spinner';
import { Tooltip } from '../../../components/ui/tooltip';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Dialog } from '../../../components/ui/dialog';
import { IconButton } from '../../../components/ui/icon-button';
import { Field, Input } from '../../../components/ui/input';
import { DropdownMenu, type MenuItem } from '../../../components/ui/menu';
import { Skeleton } from '../../../components/ui/misc';
import { NO_PROXY, proxyMatches, ProxySelect } from '../../proxies/ProxySelect';
import {
  PAGE_SIZES,
  pageCount,
  pageOf,
  Pagination,
  type PageSize,
} from '../../../components/ui/pagination';
import { notify } from '../../../components/ui/toast';
import { ApiError, call } from '../../../lib/api';
import { formatRelative } from '../../../lib/format';
import { cn } from '../../../lib/utils';
import { keys, useSettings } from '../../../lib/queries';
import { SettingsGroup } from '../fields';
import { ImportProxiesDialog } from '../ImportProxiesDialog';
import { ProxyDialog } from '../ProxyDialog';
import { ProxyCheckResult, runCheck, type ProxyCheck } from '../ProxyTest';
import { TruncatedText } from '../../../components/ui/truncated-text';
import { useTranslation } from 'react-i18next';

/** Settings → Proxies: the saved proxies and the default one. */
export function ProxiesSection() {
  return <ProxyList />;
}

/** The address of a saved proxy, as in a proxy string (without credentials). */
export function proxyAddress(p: Pick<PublicProxy, 'protocol' | 'host' | 'port'>): string {
  return `${p.protocol}://${p.host}:${p.port}`;
}

/**
 * The proxy-list column: flag and country code ("DE"); the full place, exit IP and check date in a
 * tooltip. Always the same width, so a test result appearing beside it moves nothing.
 */
function ProxyRegion({
  location,
  checking,
  failed,
}: {
  location?: ProxyLocation;
  checking: boolean;
  /** The last check failed, so where it exits is unknown. */
  failed: boolean;
}) {
  const { t } = useTranslation();
  const cell = 'flex w-16 shrink-0 items-center gap-2 text-small';
  if (checking) {
    return (
      <span className={cn(cell, 'text-muted')}>
        <Spinner className="size-3.5" />
        <span className="sr-only">{t('settings.proxies.checkingExit')}</span>
      </span>
    );
  }
  if (!location) {
    const why = failed
      ? t('settings.proxies.exitUnknownFailed')
      : t('settings.proxies.exitUnknown');
    return (
      <Tooltip content={why}>
        <span className={cn(cell, 'text-muted')}>
          <Globe aria-hidden className="size-4 shrink-0" />
          <span aria-hidden>—</span>
          <span className="sr-only">{why}</span>
        </span>
      </Tooltip>
    );
  }
  const country = countryName(location.country);
  const place = [location.city, location.region, country]
    .filter((v, i, all): v is string => Boolean(v) && all.indexOf(v) === i)
    .join(', ');
  const checked = formatRelative(Date.parse(location.checkedAt));
  return (
    <Tooltip
      content={
        <>
          {place}
          {location.ip ? <span className="block font-mono">{location.ip}</span> : null}
          <span className="block opacity-70">
            {t('settings.proxies.checked', { when: checked })}
          </span>
        </>
      }
    >
      <span className={cn(cell, 'text-fg')}>
        <Flag country={location.country} />
        <span aria-hidden className="font-medium tabular-nums">
          {location.country}
        </span>
        {/* The tooltip's details, for screen readers (the tooltip opens on hover). */}
        <span className="sr-only">
          {place}
          {location.ip ? t('settings.proxies.exitIp', { ip: location.ip }) : ''}
        </span>
      </span>
    </Tooltip>
  );
}

/** Saved proxies: add (fields or a proxy string), edit, test, delete, and the default one. */
function ProxyList() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const settings = useSettings();
  const [editing, setEditing] = useState<PublicProxy | null>(null);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [deleting, setDeleting] = useState<PublicProxy | null>(null);
  /** Proxies being tested (by hand or the check after saving), and each one's last result. */
  const [checking, setChecking] = useState<ReadonlySet<string>>(new Set());
  const [checks, setChecks] = useState<Readonly<Record<string, ProxyCheck>>>({});
  const net = settings.data?.network;
  const proxies = net?.proxies ?? [];
  const refresh = () => qc.invalidateQueries({ queryKey: keys.settings });

  /** Search: the same matching as the proxy pickers (name, address, country, region…). */
  const [query, setQuery] = useState('');
  const matching = query.trim() ? proxies.filter((p) => proxyMatches(p, query)) : proxies;

  /** Paging: the page is clamped on every render, so deleting the last rows of a page is safe. */
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(PAGE_SIZES[0]);
  const current = Math.min(page, pageCount(matching.length, pageSize));
  const visible = matching.slice((current - 1) * pageSize, current * pageSize);

  /**
   * Selection for bulk delete. Only ids still saved and matching the search count, so a delete
   * never touches a proxy that isn't shown; a new search starts a new selection.
   */
  const [selection, setSelection] = useState<ReadonlySet<string>>(new Set());
  const selected = matching.filter((p) => selection.has(p.id));
  const pageSelected = visible.filter((p) => selection.has(p.id)).length;
  /** The proxies the bulk-delete dialog is about, fixed when it opens. */
  const [bulk, setBulk] = useState<PublicProxy[] | null>(null);
  const search = (q: string) => {
    setQuery(q);
    setPage(1);
    setSelection(new Set());
  };
  const toggle = (ids: string[], on: boolean) =>
    setSelection((s) => {
      const next = new Set(s);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  /**
   * Tests proxies, three at a time: by hand, and after they are added, edited or imported (which
   * also finds where they exit). Each row shows the result; a failure says why on hover.
   */
  const check = async (ids: string[]) => {
    setChecking((c) => new Set([...c, ...ids]));
    const queue = [...ids];
    const worker = async () => {
      for (let id = queue.shift(); id; id = queue.shift()) {
        const result = await runCheck(() => call('proxies.test', { id }));
        setChecks((c) => ({ ...c, [id]: result }));
        setChecking((c) => {
          const next = new Set(c);
          next.delete(id);
          return next;
        });
        void refresh();
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  };

  const setDefault = async (id: string | null, done: string) => {
    try {
      const next = await call('settings.update', {
        section: 'network',
        patch: { defaultProxyId: id },
      });
      qc.setQueryData(keys.settings, next);
      notify.success(done);
    } catch (e) {
      notify.error(e instanceof ApiError ? e.message : t('settings.proxies.defaultFailed'));
      void refresh();
    }
  };

  const remove = async (p: PublicProxy) => {
    try {
      await call('proxies.delete', { id: p.id });
      notify.success(t('settings.proxies.deleted'), { description: proxyLabel(p) });
    } catch (e) {
      notify.error(e instanceof ApiError ? e.message : t('settings.proxies.deleteFailed'));
    }
    setDeleting(null);
    void refresh();
  };

  const removeSelected = async () => {
    if (!bulk) return;
    const ids = bulk.map((p) => p.id);
    try {
      const { deleted } = await call('proxies.deleteMany', { ids });
      notify.success(t('settings.proxies.deletedMany', { count: deleted }));
      setSelection(new Set());
    } catch (e) {
      notify.error(e instanceof ApiError ? e.message : t('settings.proxies.deleteManyFailed'));
    }
    setBulk(null);
    void refresh();
  };
  const plural = (n: number) => t('settings.proxies.count', { count: n });
  const bulkHasDefault = Boolean(bulk?.some((p) => p.id === net?.defaultProxyId));

  return (
    <div className="flex flex-col gap-5">
      {proxies.length ? (
        <SettingsGroup>
          <Field
            label={t('settings.proxies.default')}
            description={t('settings.proxies.defaultHint')}
            className="w-72"
          >
            <ProxySelect
              value={net?.defaultProxyId ?? NO_PROXY}
              onValueChange={(v) =>
                void setDefault(
                  v === NO_PROXY ? null : v,
                  v === NO_PROXY
                    ? t('settings.proxies.noDefault')
                    : t('settings.proxies.defaultChanged'),
                )
              }
              proxies={proxies}
            />
          </Field>
        </SettingsGroup>
      ) : null}
      <section
        aria-labelledby="saved-proxies-title"
        className={cn('flex flex-col gap-4', proxies.length && 'border-t border-border pt-5')}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 id="saved-proxies-title" className="text-body font-semibold text-fg">
              {t('settings.proxies.saved')}
            </h3>
            <p className="text-small text-muted">{t('settings.proxies.savedHint')}</p>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button icon={<ListPlus />} onClick={() => setImporting(true)}>
              {t('settings.proxies.importList')}
            </Button>
            <Button variant="primary" icon={<Plus />} onClick={() => setAdding(true)}>
              {t('settings.proxies.add')}
            </Button>
          </div>
        </div>
        {settings.isPending ? (
          <Skeleton className="h-11" />
        ) : proxies.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border-strong px-4 py-6 text-center text-body text-muted">
            {t('settings.proxies.empty')}
          </p>
        ) : (
          <>
            <Input
              aria-label={t('settings.proxies.search')}
              className="w-72"
              placeholder={t('settings.proxies.searchPlaceholder')}
              leadingIcon={<Search />}
              value={query}
              onChange={(e) => search(e.target.value)}
              trailing={
                query ? (
                  <IconButton
                    label={t('settings.proxies.clearSearch')}
                    icon={<X />}
                    size="sm"
                    onClick={() => search('')}
                  />
                ) : null
              }
            />
            {matching.length === 0 ? (
              <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border-strong px-4 py-6 text-center">
                <p className="text-body text-muted">
                  {t('settings.proxies.noMatch', { query: query.trim() })}
                </p>
                <Button size="sm" onClick={() => search('')}>
                  {t('settings.proxies.clearSearch')}
                </Button>
              </div>
            ) : (
              <div className="overflow-hidden rounded-lg border border-border bg-surface">
                {/* Header: select the page, the count, and once something is selected the bulk
                    actions, in the same 40 px row so the list never moves. */}
                <div className="flex h-10 items-center gap-3 border-b border-border bg-surface-2/60 px-3 text-small text-muted">
                  <Checkbox
                    aria-label={t('settings.proxies.selectPage')}
                    checked={
                      pageSelected === 0
                        ? false
                        : pageSelected === visible.length
                          ? true
                          : 'indeterminate'
                    }
                    onCheckedChange={(on) =>
                      toggle(
                        visible.map((p) => p.id),
                        on && pageSelected < visible.length,
                      )
                    }
                  />
                  {selected.length ? (
                    <div role="status" className="flex min-w-0 flex-1 items-center gap-1">
                      <span className="me-1 font-medium text-fg tabular-nums">
                        {t('settings.proxies.selected', { count: selected.length })}
                      </span>
                      {selected.length < matching.length ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            toggle(
                              matching.map((p) => p.id),
                              true,
                            )
                          }
                        >
                          {t('settings.proxies.selectAll', { count: matching.length })}
                        </Button>
                      ) : null}
                      <Button size="sm" variant="ghost" onClick={() => setSelection(new Set())}>
                        {t('settings.proxies.clearSelection')}
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        icon={<Trash2 />}
                        className="ms-auto"
                        onClick={() => setBulk(selected)}
                      >
                        {t('settings.proxies.deleteSelected', { count: selected.length })}
                      </Button>
                    </div>
                  ) : (
                    <span>
                      {query.trim()
                        ? t('settings.proxies.matchCount', {
                            count: matching.length,
                            total: proxies.length,
                          })
                        : plural(proxies.length)}
                    </span>
                  )}
                </div>
                <ul
                  aria-label={t('settings.proxies.saved')}
                  className="flex flex-col divide-y divide-border"
                >
                  {visible.map((p) => {
                    const label = proxyLabel(p);
                    const isDefault = net?.defaultProxyId === p.id;
                    const items: Array<MenuItem | 'separator'> = [
                      isDefault
                        ? {
                            label: t('settings.proxies.clearDefault'),
                            onSelect: () => void setDefault(null, t('settings.proxies.noDefault')),
                          }
                        : {
                            label: t('settings.proxies.setDefault'),
                            icon: <Star />,
                            onSelect: () =>
                              void setDefault(
                                p.id,
                                t('settings.proxies.isDefault', { name: label }),
                              ),
                          },
                      'separator',
                      {
                        label: t('settings.proxies.deleteMenu'),
                        icon: <Trash2 />,
                        danger: true,
                        onSelect: () => setDeleting(p),
                      },
                    ];
                    const isSelected = selection.has(p.id);
                    return (
                      <li
                        key={p.id}
                        className={cn(
                          'flex min-h-14 items-center gap-3 px-3 py-2',
                          isSelected && 'bg-accent-soft/50',
                        )}
                      >
                        <Checkbox
                          aria-label={t('settings.proxies.select', { name: label })}
                          checked={isSelected}
                          onCheckedChange={(on) => toggle([p.id], on)}
                        />
                        <div className="flex min-w-0 flex-1 flex-col">
                          <span className="flex min-w-0 items-center gap-2">
                            <TruncatedText className="text-body font-medium text-fg">
                              {label}
                            </TruncatedText>
                            {isDefault ? (
                              <Badge tone="accent">{t('settings.proxies.defaultBadge')}</Badge>
                            ) : null}
                          </span>
                          <TruncatedText className="font-mono text-small text-muted">
                            {proxyAddress(p)}
                            {p.username ? ` · ${p.username}` : ''}
                          </TruncatedText>
                        </div>
                        <ProxyRegion
                          location={p.location}
                          checking={checking.has(p.id)}
                          failed={checks[p.id]?.state === 'failed'}
                        />
                        <ProxyCheckResult check={checks[p.id] ?? null} copyPrefix={label} />
                        <Button
                          size="sm"
                          icon={<PlugZap />}
                          aria-label={t('settings.proxies.testName', { name: label })}
                          loading={checking.has(p.id)}
                          onClick={() => void check([p.id])}
                        >
                          {t('settings.proxies.test')}
                        </Button>
                        <IconButton
                          label={t('settings.proxies.edit', { name: label })}
                          icon={<Pencil />}
                          size="sm"
                          onClick={() => setEditing(p)}
                        />
                        <DropdownMenu
                          items={items}
                          trigger={
                            <IconButton
                              label={t('settings.proxies.more', { name: label })}
                              icon={<MoreHorizontal />}
                              size="sm"
                            />
                          }
                        />
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            {matching.length > PAGE_SIZES[0] ? (
              <Pagination
                label={t('settings.proxies.pages')}
                sizeLabel={t('settings.proxies.perPage')}
                page={current}
                pageSize={pageSize}
                total={matching.length}
                onPageChange={setPage}
                onPageSizeChange={(size) => {
                  // Keep the first row in view at the new size.
                  setPage(pageOf((current - 1) * pageSize, size));
                  setPageSize(size);
                }}
              />
            ) : null}
            <p className="text-small text-muted">{t('settings.proxies.testNote')}</p>
          </>
        )}
      </section>
      <ProxyDialog
        open={adding || editing !== null}
        proxy={editing}
        onClose={(saved) => {
          // A new proxy goes to the end of the list: clear the search and show its page.
          if (saved && adding) {
            search('');
            setPage(pageOf(proxies.length, pageSize));
          }
          setAdding(false);
          setEditing(null);
          if (saved) void refresh();
          if (saved && !saved.location) void check([saved.id]);
        }}
      />
      <ImportProxiesDialog
        open={importing}
        saved={proxies}
        onClose={(created) => {
          setImporting(false);
          if (created) {
            // Imported proxies are appended: clear the search and show the page where they start.
            if (created.length) {
              search('');
              setPage(pageOf(proxies.length, pageSize));
            }
            void refresh();
            void check(created.map((p) => p.id));
          }
        }}
      />
      <Dialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t('settings.proxies.deleteTitle')}
        description={
          deleting ? t('settings.proxies.deleteHint', { name: proxyLabel(deleting) }) : undefined
        }
        footer={
          <>
            <Button onClick={() => setDeleting(null)}>{t('settings.proxies.keep')}</Button>
            <Button variant="danger" onClick={() => deleting && void remove(deleting)}>
              {t('common.delete')}
            </Button>
          </>
        }
      />
      <Dialog
        open={bulk !== null}
        onOpenChange={(o) => !o && setBulk(null)}
        title={t('settings.proxies.deleteManyTitle', { count: bulk?.length ?? 0 })}
        description={[
          bulk?.length === proxies.length
            ? t('settings.proxies.deleteAll')
            : t('settings.proxies.deleteSome', { count: bulk?.length ?? 0, total: proxies.length }),
          bulkHasDefault ? t('settings.proxies.deleteHasDefault') : '',
          t('settings.proxies.deleteManyHint'),
        ]
          .filter(Boolean)
          .join(' ')}
        footer={
          <>
            <Button onClick={() => setBulk(null)}>{t('settings.proxies.keepThem')}</Button>
            <Button variant="danger" onClick={() => void removeSelected()}>
              {t('settings.proxies.deleteCount', { count: bulk?.length ?? 0 })}
            </Button>
          </>
        }
      />
    </div>
  );
}
