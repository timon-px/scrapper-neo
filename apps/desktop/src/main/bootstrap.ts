import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { defaultSettings, type AppEvents } from '@scrapper/contracts';
import { isValidSelector, parseHtml } from '@scrapper/engine';
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { ulid } from 'ulid';
import { MigrationError, openDatabase, type DbHandle } from './db';
import { PathGuard, registerHandlers } from './ipc/handlers';
import { IpcRouter } from './ipc/router';
import { JobRepository } from './jobs/repository';
import { JobService } from './jobs/service';
import { UtilityEngineHost } from './jobs/utility-host';
import { engineLog, log, redactor, setDebugLogging, setupLogging } from './logger';
import { electronPlatform, safeStorageCipher } from './platform';
import { isAppUrl } from './security';
import { FilterService } from './services/filters';
import { PresetService } from './services/presets';
import { SettingsService } from './services/settings';

const edition = import.meta.env.APP_EDITION === 'uniqueizer' ? 'uniqueizer' : 'full';

export interface AppCore {
  db: DbHandle;
  jobs: JobService;
  settings: SettingsService;
  router: IpcRouter;
  dispose(): void;
}

/** Main → renderer events (PART 8 §2.4), sent to app windows only. */
function broadcast<E extends keyof AppEvents>(event: E, payload: AppEvents[E]): void {
  for (const win of BrowserWindow.getAllWindows()) {
    const wc = win.webContents;
    if (!wc.isDestroyed() && isAppUrl(wc.getURL())) wc.send('event', { type: event, payload });
  }
}

/** PART 8 §1: a failed migration blocks start-up with Open logs / Reset database (backup first). */
function openDatabaseOrBlock(file: string, logsDir: string): DbHandle | undefined {
  for (;;) {
    try {
      return openDatabase(file);
    } catch (e) {
      log.error('Database could not be opened', e);
      const choice = dialog.showMessageBoxSync({
        type: 'error',
        title: 'Scrapper',
        message: "Scrapper couldn't open its database.",
        detail:
          e instanceof MigrationError
            ? `${e.message}\n\nYou can reset the database. The current file is kept as a backup.`
            : 'You can reset the database. The current file is kept as a backup.',
        buttons: ['Open logs', 'Reset database (backup first)', 'Quit'],
        defaultId: 2,
        cancelId: 2,
        noLink: true,
      });
      if (choice === 0) {
        void shell.openPath(logsDir);
        continue;
      }
      if (choice === 1) {
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        for (const suffix of ['', '-wal', '-shm']) {
          if (existsSync(file + suffix))
            renameSync(file + suffix, `${file}.backup-${stamp}${suffix}`);
        }
        continue;
      }
      return undefined;
    }
  }
}

export async function bootstrap(): Promise<AppCore | undefined> {
  const userData = app.getPath('userData');
  const logsDir = join(userData, 'logs');
  mkdirSync(logsDir, { recursive: true });
  setupLogging(logsDir, false);
  log.info(`Scrapper ${app.getVersion()} (${edition}) starting`);

  const db = openDatabaseOrBlock(join(userData, 'scrapper.db'), logsDir);
  if (!db) return undefined;

  const now = () => Date.now();
  const newId = () => ulid();
  const warn = (m: string) => log.warn(m);

  const settings = new SettingsService(db.db, {
    defaults: defaultSettings({
      documentsDir: app.getPath('documents'),
      chromeMajor: process.versions.chrome.split('.')[0] ?? '140',
      pathSep: process.platform === 'win32' ? '\\' : '/',
    }),
    cipher: safeStorageCipher,
    now,
    warn,
    onChange: (s) => {
      setDebugLogging(s.ui.debugLogging);
      broadcast('settings.changed', s);
    },
  });
  setDebugLogging(settings.getStored().ui.debugLogging);
  redactor.setSecrets(settings.secretValues());

  const selectorProbe = parseHtml('');
  const validSelector = (s: string) => isValidSelector(selectorProbe, s);
  const filters = new FilterService(db.db, { now, newId, isValidSelector: validSelector });
  const seeded = filters.seed();
  if (seeded) log.info(`Seeded ${seeded} built-in filter rules`);
  const presets = new PresetService(db.db, { now, newId, warn });
  const repo = new JobRepository(db.db, warn);

  const host = new UtilityEngineHost(join(__dirname, 'engine-host.js'), (m) =>
    log.info(`[engine] ${m}`),
  );
  const tmpRoot = join(userData, 'tmp');
  const platform = electronPlatform(logsDir);
  const jobs = new JobService({
    repo,
    settings,
    filters,
    host,
    emit: broadcast,
    now,
    newId,
    removeTempDir: (jobId) => rm(join(tmpRoot, jobId), { recursive: true, force: true }),
    trash: (p) => shell.trashItem(p),
    pathExists: platform.pathExists,
    engineLog,
    redact: (t) => redactor.redact(t),
  });

  // JOB-5 recovery and history retention, before any new job can start.
  const interrupted = await jobs.recover();
  if (interrupted) log.warn(`Marked ${interrupted} unfinished jobs as interrupted`);
  const pruned = jobs.prune();
  if (pruned) log.info(`Pruned ${pruned} old jobs from history`);
  host.start();

  const router = new IpcRouter({
    edition,
    senders: { isAppFrame: isAppUrl, isCaptureToolbar: () => false },
    onError: (channel, e) => log.error(`IPC ${channel} failed`, e),
  });
  registerHandlers(router, {
    settings,
    filters,
    presets,
    jobs,
    repo,
    platform,
    guard: new PathGuard(repo),
    isValidSelector: validSelector,
    onSecretsChanged: () => redactor.setSecrets(settings.secretValues()),
  });
  const detach = router.attach(ipcMain);

  return {
    db,
    jobs,
    settings,
    router,
    dispose: () => {
      detach();
      host.dispose();
      db.close();
    },
  };
}
