import {
  proxyLabel,
  type Preset,
  type ScrapeInput,
  type ScrapeOptions,
  type Settings,
} from '@scrapper/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import {
  Check,
  ChevronDown,
  ClipboardPaste,
  FolderOpen,
  Globe,
  Link2,
  MousePointerClick,
  Settings2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '../../components/ui/button';
import { Card, CardHeader } from '../../components/ui/card';
import { IconButton } from '../../components/ui/icon-button';
import { Field, Input } from '../../components/ui/input';
import { DropdownMenu, type MenuItem } from '../../components/ui/menu';
import { proxyOptionIcon } from '../../components/ui/flag';
import { Page, PageHeader, Skeleton } from '../../components/ui/misc';
import { Segmented } from '../../components/ui/segmented';
import { Select } from '../../components/ui/select';
import { Switch } from '../../components/ui/switch';
import { notify } from '../../components/ui/toast';
import { ApiError, call } from '../../lib/api';
import { folderError } from '../../lib/folder';
import { keys, usePresets, useSettings } from '../../lib/queries';
import { useShortcuts } from '../../lib/shortcuts';
import { cn } from '../../lib/utils';
import { SavePresetDialog } from '../presets/SavePresetDialog';
import { RecentCaptures } from './RecentCaptures';

type Mode = 'static' | 'interactive';

/** The Proxy select's value for a direct capture. */
export const NO_PROXY = 'none';

/** SCR-IN-1 copy; other cases come from `validate.url`. */
const URL_EMPTY = 'Enter a web address';
const URL_ERROR = 'Enter a web address that starts with http:// or https://';
export const RERUN_DIR_GONE = 'The original output folder no longer exists — choose a new one';

const MODE_HELP: Record<Mode, string> = {
  static: 'Download the page as the server sends it.',
  interactive: 'Open a browser window, click through the page, and capture each state.',
};

function isTextTarget(t: EventTarget | null): boolean {
  return (
    t instanceof HTMLElement &&
    (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))
  );
}

