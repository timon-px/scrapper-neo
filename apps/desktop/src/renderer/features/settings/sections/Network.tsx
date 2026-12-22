import {
  defaultUserAgent as chromeUserAgent,
  proxyLabel,
  type PublicProxy,
} from '@scrapper/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { ListPlus, MoreHorizontal, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Dialog } from '../../../components/ui/dialog';
import { IconButton } from '../../../components/ui/icon-button';
import { Field, Textarea } from '../../../components/ui/input';
import { DropdownMenu, type MenuItem } from '../../../components/ui/menu';
import { Skeleton } from '../../../components/ui/misc';
import { Select } from '../../../components/ui/select';
import { Switch } from '../../../components/ui/switch';
import { notify } from '../../../components/ui/toast';
import { ApiError, call } from '../../../lib/api';
import { keys, useSettings } from '../../../lib/queries';
import { useSectionDraft } from '../draft';
import { NumberField, SettingsGroup } from '../fields';
import { ImportProxiesDialog } from '../ImportProxiesDialog';
import { ProxyDialog } from '../ProxyDialog';
import { ProxyTestButton } from '../ProxyTest';
import { SectionSkeleton } from '../SectionSkeleton';

const MiB = 1024 * 1024;

/** The default User-Agent (R4): Chrome on Windows with this Electron's Chrome major version. */
export function defaultUserAgent(ua = navigator.userAgent): string {
  return chromeUserAgent(/Chrome\/(\d+)/.exec(ua)?.[1] ?? '140');
}

export function NetworkSection() {
  const { draft, errors, set } = useSectionDraft('network');
  if (!draft) return <SectionSkeleton />;

  const num = (path: string) => (v: number, error: string | null) => set(path, v, { error });

  return (
    <div className="flex flex-col gap-5">
      <SettingsGroup>
        <Field
          label="User-Agent"
          error={errors.userAgent}
          description={
            <Button variant="link" onClick={() => set('userAgent', defaultUserAgent())}>
              Reset to default
            </Button>
          }
        >
          <Textarea
            rows={3}
            spellCheck={false}
            className="font-mono text-code"
            value={draft.userAgent}
            onChange={(e) => set('userAgent', e.target.value)}
          />
        </Field>
      </SettingsGroup>

      <SettingsGroup title="Requests">
        <div className="grid grid-cols-2 gap-4">
          <NumberField
            label="Request timeout (seconds)"
            value={draft.timeoutMs}
            scale={1000}
            min={5}
            max={120}
            error={errors.timeoutMs}
            onChange={num('timeoutMs')}
          />
          <NumberField
            label="Connection timeout (seconds)"
            value={draft.connectTimeoutMs}
            scale={1000}
            min={1}
            max={60}
            error={errors.connectTimeoutMs}
            onChange={num('connectTimeoutMs')}
          />
          <NumberField
            label="Retries"
            value={draft.retries}
            min={0}
            max={5}
            error={errors.retries}
            onChange={num('retries')}
          />
          <NumberField
            label="Downloads at the same time"
            value={draft.maxConcurrentDownloads}
            min={1}
            max={32}
            error={errors.maxConcurrentDownloads}
            onChange={num('maxConcurrentDownloads')}
          />
          <NumberField
            label="Downloads per host"
            value={draft.maxPerHost}
            min={1}
            max={16}
            error={errors.maxPerHost}
            onChange={num('maxPerHost')}
          />
        </div>
        <Switch
          checked={draft.sendReferer}
          onCheckedChange={(v) => set('sendReferer', v)}
          label="Send Referer"
          description="Tell servers which page an asset was requested from, like a browser does."
        />
      </SettingsGroup>

      <SettingsGroup title="Size limits">
        <div className="grid grid-cols-2 gap-4">
          <NumberField
            label="Page or stylesheet (MB)"
            value={draft.maxDocumentBytes}
            scale={MiB}
            min={1}
            max={1024}
            error={errors.maxDocumentBytes}
            onChange={num('maxDocumentBytes')}
          />
          <NumberField
            label="Other files (MB)"
            value={draft.maxAssetBytes}
            scale={MiB}
            min={1}
            max={4096}
            error={errors.maxAssetBytes}
            onChange={num('maxAssetBytes')}
          />
        </div>
      </SettingsGroup>

      <ProxyList />
    </div>
  );
}

const NO_PROXY = 'none';

/** The address of a saved proxy, as in a proxy string (without credentials). */
export function proxyAddress(p: Pick<PublicProxy, 'protocol' | 'host' | 'port'>): string {
  return `${p.protocol}://${p.host}:${p.port}`;
}

/** Saved proxies: add (fields or a proxy string), edit, test, delete, and the default one. */
function ProxyList() {
  const qc = useQueryClient();
  const settings = useSettings();
  const [editing, setEditing] = useState<PublicProxy | null>(null);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [deleting, setDeleting] = useState<PublicProxy | null>(null);
  const net = settings.data?.network;
  const proxies = net?.proxies ?? [];
  const refresh = () => qc.invalidateQueries({ queryKey: keys.settings });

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
    <SettingsGroup
      title="Proxies"
      description="Save proxies here, then pick one for each capture on the Capture screen."
    >
      {settings.isPending ? (
        <Skeleton className="h-11" />
      ) : proxies.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border-strong px-4 py-5 text-center text-body text-muted">
          No proxies yet. Captures go direct.
        </p>
      ) : (
        <>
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
                { value: NO_PROXY, label: 'No proxy' },
                ...proxies.map((p) => ({ value: p.id, label: proxyLabel(p) })),
              ]}
            />
          </Field>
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
                  <ProxyTestButton
                    size="sm"
                    label={`Test ${label}`}
                    run={() => call('proxies.test', { id: p.id })}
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
        </>
      )}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          <Button icon={<Plus />} onClick={() => setAdding(true)}>
            Add proxy
          </Button>
          <Button icon={<ListPlus />} onClick={() => setImporting(true)}>
            Import list…
          </Button>
        </div>
        <p className="text-small text-muted">
          Test opens https://example.com through the proxy and gives up after 10 seconds.
        </p>
      </div>
      <ProxyDialog
        open={adding || editing !== null}
        proxy={editing}
        onClose={(saved) => {
          setAdding(false);
          setEditing(null);
          if (saved) void refresh();
        }}
      />
      <ImportProxiesDialog
        open={importing}
        saved={proxies}
        onClose={(imported) => {
          setImporting(false);
          if (imported) void refresh();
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
    </SettingsGroup>
  );
}
