import type { Preset, TransformFlags, UniqueizeOptions } from '@scrapper/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import {
  ArrowRight,
  Check,
  ChevronDown,
  FileCode2,
  FolderOpen,
  Info,
  Shuffle,
  TriangleAlert,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardHeader } from '../../components/ui/card';
import { IconButton } from '../../components/ui/icon-button';
import { Field, Input } from '../../components/ui/input';
import { DropdownMenu, type MenuItem } from '../../components/ui/menu';
import { Page, PageHeader, Skeleton } from '../../components/ui/misc';
import { Segmented } from '../../components/ui/segmented';
import { Spinner } from '../../components/ui/spinner';
import { Switch } from '../../components/ui/switch';
import { PathText, TBody, Td, Th, THead, Table, Tr } from '../../components/ui/table';
import { notify } from '../../components/ui/toast';
import { ApiError, call } from '../../lib/api';
import { formatBytes } from '../../lib/format';
import { keys, usePresets, useSettings } from '../../lib/queries';
import { useShortcuts } from '../../lib/shortcuts';
import { cn } from '../../lib/utils';
import { SavePresetDialog } from '../presets/SavePresetDialog';
import {
  DUPLICATE_MS,
  MAX_FILES,
  partitionNew,
  rowStatus,
  splitPath,
  uniqueName,
  type FileRow,
} from './files';

const DIR_MISSING = "This folder doesn't exist";
const DIR_READONLY = "Scrapper can't write to this folder";

type Collision = UniqueizeOptions['onCollision'];

interface TransformItem {
  key: keyof TransformFlags;
  label: string;
  description?: ReactNode;
}

const GROUPS: ReadonlyArray<{ title: string; items: readonly TransformItem[] }> = [
  {
    title: 'Structure',
    items: [
      { key: 'dataAttr', label: 'Random data attribute' },
      { key: 'classSalt', label: 'Salted class names' },
      { key: 'hiddenDivs', label: 'Hidden filler blocks' },
      { key: 'consoleMarker', label: 'Console marker script' },
    ],
  },
  {
    title: 'Assets',
    items: [{ key: 'cacheBust', label: 'Cache-busting version on CSS/JS links' }],
  },
  { title: 'Style', items: [{ key: 'colorJitter', label: 'Colour micro-shift in inline styles' }] },
  {
    title: 'Content',
    items: [
      { key: 'ogMeta', label: 'Randomise OpenGraph meta' },
      {
        key: 'imgAlt',
        label: 'Randomise image alt text',
        description: 'Replaces alt text with random digits. Hurts accessibility and image search.',
      },
      {
        key: 'homoglyphs',
        label: 'Look-alike characters (Latin ↔ Cyrillic)',
        description: (
          <span className="inline-flex gap-1.5 text-warning">
            <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            <span>
              Text looks the same but uses mixed alphabets. Screen readers, search engines and
              copy-paste are affected. Running it twice restores the original text.
            </span>
          </span>
        ),
      },
    ],
  },
];

function isFileDrag(e: DragEvent): boolean {
  return Array.from(e.dataTransfer?.types ?? []).includes('Files');
}

