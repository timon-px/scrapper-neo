import { outputNameError, type UniqueizeInput, type UniqueizeOptions } from '@scrapper/contracts';
import { issueText } from '../../lib/i18n';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import {
  ArrowRight,
  File,
  Pencil,
  RotateCcw,
  FileArchive,
  Folder,
  FolderOpen,
  FolderPlus,
  Info,
  ShieldCheck,
  Shuffle,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardHeader } from '../../components/ui/card';
import { Dialog } from '../../components/ui/dialog';
import { IconButton } from '../../components/ui/icon-button';
import { Field, Input } from '../../components/ui/input';
import { Page, PageHeader, Skeleton } from '../../components/ui/misc';
import { Spinner } from '../../components/ui/spinner';
import { Tooltip } from '../../components/ui/tooltip';
import { TruncatedText } from '../../components/ui/truncated-text';
import { PathText, TBody, Td, Th, THead, Table, Tr } from '../../components/ui/table';
import { notify } from '../../components/ui/toast';
import { ApiError, call } from '../../lib/api';
import { folderError } from '../../lib/folder';
import { formatBytes } from '../../lib/format';
import { keys, usePresets, useSettings } from '../../lib/queries';
import { useShortcuts } from '../../lib/shortcuts';
import { cn } from '../../lib/utils';
import { currentPreset, PresetPicker } from '../presets/PresetPicker';
import { SavePresetDialog } from '../presets/SavePresetDialog';
import { ChangeFields, CollisionField, uniqueizeOptionsError } from './ChangeFields';
import {
  applyCheck,
  contentsText,
  defaultBase,
  DUPLICATE_MS,
  extOf,
  guessKind,
  MAX_SITES,
  partitionNew,
  pathKey,
  planNames,
  rowStatus,
  splitPath,
  uniqueName,
  type PlannedName,
  type SiteRow,
} from './sites';
import { Trans, useTranslation } from 'react-i18next';

function isFileDrag(e: DragEvent): boolean {
  return Array.from(e.dataTransfer?.types ?? []).includes('Files');
}

