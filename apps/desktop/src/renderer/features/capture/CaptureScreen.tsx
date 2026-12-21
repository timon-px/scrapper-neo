import type { Preset, ScrapeOptions } from '@scrapper/contracts';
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
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '../../components/ui/button';
import { Card, CardHeader } from '../../components/ui/card';
import { Dialog } from '../../components/ui/dialog';
import { IconButton } from '../../components/ui/icon-button';
import { Field, Input } from '../../components/ui/input';
import { DropdownMenu, type MenuItem } from '../../components/ui/menu';
import { Page, PageHeader, Skeleton } from '../../components/ui/misc';
import { Segmented } from '../../components/ui/segmented';
import { Switch } from '../../components/ui/switch';
import { notify } from '../../components/ui/toast';
import { ApiError, call } from '../../lib/api';
import { keys, usePresets, useSettings } from '../../lib/queries';
import { useShortcuts } from '../../lib/shortcuts';
import { RecentCaptures } from './RecentCaptures';

type Mode = 'static' | 'interactive';

/** SCR-IN-1 copy; other cases come from `validate.url`. */
const URL_EMPTY = 'Enter a web address';
const URL_ERROR = 'Enter a web address that starts with http:// or https://';
const DIR_MISSING = "This folder doesn't exist";
const DIR_READONLY = "Scrapper can't write to this folder";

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
export function CaptureScreen({ initialMode }: { initialMode?: Mode }) {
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
    if (initialised) urlRef.current?.focus();
  }, [initialised]);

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
    if (!path.trim()) {
      setDirError(DIR_MISSING);
      return false;
    }
    const r = await call('validate.directory', { path });
    const error = !r.exists ? DIR_MISSING : !r.writable ? DIR_READONLY : null;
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
      <div className="mx-auto flex max-w-[760px] flex-col gap-4">
        <PageHeader
          title="Capture"
          subtitle="Save a web page with all its assets for offline use"
        />
        <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-4">
          <Card padding="lg" className="flex flex-col gap-5">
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

function SavePresetDialog({
  open,
  onOpenChange,
  options,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  options: ScrapeOptions;
  onSaved: (p: Preset) => void;
}) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError('Enter a name for the preset.');
    setSaving(true);
    try {
      const preset = await call('presets.create', { type: 'scrape', name: name.trim(), options });
      onSaved(preset);
      notify.success('Preset saved', { description: preset.name });
      setName('');
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The preset couldn't be saved.");
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Save as preset" size="confirm">
      <form id="save-preset" onSubmit={(e) => void save(e)} className="flex flex-col gap-4">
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
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="submit" variant="primary" loading={saving}>
            Save preset
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