/** PART 9 §6.4 Uniqueize screen. `fromJobId` pre-fills it from a capture (HIS-5). */
export function UniqueizeScreen({ fromJobId }: { fromJobId?: string }) {
  const settings = useSettings();
  const presets = usePresets('uniqueize');
  const navigate = useNavigate();
  const qc = useQueryClient();
  const platform = window.api.platform;

  const [rows, setRows] = useState<FileRow[]>([]);
  const [outputDir, setOutputDir] = useState('');
  const [dirTouched, setDirTouched] = useState(false);
  const [dirError, setDirError] = useState<string | null>(null);
  const [options, setOptions] = useState<UniqueizeOptions | null>(null);
  const [presetId, setPresetId] = useState<string | undefined>();
  const [submitting, setSubmitting] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [source, setSource] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const dirRef = useRef<HTMLInputElement>(null);
  const rowsRef = useRef(rows);
  const nextId = useRef(0);
  useEffect(() => {
    rowsRef.current = rows;
  });

  // Defaults from settings, then the default preset, once both have loaded.
  const [initialised, setInitialised] = useState(false);
  if (!initialised && settings.data && presets.data) {
    const u = settings.data.uniqueize;
    const def = presets.data.find((p) => p.isDefault);
    setInitialised(true);
    setOptions(
      def
        ? (def.options as UniqueizeOptions)
        : {
            transforms: u.transforms,
            linkPlaceholder: u.linkPlaceholder,
            onCollision: u.onCollision,
          },
    );
    setPresetId(def?.id);
    if (u.outputDirMode === 'fixed') {
      setOutputDir(u.fixedOutputDir || settings.data.general.defaultOutputDir);
      setDirTouched(true);
    }
  }
  const textRewriteAvailable = settings.data?.experimental.textRewrite.enabled ?? false;

  const dropTransient = (ids: string[]) =>
    setTimeout(() => setRows((r) => r.filter((row) => !ids.includes(row.id))), DUPLICATE_MS);

  /** Adds paths: duplicates are tagged and dropped after 3 s; new ones are validated. */
  const addPaths = async (paths: readonly string[]) => {
    const current = rowsRef.current;
    const { fresh: all, duplicates } = partitionNew(current, paths, platform);
    const listed = current.filter((r) => r.state !== 'duplicate').length;
    const room = Math.max(0, MAX_FILES - listed);
    const fresh = all.slice(0, room);
    if (all.length > room) {
      notify.error(`A job can have at most ${MAX_FILES} files`, {
        description: `${all.length - room} file${all.length - room === 1 ? ' was' : 's were'} not added.`,
      });
    }
    const dupRows: FileRow[] = duplicates.map((p) => ({
      id: `dup-${++nextId.current}`,
      path: p,
      ...splitPath(p),
      state: 'duplicate',
      error: 'This file is already in the list',
    }));
    const newRows: FileRow[] = fresh.map((p) => ({
      id: p,
      path: p,
      ...splitPath(p),
      state: 'checking',
    }));
    setRows((r) => [...r, ...newRows, ...dupRows]);
    if (dupRows.length) dropTransient(dupRows.map((d) => d.id));
    if (!fresh.length) return;

    // Already-valid files go first so the engine can spot the same file under another path.
    const known = current.filter((r) => r.state === 'ok').map((r) => r.path);
    try {
      const { results } = await call('validate.htmlFiles', { paths: [...known, ...fresh] });
      const checked = new Map(results.slice(known.length).map((r) => [r.path, r]));
      const serverDups: string[] = [];
      setRows((rs) =>
        rs.map((row) => {
          const r = row.state === 'checking' ? checked.get(row.path) : undefined;
          if (!r) return row;
          if (r.ok)
            return { ...row, state: 'ok', ...(r.size !== undefined ? { size: r.size } : {}) };
          if (r.reason === 'duplicate') {
            const id = `dup-${++nextId.current}`;
            serverDups.push(id);
            return { ...row, id, state: 'duplicate', error: r.error ?? '' };
          }
          return {
            ...row,
            state: 'invalid',
            ...(r.reason ? { reason: r.reason } : {}),
            ...(r.error ? { error: r.error } : {}),
            ...(r.size !== undefined ? { size: r.size } : {}),
          };
        }),
      );
      if (serverDups.length) dropTransient(serverDups);
    } catch {
      setRows((rs) =>
        rs.map((row) =>
          row.state === 'checking' && fresh.includes(row.path)
            ? { ...row, state: 'invalid', error: "This file couldn't be checked" }
            : row,
        ),
      );
    }
  };

  // HIS-5 "Uniqueize output": the capture's pages and folder.
  useEffect(() => {
    if (!fromJobId) return;
    let alive = true;
    void call('jobs.uniqueizeOutput', { id: fromJobId })
      .then((r) => {
        if (!alive) return;
        setSource(r.title);
        setOutputDir(r.outputDir);
        setDirTouched(true);
        void addPaths(r.files);
      })
      .catch((e: unknown) =>
        notify.error(e instanceof ApiError ? e.message : "The capture's files couldn't be loaded."),
      );
    return () => {
      alive = false;
    };
    // Runs once per screen (the route remounts it for another job).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromJobId]);

  // UNQ-IO-5 (parity): the output folder follows the first file unless the user chose one.
  const firstFolder = rows.find((r) => r.state === 'ok')?.folder ?? rows[0]?.folder ?? '';
  const targetDir = dirTouched ? outputDir : firstFolder;

  // Dropping files anywhere on this screen adds them.
  useEffect(() => {
    let depth = 0;
    const onEnter = (e: DragEvent) => {
      if (!isFileDrag(e)) return;
      depth++;
      setDragging(true);
    };
    const onLeave = (e: DragEvent) => {
      if (!isFileDrag(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const onOver = (e: DragEvent) => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const onDrop = (e: DragEvent) => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const files = Array.from(e.dataTransfer?.files ?? []);
      void addPaths(files.map((f) => window.api.pathForFile(f)).filter(Boolean));
    };
    document.addEventListener('dragenter', onEnter);
    document.addEventListener('dragleave', onLeave);
    document.addEventListener('dragover', onOver);
    document.addEventListener('drop', onDrop);
    return () => {
      document.removeEventListener('dragenter', onEnter);
      document.removeEventListener('dragleave', onLeave);
      document.removeEventListener('dragover', onOver);
      document.removeEventListener('drop', onDrop);
    };
  });

  const browseFiles = async () => {
    const { paths } = await call(
      'dialog.pickHtmlFiles',
      firstFolder ? { defaultPath: firstFolder } : {},
    );
    if (paths.length) await addPaths(paths);
  };

  const browseDir = async () => {
    const picked = await call('dialog.pickDirectory', {
      title: 'Choose where to save the unique files',
      ...(targetDir ? { defaultPath: targetDir } : {}),
    });
    if (picked) {
      setOutputDir(picked.path);
      setDirTouched(true);
      setDirError(null);
    }
  };

  const checkDir = async (path: string): Promise<boolean> => {
    if (!path.trim()) {
      setDirError(DIR_MISSING);
      return false;
    }
    const r = await call('validate.directory', { path });
    const error = !r.exists ? DIR_MISSING : !r.writable ? DIR_READONLY : null;
    setDirError(error);
    return error === null;
  };

  const ready = rows.filter((r) => r.state === 'ok');
  const invalid = rows.filter((r) => r.state === 'invalid');
  const listed = rows.filter((r) => r.state !== 'duplicate');
  const checking = rows.some((r) => r.state === 'checking');

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!options || submitting || ready.length === 0) return;
    if (!(await checkDir(targetDir))) return dirRef.current?.focus();
    setSubmitting(true);
    try {
      const { job } = await call('jobs.createUniqueize', {
        files: ready.map((r) => r.path),
        outputDir: targetDir,
        options: {
          ...options,
          transforms: {
            ...options.transforms,
            textRewrite: textRewriteAvailable && options.transforms.textRewrite,
          },
        },
        ...(presetId ? { presetId } : {}),
        ...(fromJobId ? { parentJobId: fromJobId } : {}),
      });
      void qc.invalidateQueries({ queryKey: keys.jobs });
      void navigate({ to: '/jobs/$jobId', params: { jobId: job.id } });
    } catch (err) {
      setSubmitting(false);
      if (err instanceof ApiError && err.issues.some((i) => i.path[0] === 'outputDir')) {
        setDirError(err.message);
        return dirRef.current?.focus();
      }
      notify.error(err instanceof ApiError ? err.message : "The job couldn't be started.");
    }
  };

  useShortcuts([{ keys: 'Mod+Enter', label: 'Uniqueize', run: () => void submit() }]);

  const setTransform = (key: keyof TransformFlags, value: boolean) => {
    setOptions((o) => (o ? { ...o, transforms: { ...o.transforms, [key]: value } } : o));
    setPresetId(undefined);
  };
  const setOption = <K extends keyof UniqueizeOptions>(key: K, value: UniqueizeOptions[K]) => {
    setOptions((o) => (o ? { ...o, [key]: value } : o));
    setPresetId(undefined);
  };

  const presetName = presets.data?.find((p) => p.id === presetId)?.name ?? 'Default';
  const presetItems: Array<MenuItem | 'separator'> = [
    ...(presets.data ?? []).map((p: Preset) => ({
      label: p.name,
      icon: p.id === presetId ? <Check /> : <span className="size-4" />,
      onSelect: () => {
        setPresetId(p.id);
        setOptions(p.options as UniqueizeOptions);
      },
    })),
    ...(presets.data?.length ? (['separator'] as const) : []),
    { label: 'Save as preset…', onSelect: () => setSaveOpen(true) },
    {
      label: 'Manage presets…',
      onSelect: () => void navigate({ to: '/settings/$section', params: { section: 'presets' } }),
    },
  ];

  const example = ready[0]?.name ?? 'landing.html';
  const n = ready.length;

  return (
    <Page>
      <div className="mx-auto flex max-w-[900px] flex-col gap-4">
        <PageHeader title="Uniqueize" subtitle="Create distinct copies of HTML pages" />

        {source ? (
          <div
            role="status"
            className="flex items-center gap-2 rounded-md bg-info-soft px-3 py-2 text-body text-fg"
          >
            <Info aria-hidden className="size-4 shrink-0 text-info" />
            <span>
              Files from capture <span className="font-medium">{source}</span>
            </span>
          </div>
        ) : null}

        <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-4">
          <Card padding="lg" className="flex flex-col gap-4">
            <CardHeader title="Files" className="mb-0" />
            <DropZone
              compact={rows.length > 0}
              active={dragging}
              onBrowse={() => void browseFiles()}
            />
            {rows.length > 0 ? (
              <>
                <FileTable
                  rows={rows}
                  onRemove={(id) => setRows((r) => r.filter((row) => row.id !== id))}
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-small text-muted">
                  <span className="tabular" aria-live="polite">
                    {checking
                      ? 'Checking files…'
                      : `${n} of ${listed.length} file${listed.length === 1 ? '' : 's'} ready`}
                  </span>
                  <div className="flex items-center gap-1">
                    {invalid.length ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setRows((r) => r.filter((row) => row.state !== 'invalid'))}
                      >
                        Remove invalid ({invalid.length})
                      </Button>
                    ) : null}
                    <Button size="sm" variant="ghost" onClick={() => setRows([])}>
                      Clear all
                    </Button>
                  </div>
                </div>
              </>
            ) : null}
          </Card>

          <Card padding="lg" className="flex flex-col gap-5">
            <CardHeader title="Output" className="mb-0" />
            {initialised ? (
              <Field label="Save to" error={dirError}>
                <Input
                  ref={dirRef}
                  mono
                  spellCheck={false}
                  placeholder="The folder of the first file"
                  value={targetDir}
                  onChange={(e) => {
                    setOutputDir(e.target.value);
                    setDirTouched(true);
                    if (dirError) setDirError(null);
                  }}
                  trailing={
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<FolderOpen />}
                      onClick={() => void browseDir()}
                    >
                      Browse
                    </Button>
                  }
                />
              </Field>
            ) : (
              <Skeleton className="h-[58px]" />
            )}
            {options ? (
              <div className="flex flex-col gap-1.5">
                <span id="collision-label" className="text-body font-medium text-fg">
                  If a file already exists
                </span>
                <Segmented<Collision>
                  aria-label="If a file already exists"
                  value={options.onCollision}
                  onValueChange={(v) => setOption('onCollision', v)}
                  className="self-start"
                  options={[
                    { value: 'overwrite', label: 'Overwrite' },
                    { value: 'suffix', label: 'Add number' },
                  ]}
                />
              </div>
            ) : null}
            <p className="flex flex-wrap items-center gap-2 text-small text-muted">
              Files are saved as
              <code className="font-mono text-code text-fg">{example}</code>
              <ArrowRight aria-label="becomes" className="size-3.5" />
              <code className="font-mono text-code text-fg">{uniqueName(example)}</code>
            </p>
          </Card>

          <Card padding="lg">
            <CardHeader
              title="Transforms"
              actions={
                <DropdownMenu
                  items={presetItems}
                  trigger={
                    <Button size="sm" variant="ghost">
                      Preset: {presetName}
                      <ChevronDown aria-hidden />
                    </Button>
                  }
                />
              }
            />
            {options ? (
              <div className="grid grid-cols-1 gap-x-8 gap-y-6 min-[1000px]:grid-cols-2">
                {GROUPS.map((g) => (
                  <TransformGroup key={g.title} title={g.title}>
                    {g.items.map((item) => (
                      <Switch
                        key={item.key}
                        checked={options.transforms[item.key]}
                        onCheckedChange={(v) => setTransform(item.key, v)}
                        label={item.label}
                        description={item.description}
                      />
                    ))}
                  </TransformGroup>
                ))}
                <TransformGroup title="Links">
                  <Switch
                    checked={options.transforms.replaceLinks}
                    onCheckedChange={(v) => setTransform('replaceLinks', v)}
                    label="Replace links with placeholder"
                  />
                  {options.transforms.replaceLinks ? (
                    <Field label="Placeholder" hideLabel>
                      <Input
                        mono
                        className="max-w-60"
                        value={options.linkPlaceholder}
                        onChange={(e) => setOption('linkPlaceholder', e.target.value)}
                      />
                    </Field>
                  ) : null}
                </TransformGroup>
                {textRewriteAvailable ? (
                  <TransformGroup title="Experimental">
                    <Switch
                      checked={options.transforms.textRewrite}
                      onCheckedChange={(v) => setTransform('textRewrite', v)}
                      label="Rewrite text with external service"
                      description="Sends the page text to the endpoint set in Settings → Experimental."
                    />
                  </TransformGroup>
                ) : null}
              </div>
            ) : (
              <div className="grid gap-4">
                <Skeleton className="h-10" />
                <Skeleton className="h-10" />
              </div>
            )}
          </Card>

          <div className="flex justify-end">
            <Button
              type="submit"
              variant="primary"
              size="lg"
              icon={<Shuffle />}
              shortcut="Mod+Enter"
              loading={submitting}
              disabled={n === 0 || !options}
            >
              {n === 0 ? 'Uniqueize files' : `Uniqueize ${n} file${n === 1 ? '' : 's'}`}
            </Button>
          </div>
        </form>
      </div>

      {options ? (
        <SavePresetDialog
          type="uniqueize"
          open={saveOpen}
          onOpenChange={setSaveOpen}
          options={options}
          onSaved={(p) => {
            void qc.invalidateQueries({ queryKey: keys.presets('uniqueize') });
            setPresetId(p.id);
          }}
        />
      ) : null}
    </Page>
  );
}

function TransformGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4" aria-label={title}>
      <h3 className="text-caption tracking-wide text-muted uppercase">{title}</h3>
      {children}
    </section>
  );
}

function DropZone({
  compact,
  active,
  onBrowse,
}: {
  compact: boolean;
  active: boolean;
  onBrowse: () => void;
}) {
  return (
    <div
      data-testid="drop-zone"
      className={cn(
        'flex items-center justify-center gap-3 rounded-md border-2 border-dashed text-center transition-colors duration-[120ms]',
        compact ? 'px-4 py-3' : 'flex-col px-6 py-10',
        active ? 'border-accent bg-accent-soft' : 'border-border-strong bg-surface-2/50',
      )}
    >
      <Upload aria-hidden className={cn('text-muted', compact ? 'size-4' : 'size-8')} />
      <p className="text-body text-muted">
        Drop .html, .htm or .php files here or{' '}
        <Button variant="link" onClick={onBrowse}>
          browse
        </Button>
      </p>
    </div>
  );
}

function FileTable({ rows, onRemove }: { rows: FileRow[]; onRemove: (id: string) => void }) {
  return (
    <div className="max-h-[360px] overflow-y-auto rounded-md border border-border">
      <Table aria-label="Files">
        <THead>
          <Tr>
            <Th>Name</Th>
            <Th>Folder</Th>
            <Th className="w-24 max-[1000px]:hidden">Size</Th>
            <Th className="w-32">Status</Th>
            <Th className="w-12">
              <span className="sr-only">Remove</span>
            </Th>
          </Tr>
        </THead>
        <TBody>
          {rows.map((row) => {
            const status = rowStatus(row);
            return (
              <Tr key={row.id} title={row.error}>
                <Td>
                  <span className="inline-flex min-w-0 items-center gap-2">
                    <FileCode2 aria-hidden className="size-4 shrink-0 text-muted" />
                    <span className="truncate">{row.name}</span>
                  </span>
                  {row.error ? (
                    <span className="block truncate text-small text-muted">{row.error}</span>
                  ) : null}
                </Td>
                <Td className="text-muted">
                  <PathText path={row.folder} max={40} />
                </Td>
                <Td className="tabular text-muted max-[1000px]:hidden">
                  {row.size !== undefined ? formatBytes(row.size) : '—'}
                </Td>
                <Td>
                  {status ? (
                    <Badge tone={status.tone}>{status.label}</Badge>
                  ) : (
                    <Spinner className="size-3" label="Checking" />
                  )}
                </Td>
                <Td>
                  <IconButton
                    label={`Remove ${row.name}`}
                    icon={<X />}
                    size="sm"
                    onClick={() => onRemove(row.id)}
                  />
                </Td>
              </Tr>
            );
          })}
        </TBody>
      </Table>
    </div>
  );
}
