import {
  BUILTIN_PRESET_NAME,
  DEFAULT_UNIQUEIZE_OPTIONS,
  sameOptions,
  type JobType,
  type Preset,
  type ScrapeOptions,
  type UniqueizeOptions,
} from '@scrapper/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { Copy, Eye, Lock, MoreHorizontal, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Dialog } from '../../components/ui/dialog';
import { Drawer } from '../../components/ui/drawer';
import { IconButton } from '../../components/ui/icon-button';
import { Field, Input } from '../../components/ui/input';
import { DropdownMenu, type MenuItem } from '../../components/ui/menu';
import { Skeleton } from '../../components/ui/misc';
import { notify } from '../../components/ui/toast';
import { ApiError, call } from '../../lib/api';
import { keys, usePresets } from '../../lib/queries';
import { uniqueizeOptionsError } from '../uniqueize/ChangeFields';
import { placeholderError, ScrapeOptionFields, UniqueizeOptionFields } from './OptionFields';
import { TruncatedText } from '../../components/ui/truncated-text';

const JOB_NOUN: Record<JobType, string> = { scrape: 'captures', uniqueize: 'uniqueize jobs' };

/** One line on what a preset does, so presets can be told apart without opening them. */
export function presetSummary(p: Pick<Preset, 'type' | 'options'>): string {
  if (p.type === 'scrape') {
    const o = p.options as ScrapeOptions;
    return [
      o.stripTrackers ? 'Strips trackers' : 'Keeps trackers',
      o.replaceLinks ? `Links → ${o.linkPlaceholder}` : 'Keeps links',
      ...(o.computedStyles ? ['Computed styles'] : []),
    ].join(' · ');
  }
  const o = p.options as UniqueizeOptions;
  return [
    ...(o.transforms.colorJitter ? ['Colour shift'] : []),
    ...(o.transforms.homoglyphs ? ['Look-alike characters'] : []),
    ...(sameOptions(o.advanced, DEFAULT_UNIQUEIZE_OPTIONS.advanced) ? [] : ['Custom advanced']),
    o.onCollision === 'overwrite' ? 'Replaces results' : 'Numbers new results',
  ].join(' · ');
}

/** What the editor drawer shows: the built-in preset (read-only), a preset to edit, or a new one. */
type Editing =
  | { kind: 'view'; preset: Preset }
  | { kind: 'edit'; preset: Preset }
  | { kind: 'create'; type: JobType; name: string; options: Preset['options'] };

/**
 * PRE: the presets of one type. The built-in "Default" comes first and can only be viewed and
 * duplicated; custom presets can be edited (name and options), duplicated and deleted. Any of
 * them can be the one new jobs start with.
 */
