import { Monitor, Moon, Sun } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../components/ui/button';
import { Dialog } from '../../components/ui/dialog';
import { Segmented } from '../../components/ui/segmented';
import { PathText } from '../../components/ui/table';
import { notify } from '../../components/ui/toast';
import { ApiError, call } from '../../lib/api';
import { PRODUCT_NAME } from '../../lib/edition';
import { useSettings, useUpdateSettings } from '../../lib/queries';
import type { ThemeSetting } from '../../lib/theme';

/** ONB-1 / PART 9 §6.8: shown once; blocks navigation until acknowledged. */
export function FirstRunNotice() {
  const settings = useSettings();
  const update = useUpdateSettings();
  const [saving, setSaving] = useState(false);
  const general = settings.data?.general;
  if (!general || general.confirmResponsibleUse) return null;

  const save = (patch: Record<string, unknown>) =>
    update.mutateAsync({ section: 'general', patch }).catch((e: unknown) => {
      notify.error(e instanceof ApiError ? e.message : "The setting couldn't be saved.");
      throw e;
    });

  const changeFolder = async () => {
    const picked = await call('dialog.pickDirectory', {
      title: 'Choose the default output folder',
      defaultPath: general.defaultOutputDir,
    });
    if (picked) await save({ defaultOutputDir: picked.path }).catch(() => undefined);
  };

  const start = async () => {
    setSaving(true);
    try {
      await save({ confirmResponsibleUse: true });
    } catch {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={() => undefined}
      blocking
      size="notice"
      title="Before you start"
      footer={
        <Button variant="primary" loading={saving} onClick={() => void start()}>
          Get started
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        <p className="text-body text-muted">
          {PRODUCT_NAME} saves copies of web pages and rewrites HTML files on your computer. Only
          copy content you are entitled to use. The app does not bypass logins, paywalls or other
          protections.
        </p>
        <div className="flex flex-col gap-1.5">
          <span className="text-body font-medium text-fg">Default output folder</span>
          <div className="flex items-center gap-2 rounded-md border border-border bg-surface-2 py-1 pr-1 pl-2.5">
            <PathText
              path={general.defaultOutputDir}
              max={56}
              className="min-w-0 flex-1 truncate"
            />
            <Button size="sm" onClick={() => void changeFolder()}>
              Change
            </Button>
          </div>
          <p className="text-small text-muted">It is created the first time you save something.</p>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span id="first-run-theme" className="text-body font-medium text-fg">
            Theme
          </span>
          <Segmented<ThemeSetting>
            aria-label="Theme"
            value={general.theme}
            onValueChange={(theme) => void save({ theme }).catch(() => undefined)}
            options={[
              { value: 'system', label: 'System', icon: <Monitor aria-hidden /> },
              { value: 'light', label: 'Light', icon: <Sun aria-hidden /> },
              { value: 'dark', label: 'Dark', icon: <Moon aria-hidden /> },
            ]}
          />
        </div>
      </div>
    </Dialog>
  );
}