/** PART 9 §6.1 Capture screen. */
export function CaptureScreen({
  initialMode,
  rerunJobId,
}: {
  initialMode?: Mode;
  /** HIS-3: a job whose output folder is gone; its input pre-fills the form. */
  rerunJobId?: string;
}) {
  const settings = useSettings();
  const presets = usePresets('scrape');
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [url, setUrl] = useState('');
  const [mode, setMode] = useState<Mode>(initialMode ?? 'static');
  const [outputDir, setOutputDir] = useState('');
  const [options, setOptions] = useState<ScrapeOptions | null>(null);
  const [presetId, setPresetId] = useState<string | undefined>();
  const [urlError, setUrlError] = useState<string | null>(null);
  const [dirError, setDirError] = useState<string | null>(null);
  const [normalized, setNormalized] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [parentJobId, setParentJobId] = useState<string | undefined>();
  const [proxyId, setProxyId] = useState<string>(NO_PROXY);

  const proxies = settings.data?.network.proxies ?? [];
  // A proxy deleted in Settings meanwhile falls back to a direct capture.
  const selectedProxy = proxies.some((p) => p.id === proxyId) ? proxyId : NO_PROXY;
  const urlRef = useRef<HTMLInputElement>(null);
  const dirRef = useRef<HTMLInputElement>(null);

  // Defaults from settings, then the default preset, once both have loaded.
  const [initialised, setInitialised] = useState(false);
  if (!initialised && settings.data && presets.data) {
    const s = settings.data.scrape;
    const def = presets.data.find((p) => p.isDefault);
    setInitialised(true);
    if (!initialMode) setMode(s.defaultMode);
    setOutputDir(settings.data.general.defaultOutputDir);
    setProxyId(settings.data.network.defaultProxyId ?? NO_PROXY);
    setOptions(
      def
        ? (def.options as ScrapeOptions)
        : {
            stripTrackers: s.stripTrackers,
            replaceLinks: s.replaceLinks,
            linkPlaceholder: s.linkPlaceholder,
            computedStyles: s.computedStyles,
          },
    );
    setPresetId(def?.id);
  }

  useEffect(() => {
    if (initialised && !rerunJobId) urlRef.current?.focus();
  }, [initialised, rerunJobId]);

  // HIS-3: pre-fill from the job, with the folder error shown.
  useEffect(() => {
    if (!initialised || !rerunJobId) return;
    let alive = true;
    void call('jobs.get', { id: rerunJobId })
      .then(({ job }) => {
        if (!alive || job.type !== 'scrape') return;
        const input = job.input as ScrapeInput;
        setUrl(input.url);
        setMode(input.mode);
        setOptions(input.options);
        setPresetId(undefined);
        setOutputDir(input.outputDir);
        // The job's proxy when it is still saved; otherwise the default stays selected.
        if (!input.proxyId) setProxyId(NO_PROXY);
        else if (
          qc
            .getQueryData<Settings>(keys.settings)
            ?.network.proxies.some((p) => p.id === input.proxyId)
        ) {
          setProxyId(input.proxyId);
        }
        setDirError(RERUN_DIR_GONE);
        setParentJobId(job.id);
        dirRef.current?.focus();
      })
      .catch(() => notify.error("The job couldn't be loaded."));
    return () => {
      alive = false;
    };
  }, [initialised, rerunJobId, qc]);

  /** Returns the normalised URL, or null with the inline error shown. */
  const checkUrl = async (value: string, onBlur = false): Promise<string | null> => {
    const v = value.trim();
    if (!v) {
      setNormalized(null);
      setUrlError(onBlur ? null : URL_EMPTY);
      return null;
    }
    try {
      const r = await call('validate.url', { url: v });
      setUrlError(null);
      setNormalized(r.normalized !== v ? r.normalized : null);
      return r.normalized;
    } catch (e) {
      setNormalized(null);
      setUrlError(e instanceof ApiError ? e.message : URL_ERROR);
      return null;
    }
  };

  const checkDir = async (path: string): Promise<boolean> => {
    const error = await folderError(path);
    setDirError(error);
    return error === null;
  };

  // Global paste on this screen: fills the URL when the focus is not in a field.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (isTextTarget(e.target)) return;
      const text = e.clipboardData?.getData('text/plain').trim();
      if (!text) return;
      e.preventDefault();
      setUrl(text);
      urlRef.current?.focus();
      void checkUrl(text, true);
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  });

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!options || submitting) return;
    const [okUrl, okDir] = await Promise.all([checkUrl(url), checkDir(outputDir)]);
    if (!okUrl) return urlRef.current?.focus();
    if (!okDir) return dirRef.current?.focus();
    setSubmitting(true);
    try {
      const { job } = await call('jobs.createScrape', {
        url: okUrl,
        mode,
        outputDir,
        options: { ...options, computedStyles: mode === 'interactive' && options.computedStyles },
        ...(presetId ? { presetId } : {}),
        ...(parentJobId ? { parentJobId } : {}),
        ...(selectedProxy !== NO_PROXY ? { proxyId: selectedProxy } : {}),
      });
      void qc.invalidateQueries({ queryKey: keys.jobs });
      void navigate({ to: '/jobs/$jobId', params: { jobId: job.id } });
    } catch (err) {
      setSubmitting(false);
      if (err instanceof ApiError) {
        const fields = err.issues.map((i) => i.path[0]);
        if (fields.includes('url')) {
          setUrlError(err.message);
          return urlRef.current?.focus();
        }
        if (fields.includes('outputDir')) {
          setDirError(err.message);
          return dirRef.current?.focus();
        }
        notify.error(err.message);
        return;
      }
      notify.error("The capture couldn't be started.");
    }
  };

  useShortcuts([{ keys: 'Mod+Enter', label: 'Start capture', run: () => void submit() }]);

  const browse = async () => {
    const picked = await call('dialog.pickDirectory', {
      title: 'Choose where to save the capture',
      ...(outputDir ? { defaultPath: outputDir } : {}),
    });
    if (picked) {
      setOutputDir(picked.path);
      setDirError(null);
    }
  };

  const paste = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (text) {
        setUrl(text);
        void checkUrl(text, true);
      }
    } catch {
      notify.error("The clipboard couldn't be read.");
    }
    urlRef.current?.focus();
  };

  const applyPreset = (p: Preset) => {
    setPresetId(p.id);
    setOptions(p.options as ScrapeOptions);
  };

  const setOption = <K extends keyof ScrapeOptions>(key: K, value: ScrapeOptions[K]) => {
    setOptions((o) => (o ? { ...o, [key]: value } : o));
    setPresetId(undefined);
  };

  const presetName = presets.data?.find((p) => p.id === presetId)?.name ?? 'Default';
  const presetItems: Array<MenuItem | 'separator'> = [
    ...(presets.data ?? []).map((p) => ({
      label: p.name,
      icon: p.id === presetId ? <Check /> : <span className="size-4" />,
      onSelect: () => applyPreset(p),
    })),
    ...(presets.data?.length ? (['separator'] as const) : []),
    { label: 'Save as preset…', onSelect: () => setSaveOpen(true) },
    {
      label: 'Manage presets…',
      onSelect: () => void navigate({ to: '/settings/$section', params: { section: 'presets' } }),
    },
  ];

  return (
    <Page>
      <PageHeader title="Capture" subtitle="Save a web page with all its assets for offline use" />
      <div className="flex flex-col gap-4">
        <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-4">
          <Card padding="lg" className="@container flex flex-col gap-5">
            <Field
              label="Page address"
              error={urlError}
              description={normalized ? `Will capture ${normalized}` : undefined}
            >
              <Input
                ref={urlRef}
                size="lg"
                mono
                type="text"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                placeholder="https://example.com/page"
                leadingIcon={<Link2 />}
                value={url}
                onChange={(e) => {
                  setUrl(e.target.value);
                  if (urlError) setUrlError(null);
                }}
                onBlur={() => void checkUrl(url, true)}
                trailing={
                  <>
                    <IconButton
                      label="Paste"
                      icon={<ClipboardPaste />}
                      size="sm"
                      onClick={() => void paste()}
                    />
                    {url ? (
                      <IconButton
                        label="Clear"
                        icon={<X />}
                        size="sm"
                        onClick={() => {
                          setUrl('');
                          setUrlError(null);
                          setNormalized(null);
                          urlRef.current?.focus();
                        }}
                      />
                    ) : null}
                  </>
                }
              />
            </Field>

            <div className="flex flex-col gap-1.5">
              <Segmented<Mode>
                aria-label="Capture mode"
                value={mode}
                onValueChange={setMode}
                className="self-start"
                options={[
                  { value: 'static', label: 'Static', icon: <Globe aria-hidden /> },
                  {
                    value: 'interactive',
                    label: 'Interactive',
                    icon: <MousePointerClick aria-hidden />,
                  },
                ]}
              />
              <p className="text-small text-muted">{MODE_HELP[mode]}</p>
            </div>

            {initialised ? (
              // Save to and Proxy share a row; they stack when the card is narrow.
              <div
                className={cn(
                  'grid items-start gap-4',
                  proxies.length > 0 &&
                    'grid-cols-[minmax(0,1fr)_minmax(200px,248px)] @max-[34rem]:grid-cols-1',
                )}
              >
                <Field label="Save to" error={dirError}>
                  <Input
                    ref={dirRef}
                    mono
                    spellCheck={false}
                    value={outputDir}
                    onChange={(e) => {
                      setOutputDir(e.target.value);
                      if (dirError) setDirError(null);
                    }}
                    trailing={
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={<FolderOpen />}
                        onClick={() => void browse()}
                      >
                        Browse
                      </Button>
                    }
                  />
                </Field>
                {proxies.length > 0 ? (
                  <div className="flex min-w-0 items-end gap-1">
                    <Field label="Proxy" className="min-w-0 flex-1">
                      <Select
                        value={selectedProxy}
                        onValueChange={setProxyId}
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
                    <IconButton
                      label="Manage proxies"
                      icon={<Settings2 />}
                      onClick={() =>
                        void navigate({ to: '/settings/$section', params: { section: 'proxies' } })
                      }
                    />
                  </div>
                ) : null}
              </div>
            ) : (
              <Skeleton className="h-[58px]" />
            )}
          </Card>

          <Card padding="lg">
            <CardHeader
              title="Options"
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
              <div className="flex flex-col gap-4">
                <Switch
                  checked={options.stripTrackers}
                  onCheckedChange={(v) => setOption('stripTrackers', v)}
                  label="Strip trackers and SEO meta"
                  description="Removes analytics, ad and social scripts and non-functional meta tags. Manage the lists in Settings → Filters."
                />
                <div className="flex flex-col gap-2">
                  <Switch
                    checked={options.replaceLinks}
                    onCheckedChange={(v) => setOption('replaceLinks', v)}
                    label="Replace links with placeholder"
                  />
                  {options.replaceLinks ? (
                    <Field label="Placeholder" hideLabel>
                      <Input
                        mono
                        className="max-w-60"
                        value={options.linkPlaceholder}
                        onChange={(e) => setOption('linkPlaceholder', e.target.value)}
                      />
                    </Field>
                  ) : null}
                </div>
                {mode === 'interactive' ? (
                  <Switch
                    checked={options.computedStyles}
                    onCheckedChange={(v) => setOption('computedStyles', v)}
                    label="Capture computed styles"
                    description="Inline every CSS rule the browser applied, including styles injected by scripts."
                  />
                ) : null}
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                <Skeleton className="h-10" />
                <Skeleton className="h-6" />
              </div>
            )}
          </Card>

          <div className="flex justify-end">
            <Button
              type="submit"
              variant="primary"
              size="lg"
              loading={submitting}
              shortcut="Mod+Enter"
              icon={mode === 'interactive' ? <MousePointerClick /> : <Globe />}
            >
              {mode === 'interactive' ? 'Open capture browser' : 'Start capture'}
            </Button>
          </div>
        </form>

        <RecentCaptures />
      </div>

      {options ? (
        <SavePresetDialog
          type="scrape"
          open={saveOpen}
          onOpenChange={setSaveOpen}
          options={{ ...options, computedStyles: mode === 'interactive' && options.computedStyles }}
          onSaved={(p) => {
            void qc.invalidateQueries({ queryKey: keys.presets('scrape') });
            setPresetId(p.id);
          }}
        />
      ) : null}
    </Page>
  );
}