export function PresetList({ type }: { type: JobType }) {
  const qc = useQueryClient();
  const presets = usePresets(type);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [deleting, setDeleting] = useState<Preset | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: keys.presets(type) });
  const builtin = presets.data?.find((p) => p.builtIn);

  const duplicate = (p: Preset) => {
    const taken = new Set(presets.data?.map((x) => x.name.toLowerCase()));
    const base = p.builtIn ? 'My preset' : `${p.name} copy`;
    let name = base.slice(0, 60);
    for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${base} ${i}`.slice(0, 60);
    setEditing({ kind: 'create', type, name, options: structuredClone(p.options) });
  };

  const startWith = async (p: Preset) => {
    try {
      await call('presets.update', { id: p.id, isStart: true });
      notify.success(`New ${JOB_NOUN[type]} start with “${p.name}”`);
    } catch (e) {
      notify.error(e instanceof ApiError ? e.message : "The preset couldn't be chosen.");
    }
    void refresh();
  };

  const remove = async (p: Preset) => {
    try {
      await call('presets.delete', { id: p.id });
      notify.success('Preset deleted', {
        description: p.isStart ? `New ${JOB_NOUN[type]} start with “Default” again.` : p.name,
      });
    } catch (e) {
      notify.error(e instanceof ApiError ? e.message : "The preset couldn't be deleted.");
    }
    setDeleting(null);
    void refresh();
  };

  const title = type === 'scrape' ? 'Capture presets' : 'Uniqueize presets';
  return (
    <section aria-labelledby={`${type}-presets-title`} className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id={`${type}-presets-title`} className="text-body font-semibold text-fg">
            Presets
          </h3>
          <p className="text-small text-muted">
            “{BUILTIN_PRESET_NAME}” is built in and can’t be changed; duplicate it to make your own.
          </p>
        </div>
        <Button
          icon={<Plus />}
          disabled={!builtin}
          onClick={() => builtin && duplicate(builtin)}
          className="shrink-0"
        >
          New preset
        </Button>
      </div>
      {presets.isPending ? (
        <Skeleton className="h-28" />
      ) : (
        <ul
          aria-label={title}
          className="flex flex-col divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface"
        >
          {(presets.data ?? []).map((p) => {
            const items: Array<MenuItem | 'separator'> = [
              ...(p.isStart
                ? []
                : [
                    {
                      label: `Use for new ${JOB_NOUN[type]}`,
                      icon: <Star />,
                      onSelect: () => void startWith(p),
                    },
                  ]),
              { label: 'Duplicate…', icon: <Copy />, onSelect: () => duplicate(p) },
              ...(p.builtIn
                ? []
                : [
                    'separator' as const,
                    {
                      label: 'Delete…',
                      icon: <Trash2 />,
                      danger: true,
                      onSelect: () => setDeleting(p),
                    },
                  ]),
            ];
            return (
              <li key={p.id} className="flex min-h-14 items-center gap-3 px-3 py-2">
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="flex min-w-0 items-center gap-2">
                    {p.builtIn ? (
                      <Lock aria-hidden className="size-3.5 shrink-0 text-muted" />
                    ) : null}
                    <TruncatedText className="text-body font-medium text-fg">
                      {p.name}
                    </TruncatedText>
                    {p.builtIn ? <Badge>Built-in</Badge> : null}
                    {p.isStart ? <Badge tone="accent">New {JOB_NOUN[type]}</Badge> : null}
                  </span>
                  <TruncatedText className="text-small text-muted">
                    {presetSummary(p)}
                  </TruncatedText>
                </div>
                {p.builtIn ? (
                  <IconButton
                    label={`View ${p.name}`}
                    icon={<Eye />}
                    size="sm"
                    onClick={() => setEditing({ kind: 'view', preset: p })}
                  />
                ) : (
                  <IconButton
                    label={`Edit ${p.name}`}
                    icon={<Pencil />}
                    size="sm"
                    onClick={() => setEditing({ kind: 'edit', preset: p })}
                  />
                )}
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
      <PresetEditor
        editing={editing}
        onDuplicate={(p) => duplicate(p)}
        onClose={(changed) => {
          setEditing(null);
          if (changed) void refresh();
        }}
      />
      <Dialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this preset?"
        description={
          deleting?.isStart
            ? `${deleting.name}. New ${JOB_NOUN[type]} will start with “Default”.`
            : deleting?.name
        }
        footer={
          <>
            <Button onClick={() => setDeleting(null)}>Keep preset</Button>
            <Button variant="danger" onClick={() => deleting && void remove(deleting)}>
              Delete
            </Button>
          </>
        }
      />
    </section>
  );
}

/** The preset drawer: view the built-in preset, or edit/create a custom one (name and options). */
function PresetEditor({
  editing,
  onClose,
  onDuplicate,
}: {
  editing: Editing | null;
  onClose: (changed: boolean) => void;
  onDuplicate: (p: Preset) => void;
}) {
  const [name, setName] = useState('');
  const [options, setOptions] = useState<Preset['options'] | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [shownFor, setShownFor] = useState<Editing | null>(null);
  if (editing !== shownFor) {
    setShownFor(editing);
    setName(editing ? (editing.kind === 'create' ? editing.name : editing.preset.name) : '');
    setOptions(
      editing ? (editing.kind === 'create' ? editing.options : editing.preset.options) : null,
    );
    setNameError(null);
    setError(null);
  }
  const type = editing ? (editing.kind === 'create' ? editing.type : editing.preset.type) : null;
  const readOnly = editing?.kind === 'view';
  // The options are checked for their own type only (both are briefly null on close).
  const invalid = !options
    ? undefined
    : type === 'scrape'
      ? placeholderError((options as ScrapeOptions).linkPlaceholder)
      : type === 'uniqueize'
        ? uniqueizeOptionsError(options as UniqueizeOptions)
        : undefined;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing || readOnly || !options || !type) return;
    if (!name.trim()) return setNameError('Enter a name for the preset.');
    if (invalid) return;
    setSaving(true);
    try {
      const saved =
        editing.kind === 'create'
          ? await call('presets.create', { type, name: name.trim(), options })
          : await call('presets.update', { id: editing.preset.id, name: name.trim(), options });
      notify.success(editing.kind === 'create' ? 'Preset created' : 'Preset saved', {
        description: saved.name,
      });
      onClose(true);
    } catch (err) {
      if (err instanceof ApiError && err.issues.some((i) => i.path[0] === 'name')) {
        setNameError(err.message);
      } else {
        setError(err instanceof ApiError ? err.message : "The preset couldn't be saved.");
      }
    } finally {
      setSaving(false);
    }
  };

  const title = !editing
    ? 'Preset'
    : editing.kind === 'view'
      ? `“${editing.preset.name}” preset`
      : editing.kind === 'edit'
        ? `Edit “${editing.preset.name}”`
        : 'New preset';
  return (
    <Drawer
      open={editing !== null}
      onOpenChange={(o) => !o && onClose(false)}
      title={title}
      {...(readOnly
        ? { description: 'Built in and read-only. Duplicate it to make a preset you can change.' }
        : {})}
      footer={
        readOnly ? (
          <>
            <Button onClick={() => onClose(false)}>Close</Button>
            <Button
              variant="primary"
              icon={<Copy />}
              onClick={() => editing?.kind === 'view' && onDuplicate(editing.preset)}
            >
              Duplicate
            </Button>
          </>
        ) : (
          <>
            <Button onClick={() => onClose(false)}>Cancel</Button>
            <Button type="submit" form="preset-editor" variant="primary" loading={saving}>
              {editing?.kind === 'create' ? 'Create preset' : 'Save preset'}
            </Button>
          </>
        )
      }
    >
      <form id="preset-editor" onSubmit={(e) => void save(e)} className="flex flex-col gap-6">
        {error ? <p className="text-small text-danger">{error}</p> : null}
        {readOnly ? null : (
          <Field label="Name" error={nameError}>
            <Input
              value={name}
              maxLength={60}
              onChange={(e) => {
                setName(e.target.value);
                setNameError(null);
              }}
            />
          </Field>
        )}
        {options && type === 'scrape' ? (
          <ScrapeOptionFields
            options={options as ScrapeOptions}
            disabled={readOnly}
            onChange={setOptions}
          />
        ) : null}
        {options && type === 'uniqueize' ? (
          <UniqueizeOptionFields
            options={options as UniqueizeOptions}
            disabled={readOnly}
            onChange={setOptions}
          />
        ) : null}
      </form>
    </Drawer>
  );
}
