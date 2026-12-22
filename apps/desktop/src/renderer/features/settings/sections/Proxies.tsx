import { proxyLabel, type ProxyLocation, type PublicProxy } from '@scrapper/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { Globe, ListPlus, MoreHorizontal, Pencil, PlugZap, Plus, Star, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { countryName, Flag } from '../../../components/ui/flag';
import { Spinner } from '../../../components/ui/spinner';
import { Tooltip } from '../../../components/ui/tooltip';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Dialog } from '../../../components/ui/dialog';
import { IconButton } from '../../../components/ui/icon-button';
import { Field } from '../../../components/ui/input';
import { DropdownMenu, type MenuItem } from '../../../components/ui/menu';
import { Skeleton } from '../../../components/ui/misc';
import { NO_PROXY, ProxySelect } from '../../proxies/ProxySelect';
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
  const cell = 'flex w-16 shrink-0 items-center gap-2 text-small';
  if (checking) {
    return (
      <span className={cn(cell, 'text-muted')}>
        <Spinner className="size-3.5" />
        <span className="sr-only">Checking where it exits</span>
      </span>
    );
  }
  if (!location) {
    const why = failed
      ? 'Where it exits is unknown: the last check failed.'
      : 'Where it exits is unknown: test the proxy to find out.';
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
          <span className="block opacity-70">Checked {checked}</span>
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
          {location.ip ? `, exit IP ${location.ip}` : ''}
        </span>
      </span>
    </Tooltip>
  );
}

/** Saved proxies: add (fields or a proxy string), edit, test, delete, and the default one. */
function ProxyList() {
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

  /** Paging: the page is clamped on every render, so deleting the last rows of a page is safe. */
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(PAGE_SIZES[0]);
  const current = Math.min(page, pageCount(proxies.length, pageSize));
  const visible = proxies.slice((current - 1) * pageSize, current * pageSize);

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
      notify.error(e instanceof ApiError ? e.message : "The default proxy couldn't be changed.");
      void refresh();
    }
  };

  const remove = async (p: PublicProxy) => {
    try {
      await call('proxies.delete', { id: p.id });
      notify.success('Proxy deleted', { description: proxyLabel(p) });
    } catch (e) {
      notify.error(e instanceof ApiError ? e.message : "The proxy couldn't be deleted.");
    }
    setDeleting(null);
    void refresh();
  };

  return (
    <div className="flex flex-col gap-5">
      {proxies.length ? (
        <SettingsGroup>
          <Field
            label="Default proxy"
            description="New captures start with it, and the text-rewrite service always uses it."
            className="w-72"
          >
            <ProxySelect
              value={net?.defaultProxyId ?? NO_PROXY}
              onValueChange={(v) =>
                void setDefault(
                  v === NO_PROXY ? null : v,
                  v === NO_PROXY ? 'No default proxy' : 'Default proxy changed',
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
              Saved proxies
            </h3>
            <p className="text-small text-muted">
              Pick one for each capture on the Capture screen.
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button icon={<ListPlus />} onClick={() => setImporting(true)}>
              Import list…
            </Button>
            <Button variant="primary" icon={<Plus />} onClick={() => setAdding(true)}>
              Add proxy
            </Button>
          </div>
        </div>
        {settings.isPending ? (
          <Skeleton className="h-11" />
        ) : proxies.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border-strong px-4 py-6 text-center text-body text-muted">
            No proxies yet, so captures go direct. Add one, or import a list or a CSV export.
          </p>
        ) : (
          <>
            <ul
              aria-label="Saved proxies"
              className="flex flex-col divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface"
            >
              {visible.map((p) => {
                const label = proxyLabel(p);
                const isDefault = net?.defaultProxyId === p.id;
                const items: Array<MenuItem | 'separator'> = [
                  isDefault
                    ? {
                        label: 'Clear default',
                        onSelect: () => void setDefault(null, 'No default proxy'),
                      }
                    : {
                        label: 'Set as default',
                        icon: <Star />,
                        onSelect: () => void setDefault(p.id, `${label} is the default`),
                      },
                  'separator',
                  {
                    label: 'Delete…',
                    icon: <Trash2 />,
                    danger: true,
                    onSelect: () => setDeleting(p),
                  },
                ];
                return (
                  <li key={p.id} className="flex min-h-14 items-center gap-3 px-3 py-2">
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate text-body font-medium text-fg">{label}</span>
                        {isDefault ? <Badge tone="accent">Default</Badge> : null}
                      </span>
                      <span className="truncate font-mono text-small text-muted">
                        {proxyAddress(p)}
                        {p.username ? ` · ${p.username}` : ''}
                      </span>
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
                      aria-label={`Test ${label}`}
                      loading={checking.has(p.id)}
                      onClick={() => void check([p.id])}
                    >
                      Test
                    </Button>
                    <IconButton
                      label={`Edit ${label}`}
                      icon={<Pencil />}
                      size="sm"
                      onClick={() => setEditing(p)}
                    />
                    <DropdownMenu
                      items={items}
                      trigger={
                        <IconButton
                          label={`More actions for ${label}`}
                          icon={<MoreHorizontal />}
                          size="sm"
                        />
                      }
                    />
                  </li>
                );
              })}
            </ul>
            {proxies.length > PAGE_SIZES[0] ? (
              <Pagination
                label="Saved proxies pages"
                itemsLabel="proxies"
                page={current}
                pageSize={pageSize}
                total={proxies.length}
                onPageChange={setPage}
                onPageSizeChange={(size) => {
                  // Keep the first row in view at the new size.
                  setPage(pageOf((current - 1) * pageSize, size));
                  setPageSize(size);
                }}
              />
            ) : null}
            <p className="text-small text-muted">
              Test opens https://example.com through the proxy and gives up after 10 seconds, then
              asks ipinfo.io, through the same proxy, where it exits. New proxies are checked when
              they are saved.
            </p>
          </>
        )}
      </section>
      <ProxyDialog
        open={adding || editing !== null}
        proxy={editing}
        onClose={(saved) => {
          // A new proxy goes to the end of the list: show its page.
          if (saved && adding) setPage(pageOf(proxies.length, pageSize));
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
            // Imported proxies are appended: show the page where they start.
            if (created.length) setPage(pageOf(proxies.length, pageSize));
            void refresh();
            void check(created.map((p) => p.id));
          }
        }}
      />
      <Dialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this proxy?"
        description={
          deleting
            ? `${proxyLabel(deleting)}. Captures that used it can't be re-run with it.`
            : undefined
        }
        footer={
          <>
            <Button onClick={() => setDeleting(null)}>Keep proxy</Button>
            <Button variant="danger" onClick={() => deleting && void remove(deleting)}>
              Delete
            </Button>
          </>
        }
      />
    </div>
  );
}