/** PART 9 §6.4 Uniqueize screen. `fromJobId` pre-fills it from a capture (HIS-5). */
export function UniqueizeScreen({
  fromJobId,
  rerunJobId,
}: {
  fromJobId?: string;
  /** HIS-3: a job whose output folder is gone; its sites and options pre-fill the form. */
  rerunJobId?: string;
}) {
  const { t } = useTranslation();
  const settings = useSettings();
  const presets = usePresets('uniqueize');
  const navigate = useNavigate();
  const qc = useQueryClient();
  const platform = window.api.platform;

  const [rows, setRows] = useState<SiteRow[]>([]);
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
  /** Chosen names of a re-run job, applied to its rows when they are added. */
  const pendingNames = useRef<Record<string, string>>({});
  useEffect(() => {
    rowsRef.current = rows;
  });

  // Settings, then the starting preset (Settings → Uniqueize), once both have loaded.
  const [initialised, setInitialised] = useState(false);
  if (!initialised && settings.data && presets.data) {
    const u = settings.data.uniqueize;
    const start = presets.data.find((p) => p.isStart) ?? presets.data[0]!;
    setInitialised(true);
    // The start preset's changes, and the setting for an earlier result (presets don't decide it).
    setOptions({ ...(start.options as UniqueizeOptions), onCollision: u.onCollision });
    setPresetId(start.id);
    if (u.outputDirMode === 'fixed') {
      setOutputDir(u.fixedOutputDir || settings.data.general.defaultOutputDir);
      setDirTouched(true);
    }
  }
  const current = currentPreset(presets.data, presetId, options);

  const dropTransient = (ids: string[]) =>
    setTimeout(() => setRows((r) => r.filter((row) => !ids.includes(row.id))), DUPLICATE_MS);

  /**
   * Checks the listed sites as one list, so duplicates and sites inside other listed folders
   * are found across all of them, and applies the results to their rows.
   */
  const check = async (paths: readonly string[]) => {
    if (!paths.length) return;
    try {
      const { results } = await call('validate.sites', { paths: [...paths] });
      const byKey = new Map(results.map((r) => [pathKey(r.path, platform), r]));
      const dups: string[] = [];
      setRows((rs) =>
        rs.map((row) => {
          if (row.state === 'duplicate') return row;
          const r = byKey.get(pathKey(row.path, platform));
          if (!r) return row;
          const next = applyCheck(row, r);
          if (next.state !== 'duplicate') return next;
          const id = `dup-${++nextId.current}`;
          dups.push(id);
          return { ...next, id };
        }),
      );
      if (dups.length) dropTransient(dups);
    } catch {
      setRows((rs) =>
        rs.map((row) =>
          row.state === 'checking'
            ? { ...row, state: 'invalid', error: t('uniqueize.checkFailed') }
            : row,
        ),
      );
    }
  };

  /** Adds paths: duplicates are tagged and dropped after 3 s; new ones are checked. */
  const addPaths = async (paths: readonly string[]) => {
    const existing = rowsRef.current;
    const { fresh: all, duplicates } = partitionNew(existing, paths, platform);
    const listed = existing.filter((r) => r.state !== 'duplicate');
    const room = Math.max(0, MAX_SITES - listed.length);
    const fresh = all.slice(0, room);
    if (all.length > room) {
      notify.error(t('uniqueize.tooMany', { count: MAX_SITES }), {
        description: t('uniqueize.notAdded', { count: all.length - room }),
      });
    }
    const dupRows: SiteRow[] = duplicates.map((p) => ({
      id: `dup-${++nextId.current}`,
      path: p,
      ...splitPath(p),
      kind: guessKind(p),
      state: 'duplicate',
      error: t('sites.problems.duplicate'),
    }));
    const newRows: SiteRow[] = fresh.map((p) => ({
      id: p,
      path: p,
      ...splitPath(p),
      kind: guessKind(p),
      state: 'checking',
      ...(pendingNames.current[p] !== undefined ? { customName: pendingNames.current[p] } : {}),
    }));
    setRows((r) => [...r, ...newRows, ...dupRows]);
    if (dupRows.length) dropTransient(dupRows.map((d) => d.id));
    if (!fresh.length) return;
    await check([...listed.map((r) => r.path), ...fresh]);
  };

  const removeRows = (keep: (row: SiteRow) => boolean) => {
    const next = rowsRef.current.filter(keep);
    setRows(next);
    // A site refused as nested may be fine once the folder around it is gone.
    if (next.some((r) => r.reason === 'nested')) {
      void check(next.filter((r) => r.state !== 'duplicate').map((r) => r.path));
    }
  };

  // HIS-5 "Uniqueize output": the capture's folder, saved next to it.
  useEffect(() => {
    if (!fromJobId) return;
    let alive = true;
    void call('jobs.uniqueizeOutput', { id: fromJobId })
      .then((r) => {
        if (!alive) return;
        setSource(r.title);
        setOutputDir(r.outputDir);
        setDirTouched(true);
        void addPaths(r.sources);
      })
      .catch((e: unknown) =>
        notify.error(e instanceof ApiError ? e.message : t('uniqueize.captureNotLoaded')),
      );
    return () => {
      alive = false;
    };
    // Runs once per screen (the route remounts it for another job).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromJobId]);

  // HIS-3: the sites and options of a job whose output folder is gone.
  useEffect(() => {
    if (!initialised || !rerunJobId) return;
    let alive = true;
    void call('jobs.get', { id: rerunJobId })
      .then(({ job }) => {
        if (!alive || job.type !== 'uniqueize') return;
        const input = job.input as UniqueizeInput;
        setOptions(input.options);
        setPresetId(undefined);
        pendingNames.current = input.outputNames ?? {};
        // Copies saved next to their sites keep doing so; the sites' rows show what is missing.
        if (!input.nextToSources) {
          setOutputDir(input.outputDir);
          setDirTouched(true);
          setDirError(t('errors.outputFolderGone'));
        }
        void addPaths(input.sources);
      })
      .catch(() => notify.error(t('uniqueize.jobNotLoaded')));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialised, rerunJobId]);

  // Each copy goes next to its own site unless the user chose a folder (an emptied field is none).
  const firstFolder = rows.find((r) => r.state === 'ok')?.folder ?? rows[0]?.folder ?? '';
  const siteFolders = new Set(
    rows.filter((r) => r.state === 'ok').map((r) => pathKey(r.folder, platform)),
  ).size;
  const chosenDir = dirTouched && outputDir.trim() !== '';
  /** Recorded as the job's folder: the chosen one, else the first site's. */
  const jobDir = chosenDir ? outputDir : firstFolder;

  // Dropping folders or archives anywhere on this screen adds them.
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

  const browse = async (kind: 'folders' | 'archives') => {
    const { paths } = await call('dialog.pickSites', {
      kind,
      ...(firstFolder ? { defaultPath: firstFolder } : {}),
    });
    if (paths.length) await addPaths(paths);
  };

  const browseDir = async () => {
    const picked = await call('dialog.pickDirectory', {
      title: t('uniqueize.chooseFolder'),
      ...(jobDir ? { defaultPath: jobDir } : {}),
    });
    if (picked) {
      setOutputDir(picked.path);
      setDirTouched(true);
      setDirError(null);
    }
  };

  const checkDir = async (path: string): Promise<boolean> => {
    const error = await folderError(path);
    setDirError(error);
    return error === null;
  };

  const ready = rows.filter((r) => r.state === 'ok');
  const invalid = rows.filter((r) => r.state === 'invalid');
  /** After a re-run whose sites moved: they're listed as Missing, and a note says why. */
  const missingSites = rerunJobId ? rows.filter((r) => r.reason === 'missing').length : 0;
  const listed = rows.filter((r) => r.state !== 'duplicate');
  const checking = rows.some((r) => r.state === 'checking');
  const optionsError = options ? uniqueizeOptionsError(options) : undefined;
  const names = planNames(rows, chosenDir ? outputDir : null, platform);
  const nameErrors = [...names.values()].filter((p) => p.error).length;
  /** Results with a chosen name: only those can replace something that isn't an earlier copy. */
  const chosenPaths = ready.flatMap((r) => {
    const planned = names.get(r.id);
    return r.customName !== undefined && planned && !planned.error ? [planned.path] : [];
  });
  const existingQuery = useQuery({
    queryKey: ['validate.existing', chosenPaths],
    queryFn: () => call('validate.existing', { paths: chosenPaths }),
    enabled: chosenPaths.length > 0,
  });
  const existing = new Set(chosenPaths.length ? (existingQuery.data?.existing ?? []) : []);
  const replacing = options?.onCollision === 'overwrite';
  /** Chosen names that would replace an existing folder or file: asked before starting. */
  const [confirmReplace, setConfirmReplace] = useState<string[] | null>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const rename = (id: string, customName: string | undefined) =>
    setRows((rs) =>
      rs.map((r) => {
        if (r.id !== id) return r;
        const { customName: _old, ...rest } = r;
        return customName === undefined ? rest : { ...rest, customName };
      }),
    );

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!options || submitting || ready.length === 0 || checking || optionsError || nameErrors)
      return;
    if (!(await checkDir(jobDir))) return dirRef.current?.focus();
    if (replacing && chosenPaths.length) {
      // Checked again now: the folder may have changed since the list was shown.
      const found = await call('validate.existing', { paths: chosenPaths }).catch(() => null);
      if (found?.existing.length) return setConfirmReplace(found.existing);
    }
    await start();
  };

  const start = async () => {
    if (!options) return;
    setConfirmReplace(null);
    setSubmitting(true);
    try {
      const { job } = await call('jobs.createUniqueize', {
        sources: ready.map((r) => r.path),
        outputDir: jobDir,
        ...(chosenDir ? {} : { nextToSources: true }),
        ...(ready.some((r) => r.customName !== undefined)
          ? {
              outputNames: Object.fromEntries(
                ready.flatMap((r) => (r.customName !== undefined ? [[r.path, r.customName]] : [])),
              ),
            }
          : {}),
        options,
        ...(current.preset && !current.edited ? { presetId: current.preset.id } : {}),
        ...(fromJobId || rerunJobId ? { parentJobId: fromJobId ?? rerunJobId } : {}),
      });
      void qc.invalidateQueries({ queryKey: keys.jobs });
      void navigate({ to: '/jobs/$jobId', params: { jobId: job.id } });
    } catch (err) {
      setSubmitting(false);
      if (err instanceof ApiError && err.issues.some((i) => i.path[0] === 'outputDir')) {
        setDirError(err.message);
        return dirRef.current?.focus();
      }
      notify.error(err instanceof ApiError ? err.message : t('common.jobNotStarted'));
    }
  };

  useShortcuts([{ keys: 'Mod+Enter', label: t('nav.uniqueize'), run: () => void submit() }]);

  const n = ready.length;

  return (
    <Page>
      <PageHeader title={t('nav.uniqueize')} subtitle={t('uniqueize.subtitle')} />
      <div className="flex flex-col gap-4">
        {source ? (
          <div
            role="status"
            className="flex items-center gap-2 rounded-md bg-info-soft px-3 py-2 text-body text-fg"
          >
            <Info aria-hidden className="size-4 shrink-0 text-info" />
            <span>
              <Trans
                i18nKey="uniqueize.fromCapture"
                values={{ name: source }}
                components={{ b: <span className="font-medium" /> }}
              />
            </span>
          </div>
        ) : null}

        {missingSites ? (
          <div
            role="status"
            className="flex items-center gap-2 rounded-md bg-warning-soft px-3 py-2 text-body text-fg"
          >
            <Info aria-hidden className="size-4 shrink-0 text-warning" />
            <span>{t('uniqueize.missingSites', { count: missingSites })}</span>
          </div>
        ) : null}
        <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-4">
          <Card padding="lg" className="flex flex-col gap-4">
            <CardHeader title={t('uniqueize.sites')} className="mb-0" />
            <DropZone
              compact={rows.length > 0}
              active={dragging}
              onBrowse={(kind) => void browse(kind)}
            />
            {rows.length > 0 ? (
              <>
                <SiteTable
                  rows={rows}
                  names={names}
                  existing={existing}
                  replacing={replacing}
                  onRename={rename}
                  onRemove={(id) => removeRows((r) => r.id !== id)}
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-small text-muted">
                  <span className="tabular" aria-live="polite">
                    {checking
                      ? t('uniqueize.checking')
                      : nameErrors
                        ? t('uniqueize.namesToFix', { count: nameErrors })
                        : t('uniqueize.readyCount', { count: listed.length, ready: n })}
                  </span>
                  <div className="flex items-center gap-1">
                    {invalid.length ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => removeRows((r) => r.state !== 'invalid')}
                      >
                        {t('uniqueize.removeInvalid', { count: invalid.length })}
                      </Button>
                    ) : null}
                    <Button size="sm" variant="ghost" onClick={() => setRows([])}>
                      {t('uniqueize.clearAll')}
                    </Button>
                  </div>
                </div>
              </>
            ) : null}
          </Card>

          <Card padding="lg" className="flex flex-col gap-5">
            <CardHeader title={t('uniqueize.output')} className="mb-0" />
            {initialised ? (
              <Field
                label={t('uniqueize.saveTo')}
                error={dirError}
                description={
                  chosenDir ? (
                    t('uniqueize.saveToChosen')
                  ) : siteFolders > 1 ? (
                    t('uniqueize.saveToFolders', { count: siteFolders })
                  ) : siteFolders === 1 ? (
                    // The field stays empty (nothing was chosen); the folder is named here.
                    <Trans
                      i18nKey="uniqueize.saveToFolder"
                      values={{ folder: firstFolder }}
                      components={{
                        path: <span className="font-mono text-code break-all text-fg" />,
                      }}
                    />
                  ) : (
                    t('uniqueize.saveToNone')
                  )
                }
              >
                <Input
                  ref={dirRef}
                  mono
                  spellCheck={false}
                  placeholder={t('settings.jobs.nextToSite')}
                  value={dirTouched ? outputDir : ''}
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
                      {t('common.browse')}
                    </Button>
                  }
                />
              </Field>
            ) : (
              <Skeleton className="h-[58px]" />
            )}
            {options ? (
              <CollisionField
                value={options.onCollision}
                onChange={(v) => setOptions((o) => (o ? { ...o, onCollision: v } : o))}
              />
            ) : null}
            <div className="flex flex-col gap-1.5 text-small text-muted">
              {ready.length ? (
                <p className="flex items-center gap-1.5">
                  <Pencil aria-hidden className="size-3.5 shrink-0" />
                  {t('uniqueize.saveAsHint')}
                </p>
              ) : (
                <p className="flex flex-wrap items-center gap-2">
                  {t('uniqueize.examples')}
                  {EXAMPLES.map((s, i) => (
                    <span key={s.name} className="inline-flex items-center gap-2">
                      {i > 0 ? <span aria-hidden>·</span> : null}
                      <code className="font-mono text-code text-fg">{s.name}</code>
                      <ArrowRight
                        aria-label={t('uniqueize.becomes')}
                        className="size-3.5 rtl:-scale-x-100"
                      />
                      <code className="font-mono text-code text-fg">
                        {uniqueName(s.name, s.kind)}
                      </code>
                    </span>
                  ))}
                </p>
              )}
              <p className="flex items-center gap-1.5">
                <ShieldCheck aria-hidden className="size-3.5 shrink-0 text-success" />
                {t('uniqueize.originalsSafe')}
              </p>
            </div>
          </Card>

          <Card padding="lg">
            <CardHeader
              title={t('uniqueize.changes')}
              actions={
                <PresetPicker
                  type="uniqueize"
                  presets={presets.data}
                  presetId={presetId}
                  options={options}
                  onApply={(p) => {
                    setPresetId(p.id);
                    // Applying a preset keeps the choice for an earlier result.
                    setOptions((o) => ({
                      ...(p.options as UniqueizeOptions),
                      onCollision: o?.onCollision ?? settings.data!.uniqueize.onCollision,
                    }));
                  }}
                  onSaveAs={() => setSaveOpen(true)}
                />
              }
            />
            {options ? (
              <ChangeFields options={options} onChange={setOptions} />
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
              disabled={n === 0 || !options || checking || Boolean(optionsError) || nameErrors > 0}
            >
              {n === 0 ? t('palette.uniqueizeSites') : t('uniqueize.submit', { count: n })}
            </Button>
          </div>
        </form>
        <Dialog
          open={confirmReplace !== null}
          onOpenChange={(o) => !o && setConfirmReplace(null)}
          initialFocus={keepRef}
          title={t('uniqueize.replaceTitle', { count: confirmReplace?.length ?? 0 })}
          description={t('uniqueize.replaceHint')}
          footer={
            <>
              <Button ref={keepRef} onClick={() => setConfirmReplace(null)}>
                {t('common.cancel')}
              </Button>
              <Button variant="danger" onClick={() => void start()}>
                {t('uniqueize.replace')}
              </Button>
            </>
          }
        >
          <ul
            aria-label={t('uniqueize.toReplace')}
            className="flex max-h-48 flex-col gap-1 overflow-y-auto"
          >
            {(confirmReplace ?? []).map((path) => (
              <li key={path} className="font-mono text-code text-fg">
                <PathText path={path} max={56} />
              </li>
            ))}
          </ul>
        </Dialog>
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

const EXAMPLES: ReadonlyArray<Pick<SiteRow, 'name' | 'kind'>> = [
  { name: 'landing', kind: 'folder' },
  { name: 'offer.zip', kind: 'zip' },
];

function DropZone({
  compact,
  active,
  onBrowse,
}: {
  compact: boolean;
  active: boolean;
  onBrowse: (kind: 'folders' | 'archives') => void;
}) {
  const { t } = useTranslation();
  const buttons = (
    <div className="flex flex-wrap items-center justify-center gap-2">
      <Button size="sm" icon={<FolderPlus />} onClick={() => onBrowse('folders')}>
        {t('dialogs.addFolders')}
      </Button>
      <Button size="sm" icon={<FileArchive />} onClick={() => onBrowse('archives')}>
        {t('dialogs.addArchives')}
      </Button>
    </div>
  );
  return (
    <div
      data-testid="drop-zone"
      className={cn(
        'flex items-center gap-3 rounded-md border-2 border-dashed transition-colors duration-[120ms]',
        compact
          ? 'flex-wrap justify-between px-4 py-3'
          : 'flex-col justify-center px-6 py-10 text-center',
        active ? 'border-accent bg-accent-soft' : 'border-border-strong bg-surface-2/50',
      )}
    >
      {compact ? (
        <>
          <p className="flex items-center gap-2 text-body text-muted">
            <Upload aria-hidden className="size-4" />
            {t('uniqueize.dropMore')}
          </p>
          {buttons}
        </>
      ) : (
        <>
          <Upload aria-hidden className="size-8 text-muted" />
          <div className="flex flex-col gap-1">
            <p className="text-body font-medium text-fg">{t('uniqueize.drop')}</p>
            <p className="text-small text-muted">
              <Trans
                i18nKey="uniqueize.dropHint"
                components={{ code: <code className="font-mono text-code" /> }}
              />
            </p>
          </div>
          {buttons}
        </>
      )}
    </div>
  );
}

/** A ready site's result name: shown as a button, edited in place (Enter or leaving saves). */
function SaveAsCell({
  row,
  planned,
  exists,
  replacing,
  onRename,
}: {
  row: SiteRow;
  planned: PlannedName | undefined;
  /** Something with the chosen name is already there. */
  exists: boolean;
  /** "If the result already exists" is Replace it. */
  replacing: boolean;
  onRename: (customName: string | undefined) => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  /** Enter and Escape give the focus back to the name; clicking elsewhere leaves it there. */
  const refocus = useRef(false);
  const editing = draft !== null;
  useEffect(() => {
    if (editing) inputRef.current?.focus();
    else if (refocus.current) {
      refocus.current = false;
      buttonRef.current?.focus();
    }
  }, [editing]);
  const ext = extOf(row.name, row.kind);
  if (row.state !== 'ok' || !planned) return <span className="text-muted">—</span>;
  const base = planned.name.slice(0, planned.name.length - ext.length);
  const commit = () => {
    if (draft === null) return;
    const value = draft.trim();
    setDraft(null);
    // Unchanged keeps what was there (an automatic name stays automatic).
    if (value === base) return;
    // Empty, or the default again, goes back to the default name.
    onRename(value === '' || value === defaultBase(row.name, row.kind) ? undefined : value);
  };
  if (draft !== null) {
    const nameError = draft.trim() === '' ? null : outputNameError(draft.trim());
    const error = nameError ? issueText(nameError) : undefined;
    return (
      <div className="flex flex-col gap-0.5 py-1">
        <Input
          ref={inputRef}
          mono
          spellCheck={false}
          aria-label={t('uniqueize.copyName', { name: row.name })}
          aria-invalid={error ? true : undefined}
          className="h-7"
          value={draft}
          placeholder={defaultBase(row.name, row.kind)}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              refocus.current = true;
              commit();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              refocus.current = true;
              setDraft(null);
            }
          }}
          trailing={ext ? <span className="pe-2 font-mono text-code text-muted">{ext}</span> : null}
        />
        {error ? (
          <TruncatedText className="block text-small text-danger">{error}</TruncatedText>
        ) : null}
      </div>
    );
  }
  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex min-w-0 items-center gap-0.5">
        <button
          ref={buttonRef}
          type="button"
          onClick={() => setDraft(base)}
          aria-label={t('uniqueize.rename', { name: row.name, current: planned.name })}
          className="group -mx-1 flex min-w-0 items-center gap-1.5 rounded-sm px-1 py-0.5 text-start hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent"
        >
          <TruncatedText
            className={cn('font-mono text-code', planned.error ? 'text-danger' : 'text-fg')}
          >
            {planned.name}
          </TruncatedText>
          <Pencil aria-hidden className="size-3.5 shrink-0 text-muted group-hover:text-fg" />
        </button>
        {row.customName !== undefined ? (
          <IconButton
            label={t('uniqueize.useDefault', { name: uniqueName(row.name, row.kind) })}
            icon={<RotateCcw />}
            size="sm"
            className="size-6 shrink-0"
            onClick={() => onRename(undefined)}
          />
        ) : null}
      </div>
      {planned.error ? (
        <TruncatedText className="block text-small text-danger">{planned.error}</TruncatedText>
      ) : exists ? (
        <TruncatedText
          className={cn('block text-small', replacing ? 'text-warning' : 'text-muted')}
        >
          {replacing ? t('uniqueize.existsReplace') : t('uniqueize.existsNumber')}
        </TruncatedText>
      ) : null}
    </div>
  );
}

