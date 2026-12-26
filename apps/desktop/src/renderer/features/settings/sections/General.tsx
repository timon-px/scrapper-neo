import { LANGUAGES, type LanguageSetting } from '@scrapper/i18n/languages';
import { FolderOpen, Monitor, Moon, Sun } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../components/ui/button';
import { Dialog } from '../../../components/ui/dialog';
import { Field, Input } from '../../../components/ui/input';
import { Segmented } from '../../../components/ui/segmented';
import { Select } from '../../../components/ui/select';
import { call } from '../../../lib/api';
import { folderError } from '../../../lib/folder';
import { useSectionDraft } from '../draft';
import { NumberField, SettingsGroup } from '../fields';
import { SectionSkeleton } from '../SectionSkeleton';

export function GeneralSection() {
  const { t } = useTranslation();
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
        <Field label={t('firstRun.folder')} error={errors.defaultOutputDir}>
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
                    title: t('firstRun.chooseFolder'),
                    ...(draft.defaultOutputDir ? { defaultPath: draft.defaultOutputDir } : {}),
                  });
                  if (picked) void setFolder(picked.path);
                }}
              >
                {t('common.browse')}
              </Button>
            }
          />
        </Field>
        <div className="flex flex-col gap-1.5">
          <span className="text-body font-medium text-fg">{t('settings.general.afterJob')}</span>
          <Segmented
            aria-label={t('settings.general.afterJob')}
            className="self-start"
            value={draft.afterJob}
            onValueChange={(v) => set('afterJob', v)}
            options={[
              { value: 'notify', label: t('settings.general.afterJobNotify') },
              { value: 'openFolder', label: t('settings.general.afterJobOpen') },
              { value: 'nothing', label: t('settings.general.afterJobNothing') },
            ]}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-body font-medium text-fg">{t('settings.general.theme')}</span>
          <Segmented
            aria-label={t('settings.general.theme')}
            className="self-start"
            value={draft.theme}
            onValueChange={(v) => set('theme', v, { immediate: true })}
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
        <div className="flex flex-col gap-1.5">
          <span className="text-body font-medium text-fg">{t('settings.general.language')}</span>
          <Select<LanguageSetting>
            aria-label={t('settings.general.language')}
            className="w-60"
            value={draft.language}
            onValueChange={(v) => set('language', v, { immediate: true })}
            options={[
              { value: 'system', label: t('settings.general.languageSystem') },
              // Each language in its own name, so anyone can find theirs.
              ...LANGUAGES.map((l) => ({ value: l.code, label: l.name })),
            ]}
          />
        </div>
      </SettingsGroup>
      <SettingsGroup title={t('settings.general.jobs')}>
        <NumberField
          label={t('settings.general.concurrent')}
          description={t('settings.general.concurrentHint')}
          value={draft.maxConcurrentJobs}
          min={1}
          max={4}
          error={errors.maxConcurrentJobs}
          onChange={(v, error) => set('maxConcurrentJobs', v, { error })}
        />
        <NumberField
          label={t('settings.general.history')}
          description={t('settings.general.historyHint')}
          value={draft.historyLimit}
          min={50}
          max={5000}
          error={errors.historyLimit}
          onChange={(v, error) => set('historyLimit', v, { error })}
        />
      </SettingsGroup>
      <SettingsGroup title={t('settings.general.responsibleUse')}>
        <p className="text-body text-muted">{t('settings.general.responsibleUseAccepted')}</p>
        <Button className="self-start" onClick={() => setNotice(true)}>
          {t('settings.general.viewNotice')}
        </Button>
      </SettingsGroup>
      <Dialog
        open={notice}
        onOpenChange={setNotice}
        size="notice"
        title={t('settings.general.responsibleUse')}
      >
        <p className="text-body text-muted">{t('firstRun.notice')}</p>
      </Dialog>
    </div>
  );
}
