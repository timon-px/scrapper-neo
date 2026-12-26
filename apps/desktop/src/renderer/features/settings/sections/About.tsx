import { useQueryClient } from '@tanstack/react-query';
import { Download, FileText, FolderOpen, RefreshCw, Upload } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../../components/ui/button';
import { Dialog } from '../../../components/ui/dialog';
import { Skeleton } from '../../../components/ui/misc';
import { notify } from '../../../components/ui/toast';
import { ApiError, call } from '../../../lib/api';
import { keys, useAppInfo } from '../../../lib/queries';
import { useUi } from '../../../lib/store';
import { installUpdate } from '../../../app/events';
import { SettingsGroup } from '../fields';
import { useTranslation } from 'react-i18next';

/** Licences of the main bundled packages (from their package.json). */
export const LICENCES: ReadonlyArray<[string, string]> = [
  ['Electron', 'MIT'],
  ['React', 'MIT'],
  ['Radix UI', 'MIT'],
  ['TanStack Query and Router', 'MIT'],
  ['better-sqlite3', 'MIT'],
  ['Drizzle ORM', 'Apache-2.0'],
  ['Zod', 'MIT'],
  ['cheerio', 'MIT'],
  ['PostCSS and postcss-value-parser', 'MIT'],
  ['undici', 'MIT'],
  ['file-type', 'MIT'],
  ['mime-types', 'MIT'],
  ['Lucide icons', 'ISC'],
  ['sonner', 'MIT'],
  ['zustand', 'MIT'],
  ['Motion', 'MIT'],
  ['cmdk', 'MIT'],
  ['electron-log', 'MIT'],
  ['ulid', 'MIT'],
  ['Inter and JetBrains Mono fonts', 'SIL Open Font License 1.1'],
];

type ImportPreview = { path: string; presets: number; filters: number; sections: number };

export function AboutSection() {
  const { t } = useTranslation();
  const info = useAppInfo();
  const updateState = useUi((s) => s.update);
  const qc = useQueryClient();
  const [update, setUpdate] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [importing, setImporting] = useState(false);
  const [licences, setLicences] = useState(false);

  const check = async () => {
    setChecking(true);
    try {
      const r = await call('updates.check');
      setUpdate(
        r.available
          ? r.version
            ? t('settings.about.available', { version: r.version })
            : t('settings.about.availableNew')
          : t('settings.about.latest'),
      );
    } catch (e) {
      setUpdate(e instanceof ApiError ? e.message : t('settings.about.checkFailed'));
    } finally {
      setChecking(false);
    }
  };

  const exportSettings = async () => {
    try {
      const r = await call('settings.export');
      if (r) notify.success(t('settings.about.exported'), { description: r.path });
    } catch (e) {
      notify.error(e instanceof ApiError ? e.message : t('settings.about.exportFailed'));
    }
  };

  const pickImport = async () => {
    try {
      const r = await call('settings.import');
      if (r) setPreview(r);
    } catch (e) {
      notify.error(e instanceof ApiError ? e.message : t('settings.about.importFailed'));
    }
  };

  const applyImport = async () => {
    if (!preview) return;
    setImporting(true);
    try {
      await call('settings.import', { path: preview.path });
      await Promise.all([
        qc.invalidateQueries({ queryKey: keys.settings }),
        qc.invalidateQueries({ queryKey: ['presets'] }),
        qc.invalidateQueries({ queryKey: ['filters'] }),
      ]);
      notify.success(t('settings.about.imported'));
      setPreview(null);
    } catch (e) {
      notify.error(e instanceof ApiError ? e.message : t('settings.about.importFailed'));
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <SettingsGroup>
        {info.data ? (
          <dl className="grid grid-cols-[140px_1fr] gap-y-1.5 text-body">
            <dt className="text-muted">{t('settings.about.version')}</dt>
            <dd className="tabular text-fg">{info.data.version}</dd>
            <dt className="text-muted">{t('settings.about.platform')}</dt>
            <dd className="text-fg">
              {info.data.platform} · {info.data.arch}
            </dd>
          </dl>
        ) : (
          <Skeleton className="h-16" />
        )}
        <div className="flex flex-wrap items-center gap-3">
          {updateState.status === 'ready' ? (
            <Button variant="primary" icon={<RefreshCw />} onClick={() => void installUpdate()}>
              {updateState.version
                ? t('update.restartVersion', { version: updateState.version })
                : t('update.restartNew')}
            </Button>
          ) : (
            <Button icon={<RefreshCw />} loading={checking} onClick={() => void check()}>
              {t('palette.checkUpdates')}
            </Button>
          )}
          <span role="status" className="text-body text-muted">
            {update}
          </span>
        </div>
      </SettingsGroup>
      <SettingsGroup
        title={t('settings.about.settingsFile')}
        description={t('settings.about.settingsFileHint')}
      >
        <div className="flex flex-wrap gap-2">
          <Button icon={<Download />} onClick={() => void exportSettings()}>
            {t('settings.about.export')}
          </Button>
          <Button icon={<Upload />} onClick={() => void pickImport()}>
            {t('settings.about.import')}
          </Button>
        </div>
      </SettingsGroup>
      <SettingsGroup title={t('settings.about.support')}>
        <div className="flex flex-wrap gap-2">
          <Button icon={<FolderOpen />} onClick={() => void call('app.openLogs')}>
            {t('settings.about.openLogs')}
          </Button>
          <Button icon={<FileText />} onClick={() => setLicences(true)}>
            {t('settings.about.licences')}
          </Button>
        </div>
      </SettingsGroup>

      <Dialog
        open={preview !== null}
        onOpenChange={(o) => !o && setPreview(null)}
        title={t('settings.about.importTitle')}
        description={preview?.path}
        footer={
          <>
            <Button onClick={() => setPreview(null)}>{t('common.cancel')}</Button>
            <Button variant="primary" loading={importing} onClick={() => void applyImport()}>
              {t('settings.about.importButton')}
            </Button>
          </>
        }
      >
        {preview ? (
          <div className="flex flex-col gap-2 text-body">
            <ul className="list-disc ps-5 text-fg">
              <li>{t('settings.about.sections', { count: preview.sections })}</li>
              <li>{t('settings.about.presets', { count: preview.presets })}</li>
              <li>{t('settings.about.filters', { count: preview.filters })}</li>
            </ul>
            <p className="text-muted">{t('settings.about.importNote')}</p>
          </div>
        ) : null}
      </Dialog>
      <Dialog
        open={licences}
        onOpenChange={setLicences}
        size="notice"
        title={t('settings.about.licences')}
      >
        <p className="mb-3 text-body text-muted">{t('settings.about.builtWith')}</p>
        <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto text-body">
          {LICENCES.map(([name, licence]) => (
            <li key={name} className="flex justify-between gap-4">
              <span className="text-fg">{name}</span>
              <span className="text-muted">{licence}</span>
            </li>
          ))}
        </ul>
      </Dialog>
    </div>
  );
}
