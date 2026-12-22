import type { ScrapeOptions } from '@scrapper/contracts';
import { FolderOpen, Globe, MousePointerClick } from 'lucide-react';
import { Button } from '../../../components/ui/button';
import { Field, Input } from '../../../components/ui/input';
import { Segmented } from '../../../components/ui/segmented';
import { Switch } from '../../../components/ui/switch';
import { call } from '../../../lib/api';
import { TransformGroups } from '../../uniqueize/TransformGroups';
import { useSectionDraft } from '../draft';
import { SettingsGroup } from '../fields';
import { SectionSkeleton } from '../SectionSkeleton';
import { folderError } from '../../../lib/folder';

const DEFAULT_PLACEHOLDER = '{offer}';
const PLACEHOLDER_ERROR = 'Enter a placeholder of 1 to 200 characters';
const placeholderError = (v: string) => (v.length < 1 || v.length > 200 ? PLACEHOLDER_ERROR : null);

/** The capture option switches (Capture defaults and capture presets). */
export function ScrapeOptionFields({
  options,
  onChange,
  placeholderError: error,
  showComputedStyles = true,
}: {
  options: Pick<
    ScrapeOptions,
    'stripTrackers' | 'replaceLinks' | 'linkPlaceholder' | 'computedStyles'
  >;
  onChange: (key: keyof ScrapeOptions, value: boolean | string) => void;
  placeholderError?: string | undefined;
  showComputedStyles?: boolean;
}) {
  return (
    <div className="flex flex-col gap-4">
      <Switch
        checked={options.stripTrackers}
        onCheckedChange={(v) => onChange('stripTrackers', v)}
        label="Strip trackers and SEO meta"
        description="Removes analytics, ad and social scripts and non-functional meta tags."
      />
      <div className="flex flex-col gap-2">
        <Switch
          checked={options.replaceLinks}
          onCheckedChange={(v) => {
            onChange('replaceLinks', v);
            // A hidden field must not keep the draft unsavable.
            if (!v && error) onChange('linkPlaceholder', DEFAULT_PLACEHOLDER);
          }}
          label="Replace links with placeholder"
        />
        {options.replaceLinks ? (
          <Field label="Link placeholder" hideLabel error={error}>
            <Input
              mono
              className="max-w-60"
              value={options.linkPlaceholder}
              onChange={(e) => onChange('linkPlaceholder', e.target.value)}
            />
          </Field>
        ) : null}
      </div>
      {showComputedStyles ? (
        <Switch
          checked={options.computedStyles}
          onCheckedChange={(v) => onChange('computedStyles', v)}
          label="Capture computed styles"
          description="Interactive captures only: inline every CSS rule the browser applied."
        />
      ) : null}
    </div>
  );
}

export function CaptureDefaultsSection() {
  const { draft, errors, set } = useSectionDraft('scrape');
  if (!draft) return <SectionSkeleton />;
  return (
    <div className="flex flex-col gap-5">
      <SettingsGroup>
        <div className="flex flex-col gap-1.5">
          <span className="text-body font-medium text-fg">Default mode</span>
          <Segmented
            aria-label="Default mode"
            className="self-start"
            value={draft.defaultMode}
            onValueChange={(v) => set('defaultMode', v)}
            options={[
              { value: 'static', label: 'Static', icon: <Globe aria-hidden /> },
              {
                value: 'interactive',
                label: 'Interactive',
                icon: <MousePointerClick aria-hidden />,
              },
            ]}
          />
        </div>
        <ScrapeOptionFields
          options={draft}
          showComputedStyles={draft.defaultMode === 'interactive'}
          placeholderError={errors.linkPlaceholder}
          onChange={(key, value) =>
            set(
              key,
              value,
              key === 'linkPlaceholder' ? { error: placeholderError(String(value)) } : {},
            )
          }
        />
      </SettingsGroup>
    </div>
  );
}

export function UniqueizeDefaultsSection() {
  const { draft, errors, set, setError, settings } = useSectionDraft('uniqueize');
  if (!draft) return <SectionSkeleton />;

  const setFolder = async (path: string) => {
    set('fixedOutputDir', path, { error: null });
    const err = await folderError(path);
    if (err) setError('fixedOutputDir', err);
  };

  return (
    <div className="flex flex-col gap-5">
      <SettingsGroup
        title="Transforms"
        description="Applied when the Uniqueize screen opens without a default preset."
      >
        <TransformGroups
          columns={1}
          transforms={draft.transforms}
          linkPlaceholder={draft.linkPlaceholder}
          textRewriteAvailable={settings?.experimental.textRewrite.enabled ?? false}
          placeholderError={errors.linkPlaceholder}
          onTransform={(key, v) => set(`transforms.${key}`, v)}
          onPlaceholder={(v) => set('linkPlaceholder', v, { error: placeholderError(v) })}
        />
      </SettingsGroup>
      <SettingsGroup title="Output">
        <div className="flex flex-col gap-1.5">
          <span className="text-body font-medium text-fg">Save unique files to</span>
          <Segmented
            aria-label="Save unique files to"
            className="self-start"
            value={draft.outputDirMode}
            onValueChange={(v) => {
              set('outputDirMode', v);
              if (v === 'sameAsFirstInput') setError('fixedOutputDir', null);
            }}
            options={[
              { value: 'sameAsFirstInput', label: 'Folder of the first file' },
              { value: 'fixed', label: 'A fixed folder' },
            ]}
          />
        </div>
        {draft.outputDirMode === 'fixed' ? (
          <Field label="Fixed folder" error={errors.fixedOutputDir}>
            <Input
              mono
              spellCheck={false}
              value={draft.fixedOutputDir ?? ''}
              onChange={(e) => void setFolder(e.target.value)}
              trailing={
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<FolderOpen />}
                  onClick={async () => {
                    const picked = await call('dialog.pickDirectory', {
                      title: 'Choose where to save unique files',
                      ...(draft.fixedOutputDir ? { defaultPath: draft.fixedOutputDir } : {}),
                    });
                    if (picked) void setFolder(picked.path);
                  }}
                >
                  Browse
                </Button>
              }
            />
          </Field>
        ) : null}
        <div className="flex flex-col gap-1.5">
          <span className="text-body font-medium text-fg">If a file already exists</span>
          <Segmented
            aria-label="If a file already exists"
            className="self-start"
            value={draft.onCollision}
            onValueChange={(v) => set('onCollision', v)}
            options={[
              { value: 'overwrite', label: 'Overwrite' },
              { value: 'suffix', label: 'Add number' },
            ]}
          />
        </div>
      </SettingsGroup>
    </div>
  );
}
