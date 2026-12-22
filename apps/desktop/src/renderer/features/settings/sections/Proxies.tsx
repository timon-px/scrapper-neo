import {
  proxyLabel,
  type ProxyLocation,
  type ProxyRegionDisplay,
  type PublicProxy,
} from '@scrapper/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { Globe, ListPlus, MoreHorizontal, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { countryName, Flag, proxyOptionIcon } from '../../../components/ui/flag';
import { Spinner } from '../../../components/ui/spinner';
import { Tooltip } from '../../../components/ui/tooltip';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Dialog } from '../../../components/ui/dialog';
import { IconButton } from '../../../components/ui/icon-button';
import { Field } from '../../../components/ui/input';
import { DropdownMenu, type MenuItem } from '../../../components/ui/menu';
import { Skeleton } from '../../../components/ui/misc';
import { Segmented } from '../../../components/ui/segmented';
import { Select } from '../../../components/ui/select';
import { notify } from '../../../components/ui/toast';
import { ApiError, call } from '../../../lib/api';
import { formatRelative } from '../../../lib/format';
import { cn } from '../../../lib/utils';
import { keys, useSettings } from '../../../lib/queries';
import { SettingsGroup } from '../fields';
import { ImportProxiesDialog } from '../ImportProxiesDialog';
import { ProxyDialog } from '../ProxyDialog';
import { ProxyTestButton } from '../ProxyTest';

/** Settings → Proxies: the saved proxies and the default one. */
export function ProxiesSection() {
  return <ProxyList />;
}

const NO_PROXY = 'none';

/** The address of a saved proxy, as in a proxy string (without credentials). */
export function proxyAddress(p: Pick<PublicProxy, 'protocol' | 'host' | 'port'>): string {
  return `${p.protocol}://${p.host}:${p.port}`;
}

/** "Hesse, Germany"; the country alone when the region is missing or repeats it. */
export function regionText(l: Pick<ProxyLocation, 'country' | 'region'>): string {
  const country = countryName(l.country);
  return l.region && l.region !== country ? `${l.region}, ${country}` : country;
}

/**
 * The proxy-list column: flag and the country code ("DE") or the region ("Hesse, Germany"), as
 * Settings → Proxies chooses; city, exit IP and check date in a tooltip.
 */
function ProxyRegion({
  location,
  checking,
  display,
}: {
  location?: ProxyLocation;
  checking: boolean;
  display: ProxyRegionDisplay;
}) {
  const cell = cn(
    'flex shrink-0 items-center gap-2 text-small',
    display === 'full' ? 'w-44 max-[1100px]:w-36' : 'w-28',
  );
  if (checking) {
    return (
      <span className={cn(cell, 'text-muted')}>
        <Spinner className="size-3.5" />
        Checking…
      </span>
    );
  }
  if (!location) {
    return (
      <span className={cn(cell, 'text-muted')}>
        <Globe aria-hidden className="size-4 shrink-0" />
        Not checked
      </span>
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
        {display === 'full' ? (
          <span className="truncate">{regionText(location)}</span>
        ) : (
          <>
            <span aria-hidden className="font-medium tabular-nums">
              {location.country}
            </span>
            <span className="sr-only">{regionText(location)}</span>
          </>
        )}
        {/* The tooltip's details, for screen readers (the tooltip opens on hover). */}
        <span className="sr-only">
          {location.city ? `, ${location.city}` : ''}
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
  const [checking, setChecking] = useState<ReadonlySet<string>>(new Set());
  const net = settings.data?.network;
  const proxies = net?.proxies ?? [];
  const refresh = () => qc.invalidateQueries({ queryKey: keys.settings });

  /**
   * Finds where new or changed proxies exit (a test through each, three at a time). Failures stay
   * "Not checked"; the row's Test button says why.
   */
  const locate = async (ids: string[]) => {
    setChecking((c) => new Set([...c, ...ids]));
    const queue = [...ids];
    const worker = async () => {
      for (let id = queue.shift(); id; id = queue.shift()) {
        await call('proxies.test', { id }).catch(() => undefined);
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

  const regionDisplay = net?.proxyRegionDisplay ?? 'code';
  const setRegionDisplay = async (value: ProxyRegionDisplay) => {
    try {
      qc.setQueryData(
        keys.settings,
        await call('settings.update', {
          section: 'network',
          patch: { proxyRegionDisplay: value },
        }),
      );
    } catch (e) {
      notify.error(e instanceof ApiError ? e.message : "The setting couldn't be saved.");
      void refresh();
    }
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
            <Select
              value={net?.defaultProxyId ?? NO_PROXY}
              onValueChange={(v) =>
                void setDefault(
                  v === NO_PROXY ? null : v,
                  v === NO_PROXY ? 'No default proxy' : 'Default proxy changed',
                )
              }
              options={[
                { value: NO_PROXY, label: 'No proxy', icon: proxyOptionIcon(null) },
                ...proxies.map((p) => ({
                  value: p.id,
                  label: proxyLabel(p),
                  icon: proxyOptionIcon(p.location?.country),
                })),
              ]}
            />
          </Field>
          <Field
            label="Show where proxies exit as"
            description="The full place is always in the tooltip."
          >
            <Segmented
              aria-label="Show where proxies exit as"
              className="self-start"
              value={regionDisplay}
              onValueChange={(v) => void setRegionDisplay(v)}
              options={[
                { value: 'code', label: 'Country code' },
                { value: 'full', label: 'Country and region' },
              ]}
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
              {proxies.map((p) => {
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
                      display={regionDisplay}
                    />
                    <ProxyTestButton
                      size="sm"
                      label={`Test ${label}`}
                      run={async () => {
                        const r = await call('proxies.test', { id: p.id });
                        void refresh();
                        return r;
                      }}
                    />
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
          setAdding(false);
          setEditing(null);
          if (saved) void refresh();
          if (saved && !saved.location) void locate([saved.id]);
        }}
      />
      <ImportProxiesDialog
        open={importing}
        saved={proxies}
        onClose={(created) => {
          setImporting(false);
          if (created) {
            void refresh();
            void locate(created.map((p) => p.id));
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
