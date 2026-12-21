import { FolderOpen, Monitor, Moon, Sun } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../../components/ui/button';
import { Dialog } from '../../../components/ui/dialog';
import { Field, Input } from '../../../components/ui/input';
import { Segmented } from '../../../components/ui/segmented';
import { call } from '../../../lib/api';
import { PRODUCT_NAME } from '../../../lib/edition';
import { useSectionDraft } from '../draft';
import { NumberField, SettingsGroup } from '../fields';
import { SectionSkeleton } from '../SectionSkeleton';

export const DIR_MISSING = "This folder doesn't exist";
export const DIR_READONLY = "Scrapper can't write to this folder";

/** Checks a folder; returns the inline error or null. */
export async function folderError(path: string): Promise<string | null> {
  if (!path.trim()) return DIR_MISSING;
  const r = await call('validate.directory', { path });
  return !r.exists ? DIR_MISSING : !r.writable ? DIR_READONLY : null;
}

export function GeneralSection() {
  const { draft, errors, set, setError } = useSectionDraft('general');
  const [notice, setNotice] = useState(false);
  if (!draft) return <SectionSkeleton />;

  const setFolder = async (path: string) => {
    set('defaultOutputDir', path, { error: null });
    const err = await folderError(path);
    if (err) setError('defaultOutputDir', err);
  };

  return (
    <div className="flex flex-col gap-5">
      <SettingsGroup>
        <Field label="Default output folder" error={errors.defaultOutputDir}>
          <Input
            mono
            spellCheck={false}
            value={draft.defaultOutputDir}
            onChange={(e) => void setFolder(e.target.value)}
            trailing={
              <Button
                size="sm"
                variant="ghost"
                icon={<FolderOpen />}
                onClick={async () => {
                  const picked = await call('dialog.pickDirectory', {
                    title: 'Choose the default output folder',
                    ...(draft.defaultOutputDir ? { defaultPath: draft.defaultOutputDir } : {}),
                  });
                  if (picked) void setFolder(picked.path);
                }}
              >
                Browse
              </Button>
            }
          />
        </Field>
        <div className="flex flex-col gap-1.5">
          <span className="text-body font-medium text-fg">After a job finishes</span>
          <Segmented
            aria-label="After a job finishes"
            className="self-start"
            value={draft.afterJob}
            onValueChange={(v) => set('afterJob', v)}
            options={[
              { value: 'notify', label: 'Notify' },
              { value: 'openFolder', label: 'Open folder' },
              { value: 'nothing', label: 'Do nothing' },
            ]}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-body font-medium text-fg">Theme</span>
          <Segmented
            aria-label="Theme"
            className="self-start"
            value={draft.theme}
            onValueChange={(v) => set('theme', v, { immediate: true })}
            options={[
              { value: 'system', label: 'System', icon: <Monitor aria-hidden /> },
              { value: 'light', label: 'Light', icon: <Sun aria-hidden /> },
              { value: 'dark', label: 'Dark', icon: <Moon aria-hidden /> },
            ]}
          />
        </div>
      </SettingsGroup>
      <SettingsGroup title="Jobs">
        <NumberField
          label="Jobs at the same time"
          description="Further jobs wait in the queue."
          value={draft.maxConcurrentJobs}
          min={1}
          max={4}
          error={errors.maxConcurrentJobs}
          onChange={(v, error) => set('maxConcurrentJobs', v, { error })}
        />
        <NumberField
          label="Jobs kept in history"
          description="Older finished jobs are removed from the list at start-up. Their files stay on disk."
          value={draft.historyLimit}
          min={50}
          max={5000}
          error={errors.historyLimit}
          onChange={(v, error) => set('historyLimit', v, { error })}
        />
      </SettingsGroup>
      <SettingsGroup title="Responsible use">
        <p className="text-body text-muted">
          You accepted the responsible-use notice when you first started {PRODUCT_NAME}.
        </p>
        <Button className="self-start" onClick={() => setNotice(true)}>
          View notice
        </Button>
      </SettingsGroup>
      <Dialog open={notice} onOpenChange={setNotice} size="notice" title="Responsible use">
        <p className="text-body text-muted">
          {PRODUCT_NAME} saves copies of web pages and rewrites HTML files on your computer. Only
          copy content you are entitled to use. The app does not bypass logins, paywalls or other
          protections.
        </p>
      </Dialog>
    </div>
  );
}
