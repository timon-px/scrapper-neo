import type {
  JobType,
  Preset,
  ScrapeOptions,
  TransformFlags,
  UniqueizeOptions,
} from '@scrapper/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { MoreHorizontal, Pencil, Star, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Dialog } from '../../../components/ui/dialog';
import { Drawer } from '../../../components/ui/drawer';
import { IconButton } from '../../../components/ui/icon-button';
import { Field, Input } from '../../../components/ui/input';
import { DropdownMenu, type MenuItem } from '../../../components/ui/menu';
import { Skeleton } from '../../../components/ui/misc';
import { Segmented } from '../../../components/ui/segmented';
import { notify } from '../../../components/ui/toast';
import { ApiError, call } from '../../../lib/api';
import { IS_FULL } from '../../../lib/edition';
import { keys, usePresets, useSettings } from '../../../lib/queries';
import { TransformGroups } from '../../uniqueize/TransformGroups';
import { SettingsGroup } from '../fields';
import { ScrapeOptionFields } from './Defaults';

const TITLES: Record<JobType, string> = {
  scrape: 'Capture presets',
  uniqueize: 'Uniqueize presets',
};

export function PresetsSection() {
  return (
    <div className="flex flex-col gap-5">
      {IS_FULL ? <PresetList type="scrape" /> : null}
      <PresetList type="uniqueize" />
    </div>
  );
}

function PresetList({ type }: { type: JobType }) {
  const qc = useQueryClient();
  const presets = usePresets(type);
  const [renaming, setRenaming] = useState<Preset | null>(null);
  const [editing, setEditing] = useState<Preset | null>(null);
  const [deleting, setDeleting] = useState<Preset | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: keys.presets(type) });

  const update = async (p: Preset, patch: { isDefault?: boolean }, done: string) => {
    try {
      await call('presets.update', { id: p.id, ...patch });
      notify.success(done);
    } catch (e) {
      notify.error(e instanceof ApiError ? e.message : "The preset couldn't be changed.");
    }
    void refresh();
  };

  const remove = async (p: Preset) => {
    try {
      await call('presets.delete', { id: p.id });
      notify.success('Preset deleted', { description: p.name });
    } catch (e) {
      notify.error(e instanceof ApiError ? e.message : "The preset couldn't be deleted.");
    }
    setDeleting(null);
    void refresh();
  };

  return (
    <SettingsGroup title={TITLES[type]}>
      {presets.isPending ? (
        <Skeleton className="h-11" />
      ) : !presets.data?.length ? (
        <p className="rounded-lg border border-dashed border-border-strong px-4 py-5 text-center text-body text-muted">
          No presets yet. Use “Save as preset…” on the {type === 'scrape' ? 'Capture' : 'Uniqueize'}{' '}
          screen.
        </p>
      ) : (
        <ul
          aria-label={TITLES[type]}
          className="flex flex-col divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface"
        >
          {presets.data.map((p) => {
            const items: Array<MenuItem | 'separator'> = [
              p.isDefault
                ? {
                    label: 'Clear default',
                    onSelect: () => void update(p, { isDefault: false }, 'Default cleared'),
                  }
                : {
                    label: 'Set as default',
                    icon: <Star />,
                    onSelect: () => void update(p, { isDefault: true }, `${p.name} is the default`),
                  },
              { label: 'Rename…', onSelect: () => setRenaming(p) },
              'separator',
              { label: 'Delete…', icon: <Trash2 />, danger: true, onSelect: () => setDeleting(p) },
            ];
            return (
              <li key={p.id} className="flex h-11 items-center gap-3 px-3">
                <span className="min-w-0 flex-1 truncate text-body font-medium text-fg">
                  {p.name}
                </span>
                {p.isDefault ? <Badge tone="accent">Default</Badge> : null}
                <IconButton
                  label={`Edit ${p.name}`}
                  icon={<Pencil />}
                  size="sm"
                  onClick={() => setEditing(p)}
                />
                <DropdownMenu
                  items={items}
                  trigger={
                    <IconButton
                      label={`More actions for ${p.name}`}
                      icon={<MoreHorizontal />}
                      size="sm"
                    />
                  }
                />
              </li>
            );
          })}
        </ul>
      )}
      <RenameDialog
        preset={renaming}
        onClose={(changed) => {
          setRenaming(null);
          if (changed) void refresh();
        }}
      />
      <EditDrawer
        preset={editing}
        onClose={(changed) => {
          setEditing(null);
          if (changed) void refresh();
        }}
      />
      <Dialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this preset?"
        description={deleting?.name}
        footer={
          <>
            <Button onClick={() => setDeleting(null)}>Keep preset</Button>
            <Button variant="danger" onClick={() => deleting && void remove(deleting)}>
              Delete
            </Button>
          </>
        }
      />
    </SettingsGroup>
  );
}

