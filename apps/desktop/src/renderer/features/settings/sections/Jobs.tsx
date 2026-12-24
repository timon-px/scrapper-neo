import type { JobType } from '@scrapper/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { FolderOpen, Globe, MousePointerClick } from 'lucide-react';
import { useContext } from 'react';
import { Button } from '../../../components/ui/button';
import { Field, Input } from '../../../components/ui/input';
import { Segmented } from '../../../components/ui/segmented';
import { Select } from '../../../components/ui/select';
import { notify } from '../../../components/ui/toast';
import { ApiError, call } from '../../../lib/api';
import { folderError } from '../../../lib/folder';
import { keys, usePresets } from '../../../lib/queries';
import { PresetList } from '../../presets/PresetList';
import { CollisionField } from '../../uniqueize/ChangeFields';
import { SavedContext, useSectionDraft } from '../draft';
import { SettingsGroup } from '../fields';
import { SectionSkeleton } from '../SectionSkeleton';

/** "Preset": the one new jobs of a type start with (saved at once, like the other fields). */
function StartPresetField({ type }: { type: JobType }) {
  const qc = useQueryClient();
  const markSaved = useContext(SavedContext);
  const presets = usePresets(type);
  const start = presets.data?.find((p) => p.isStart);
  if (!presets.data || !start) return null;
  return (
    <Field
      label="Preset"
      className="max-w-72"
      description="Change it on the screen for one job; the next one starts here again."
    >
      <Select
        value={start.id}
        onValueChange={async (id) => {
          try {
            await call('presets.update', { id, isStart: true });
            markSaved();
          } catch (e) {
            notify.error(e instanceof ApiError ? e.message : "The preset couldn't be chosen.");
          }
          void qc.invalidateQueries({ queryKey: keys.presets(type) });
        }}
        options={presets.data.map((p) => ({ value: p.id, label: p.name }))}
      />
    </Field>
  );
}

/** Settings → Capture: how new captures start, and the capture presets. */
export function CaptureSection() {
  const { draft, set } = useSectionDraft('scrape');
  if (!draft) return <SectionSkeleton />;
  return (
    <div className="flex flex-col gap-6">
      <SettingsGroup title="New captures" description="What the Capture screen starts with.">
        <div className="flex flex-col gap-1.5">
          <span className="text-body font-medium text-fg">Mode</span>
          <Segmented
            aria-label="Mode"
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
        <StartPresetField type="scrape" />
      </SettingsGroup>
      <SettingsGroup>
        <PresetList type="scrape" />
      </SettingsGroup>
    </div>
  );
}

/**
 * Settings → Uniqueize: how new jobs start (preset, output folder, what happens to an earlier
 * result), and the uniqueize presets.
 */
export function UniqueizeSection() {
  const { draft, errors, set, setError } = useSectionDraft('uniqueize');
  if (!draft) return <SectionSkeleton />;

  const setFolder = async (path: string) => {
    set('fixedOutputDir', path, { error: null });
    const err = await folderError(path);
    if (err) setError('fixedOutputDir', err);
  };

  return (
    <div className="flex flex-col gap-6">
      <SettingsGroup
        title="New uniqueize jobs"
        description="What the Uniqueize screen starts with."
      >
        <StartPresetField type="uniqueize" />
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
              { value: 'sameAsFirstInput', label: 'Next to each site' },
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
        <CollisionField value={draft.onCollision} onChange={(v) => set('onCollision', v)} />
      </SettingsGroup>
      <SettingsGroup>
        <PresetList type="uniqueize" />
      </SettingsGroup>
    </div>
  );
}