function SiteTable({
  rows,
  names,
  existing,
  replacing,
  onRemove,
  onRename,
}: {
  rows: SiteRow[];
  names: Map<string, PlannedName>;
  existing: ReadonlySet<string>;
  replacing: boolean;
  onRemove: (id: string) => void;
  onRename: (id: string, customName: string | undefined) => void;
}) {
  const { t } = useTranslation();
  return (
    // Columns go by the table's own width (the sidebar can fold): Status and Remove always fit
    // whole; Name and Save as share what is left; Size, Contents and then Location give way.
    <div className="@container max-h-[400px] overflow-y-auto rounded-md border border-border">
      <Table aria-label={t('uniqueize.sites')} className="table-fixed">
        <THead>
          <Tr>
            <Th>{t('uniqueize.columns.name')}</Th>
            <Th>{t('uniqueize.columns.saveAs')}</Th>
            <Th className="w-[18%] @max-[1099px]:hidden">{t('uniqueize.columns.location')}</Th>
            <Th className="w-40 @max-[859px]:hidden">{t('uniqueize.columns.contents')}</Th>
            <Th className="w-24 text-end @max-[699px]:hidden">{t('uniqueize.columns.size')}</Th>
            <Th className="w-36">{t('uniqueize.columns.status')}</Th>
            <Th className="w-12 px-2">
              <span className="sr-only">{t('uniqueize.columns.remove')}</span>
            </Th>
          </Tr>
        </THead>
        <TBody>
          {rows.map((row) => {
            const status = rowStatus(row);
            // A file that is neither a folder nor a .zip (a .rar, a page) shows as a plain file.
            const notSite = row.reason === 'unsupported' || row.reason === 'not-zip';
            const Icon = notSite ? File : row.kind === 'zip' ? FileArchive : Folder;
            return (
              <Tr key={row.id}>
                <Td className="overflow-visible">
                  <div className="flex min-w-0 items-center gap-2">
                    <Icon aria-hidden className="size-4 shrink-0 text-muted" />
                    <TruncatedText always tooltip={row.path}>
                      {row.name}
                    </TruncatedText>
                    <span className="sr-only">
                      {notSite
                        ? t('uniqueize.kindFile')
                        : row.kind === 'zip'
                          ? t('uniqueize.kindArchive')
                          : t('uniqueize.kindFolder')}
                    </span>
                  </div>
                  {/* The badge says it briefly and shows the whole reason on hover. */}
                  {row.error ? <span className="sr-only">, {row.error}</span> : null}
                </Td>
                <Td className="overflow-visible">
                  <SaveAsCell
                    row={row}
                    planned={names.get(row.id)}
                    exists={existing.has(names.get(row.id)?.path ?? '')}
                    replacing={replacing}
                    onRename={(name) => onRename(row.id, name)}
                  />
                </Td>
                <Td className="text-muted @max-[1099px]:hidden">
                  <PathText path={row.folder} max={28} />
                </Td>
                <Td className="tabular text-muted @max-[859px]:hidden">
                  {/* One line each, so a row keeps its 36 px. */}
                  {contentsText(row) || '—'}
                </Td>
                <Td className="tabular text-end text-muted @max-[699px]:hidden">
                  {row.size !== undefined ? formatBytes(row.size) : '—'}
                </Td>
                <Td className="overflow-visible">
                  {status && row.error ? (
                    <Tooltip content={row.error}>
                      <span
                        // A tab stop, so the keyboard can open the reason too.
                        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
                        tabIndex={0}
                        className="inline-flex cursor-help rounded-full focus-visible:outline-2 focus-visible:outline-accent"
                      >
                        <Badge tone={status.tone}>{status.label}</Badge>
                      </span>
                    </Tooltip>
                  ) : status ? (
                    <Badge tone={status.tone}>{status.label}</Badge>
                  ) : (
                    <Spinner className="size-3" label={t('uniqueize.checkingOne')} />
                  )}
                </Td>
                {/* px-2 leaves room for the 28 px button (cells truncate). */}
                <Td className="px-2">
                  <IconButton
                    label={t('uniqueize.remove', { name: row.name })}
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