function RenameDialog({
  preset,
  onClose,
}: {
  preset: Preset | null;
  onClose: (changed: boolean) => void;
}) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [shownFor, setShownFor] = useState<Preset | null>(null);
  if (preset !== shownFor) {
    setShownFor(preset);
    setName(preset?.name ?? '');
    setError(null);
  }
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!preset) return;
    if (!name.trim()) return setError('Enter a name for the preset.');
    setSaving(true);
    try {
      await call('presets.update', { id: preset.id, name: name.trim() });
      onClose(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The preset couldn't be renamed.");
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog
      open={preset !== null}
      onOpenChange={(o) => !o && onClose(false)}
      title="Rename preset"
      size="confirm"
    >
      <form onSubmit={(e) => void save(e)} className="flex flex-col gap-4">
        <Field label="Name" error={error}>
          <Input
            value={name}
            maxLength={60}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
          />
        </Field>
        <div className="flex justify-end gap-2">
          <Button onClick={() => onClose(false)}>Cancel</Button>
          <Button type="submit" variant="primary" loading={saving}>
            Rename
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Preset editing reuses the option forms of the Capture and Uniqueize screens. */
function EditDrawer({
  preset,
  onClose,
}: {
  preset: Preset | null;
  onClose: (changed: boolean) => void;
}) {
  const settings = useSettings();
  const [options, setOptions] = useState<ScrapeOptions | UniqueizeOptions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [shownFor, setShownFor] = useState<Preset | null>(null);
  if (preset !== shownFor) {
    setShownFor(preset);
    setOptions(preset?.options ?? null);
    setError(null);
  }
  const placeholder = options?.linkPlaceholder ?? '';
  const placeholderError =
    placeholder.length < 1 || placeholder.length > 200
      ? 'Enter a placeholder of 1 to 200 characters'
      : undefined;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!preset || !options || placeholderError) return;
    setSaving(true);
    try {
      await call('presets.update', { id: preset.id, options });
      notify.success('Preset saved', { description: preset.name });
      onClose(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The preset couldn't be saved.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer
      open={preset !== null}
      onOpenChange={(o) => !o && onClose(false)}
      title={preset ? `Edit “${preset.name}”` : 'Edit preset'}
      footer={
        <>
          <Button onClick={() => onClose(false)}>Cancel</Button>
          <Button type="submit" form="edit-preset" variant="primary" loading={saving}>
            Save preset
          </Button>
        </>
      }
    >
      <form id="edit-preset" onSubmit={(e) => void save(e)} className="flex flex-col gap-5">
        {error ? <p className="text-small text-danger">{error}</p> : null}
        {IS_FULL && preset && options && preset.type === 'scrape' ? (
          <ScrapeOptionFields
            options={options as ScrapeOptions}
            placeholderError={placeholderError}
            onChange={(key, value) => setOptions((o) => (o ? { ...o, [key]: value } : o))}
          />
        ) : null}
        {preset && options && preset.type === 'uniqueize' ? (
          <>
            <TransformGroups
              columns={1}
              transforms={(options as UniqueizeOptions).transforms}
              linkPlaceholder={placeholder}
              placeholderError={placeholderError}
              textRewriteAvailable={settings.data?.experimental.textRewrite.enabled ?? false}
              onTransform={(key: keyof TransformFlags, v) =>
                setOptions((o) =>
                  o ? { ...o, transforms: { ...(o as UniqueizeOptions).transforms, [key]: v } } : o,
                )
              }
              onPlaceholder={(v) => setOptions((o) => (o ? { ...o, linkPlaceholder: v } : o))}
            />
            <div className="flex flex-col gap-1.5">
              <span className="text-body font-medium text-fg">If a file already exists</span>
              <Segmented<UniqueizeOptions['onCollision']>
                aria-label="If a file already exists"
                className="self-start"
                value={(options as UniqueizeOptions).onCollision}
                onValueChange={(v) => setOptions((o) => (o ? { ...o, onCollision: v } : o))}
                options={[
                  { value: 'overwrite', label: 'Overwrite' },
                  { value: 'suffix', label: 'Add number' },
                ]}
              />
            </div>
          </>
        ) : null}
      </form>
    </Drawer>
  );
}
