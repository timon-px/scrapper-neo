import { useQueryClient } from '@tanstack/react-query';
import { Download, FileText, FolderOpen, RefreshCw, Upload } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../../components/ui/button';
import { Dialog } from '../../../components/ui/dialog';
import { Skeleton } from '../../../components/ui/misc';
import { notify } from '../../../components/ui/toast';
import { ApiError, call } from '../../../lib/api';
import { PRODUCT_NAME } from '../../../lib/edition';
import { keys, useAppInfo } from '../../../lib/queries';
import { useUi } from '../../../lib/store';
import { installUpdate } from '../../../app/events';
import { SettingsGroup } from '../fields';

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
        r.available ? `Version ${r.version ?? ''} is available.` : 'You have the latest version.',
      );
    } catch (e) {
      setUpdate(e instanceof ApiError ? e.message : "Updates couldn't be checked.");
    } finally {
      setChecking(false);
    }
  };

  const exportSettings = async () => {
    try {
      const r = await call('settings.export');
      if (r) notify.success('Settings exported', { description: r.path });
    } catch (e) {
      notify.error(e instanceof ApiError ? e.message : "The settings couldn't be exported.");
    }
  };

  const pickImport = async () => {
    try {
      const r = await call('settings.import');
      if (r) setPreview(r);
    } catch (e) {
      notify.error(e instanceof ApiError ? e.message : "This file couldn't be imported.");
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
      notify.success('Settings imported');
      setPreview(null);
    } catch (e) {
      notify.error(e instanceof ApiError ? e.message : "This file couldn't be imported.");
    } finally {
      setImporting(false);
    }
  };

  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

  return (
    <div className="flex flex-col gap-5">
      <SettingsGroup>
        {info.data ? (
          <dl className="grid grid-cols-[140px_1fr] gap-y-1.5 text-body">
            <dt className="text-muted">Version</dt>
            <dd className="tabular text-fg">{info.data.version}</dd>
            <dt className="text-muted">Edition</dt>
            <dd className="text-fg">{info.data.edition === 'full' ? 'Scrapper' : 'Uniqueizer'}</dd>
            <dt className="text-muted">Platform</dt>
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
              Restart to install {updateState.version ?? ''}
            </Button>
          ) : (
            <Button icon={<RefreshCw />} loading={checking} onClick={() => void check()}>
              Check for updates
            </Button>
          )}
          <span role="status" className="text-body text-muted">
            {update}
          </span>
        </div>
      </SettingsGroup>
      <SettingsGroup
        title="Settings file"
        description="Export settings, filters and presets to JSON (secrets are never included), or import them."
      >
        <div className="flex flex-wrap gap-2">
          <Button icon={<Download />} onClick={() => void exportSettings()}>
            Export settings…
          </Button>
          <Button icon={<Upload />} onClick={() => void pickImport()}>
            Import settings…
          </Button>
        </div>
      </SettingsGroup>
      <SettingsGroup title="Support">
        <div className="flex flex-wrap gap-2">
          <Button icon={<FolderOpen />} onClick={() => void call('app.openLogs')}>
            Open logs folder
          </Button>
          <Button icon={<FileText />} onClick={() => setLicences(true)}>
            Licence notices
          </Button>
        </div>
      </SettingsGroup>

      <Dialog
        open={preview !== null}
        onOpenChange={(o) => !o && setPreview(null)}
        title="Import these settings?"
        description={preview?.path}
        footer={
          <>
            <Button onClick={() => setPreview(null)}>Cancel</Button>
            <Button variant="primary" loading={importing} onClick={() => void applyImport()}>
              Import
            </Button>
          </>
        }
      >
        {preview ? (
          <div className="flex flex-col gap-2 text-body">
            <ul className="list-disc pl-5 text-fg">
              <li>{plural(preview.sections, 'settings section')}</li>
              <li>{plural(preview.presets, 'preset')}</li>
              <li>{plural(preview.filters, 'filter rule')}</li>
            </ul>
            <p className="text-muted">
              Presets with the same name are replaced; filter rules you already have are kept once.
            </p>
          </div>
        ) : null}
      </Dialog>
      <Dialog open={licences} onOpenChange={setLicences} size="notice" title="Licence notices">
        <p className="mb-3 text-body text-muted">
          {PRODUCT_NAME} is built with open-source software:
        </p>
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
