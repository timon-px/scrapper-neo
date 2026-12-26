import { Monitor, Moon, Sun } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/ui/button';
import { Dialog } from '../../components/ui/dialog';
import { Segmented } from '../../components/ui/segmented';
import { PathText } from '../../components/ui/table';
import { notify } from '../../components/ui/toast';
import { ApiError, call } from '../../lib/api';
import { useSettings, useUpdateSettings } from '../../lib/queries';
import type { ThemeSetting } from '../../lib/theme';

/** ONB-1 / PART 9 §6.8: shown once; blocks navigation until acknowledged. */
export function FirstRunNotice() {
  const { t } = useTranslation();
  const settings = useSettings();
  const update = useUpdateSettings();
  const [saving, setSaving] = useState(false);
  const general = settings.data?.general;
  if (!general || general.confirmResponsibleUse) return null;

  const save = (patch: Record<string, unknown>) =>
    update.mutateAsync({ section: 'general', patch }).catch((e: unknown) => {
      notify.error(e instanceof ApiError ? e.message : t('common.settingNotSaved'));
      throw e;
    });

  const changeFolder = async () => {
    const picked = await call('dialog.pickDirectory', {
      title: t('firstRun.chooseFolder'),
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
      title={t('firstRun.title')}
      footer={
        <Button variant="primary" loading={saving} onClick={() => void start()}>
          {t('firstRun.start')}
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        <p className="text-body text-muted">{t('firstRun.notice')}</p>
        <div className="flex flex-col gap-1.5">
          <span className="text-body font-medium text-fg">{t('firstRun.folder')}</span>
          <div className="flex items-center gap-2 rounded-md border border-border bg-surface-2 py-1 pe-1 ps-2.5">
            <PathText
              path={general.defaultOutputDir}
              max={56}
              className="min-w-0 flex-1 truncate"
            />
            <Button size="sm" onClick={() => void changeFolder()}>
              {t('common.change')}
            </Button>
          </div>
          <p className="text-small text-muted">{t('firstRun.folderHint')}</p>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span id="first-run-theme" className="text-body font-medium text-fg">
            {t('settings.general.theme')}
          </span>
          <Segmented<ThemeSetting>
            aria-label={t('settings.general.theme')}
            value={general.theme}
            onValueChange={(theme) => void save({ theme }).catch(() => undefined)}
            options={[
              {
                value: 'system',
                label: t('settings.general.themeSystem'),
                icon: <Monitor aria-hidden />,
              },
              {
                value: 'light',
                label: t('settings.general.themeLight'),
                icon: <Sun aria-hidden />,
              },
              { value: 'dark', label: t('settings.general.themeDark'), icon: <Moon aria-hidden /> },
            ]}
          />
        </div>
      </div>
    </Dialog>
  );
}
