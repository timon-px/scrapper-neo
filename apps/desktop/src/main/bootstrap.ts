import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  defaultSettings,
  type AppEvents,
  type JobDTO,
  type ScrapeInput,
  type StartupError,
} from '@scrapper/contracts';
import { isValidSelectorText } from '@scrapper/engine';
import { app, BrowserWindow, clipboard, ipcMain, nativeTheme, Notification, shell } from 'electron';
import { ulid } from 'ulid';
import { AfterJob } from './after-job';
import { CaptureController } from './capture/controller';
import { createCaptureWindow } from './capture/window';
import { MigrationError, openDatabase, type DbHandle } from './db';
import { applyLanguage, onLanguageChanged, t } from './i18n';
import {
  PathGuard,
  registerCaptureHandlers,
  registerFatalHandlers,
  registerHandlers,
  registerPreviewHandlers,
} from './ipc/handlers';
import { IpcRouter, type IpcMainLike } from './ipc/router';
import { JobRepository } from './jobs/repository';
import { JobService } from './jobs/service';
import { UtilityEngineHost } from './jobs/utility-host';
import { engineLog, log, redactor, setDebugLogging, setupLogging } from './logger';
import { electronPlatform, safeStorageCipher } from './platform';
import { PreviewController } from './preview/controller';
import {
  extractForPreview,
  findSiteIndex,
  removePreviewDir,
  removeStalePreviewDirs,
} from './preview/sites';
import { createPreviewWindow } from './preview/window';
import { installAppMenu } from './menu';
import { isAppUrl } from './security';
import { FilterService } from './services/filters';
import { PresetService } from './services/presets';
import { SettingsService } from './services/settings';
import { UpdateService, type Updater } from './updates';
import { fromMain } from './paths';

const ENGINE_WARMUP_MS = 3000;

export interface AppCore {
  router: IpcRouter;
  /** Set when start-up failed; the window then shows the blocking error screen. */
  startupError: StartupError | null;
  /** Absent in fatal mode. */
  settings?: SettingsService;
  jobs?: JobService;
  dispose(): void;
}

/** Main → renderer events (PART 8 §2.4), sent to app windows only. */
function broadcast<E extends keyof AppEvents>(event: E, payload: AppEvents[E]): void {
  for (const win of BrowserWindow.getAllWindows()) {
    const wc = win.webContents;
    if (!wc.isDestroyed() && isAppUrl(wc.getURL())) wc.send('event', { type: event, payload });
  }
}

/**
 * REL-4: electron-updater, only in packaged builds whose electron-builder config had a publish
 * feed (it writes app-update.yml next to the app).
 */
async function loadUpdater(): Promise<Updater | null> {
  if (!app.isPackaged || !existsSync(join(process.resourcesPath, 'app-update.yml'))) return null;
  // electron-updater is CommonJS with a lazy `autoUpdater` getter: read it from module.exports.
  const mod = await import('electron-updater');
  const autoUpdater = (mod.default ?? mod).autoUpdater;
  if (!autoUpdater) throw new Error('electron-updater did not provide autoUpdater');
  // A failed check (offline, no published release yet) is an expected state, reported to the UI
  // and logged once as a warning by UpdateService: electron-updater's own copy is not an error.
  autoUpdater.logger = {
    info: (...a: unknown[]) => log.info(...a),
    warn: (...a: unknown[]) => log.warn(...a),
    error: (...a: unknown[]) => log.warn(...a),
    debug: (...a: unknown[]) => log.debug(...a),
  };
  // Releases ship full NSIS installers, never the web installer.
  if ('disableWebInstaller' in autoUpdater) autoUpdater.disableWebInstaller = true;
  return autoUpdater as unknown as Updater;
}

/** Moves the database (and its WAL files) aside as a timestamped backup. */
function backupDatabase(file: string): void {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  for (const suffix of ['', '-wal', '-shm']) {
    if (existsSync(file + suffix)) renameSync(file + suffix, `${file}.backup-${stamp}${suffix}`);
  }
}

function newRouter(
  isCaptureToolbar: (id: number) => boolean = () => false,
  isPreviewToolbar: (id: number) => boolean = () => false,
): IpcRouter {
  return new IpcRouter({
    senders: { isAppFrame: isAppUrl, isCaptureToolbar, isPreviewToolbar },
    onError: (channel, e) => log.error(`IPC ${channel} failed`, e),
  });
}

/**
 * PART 8 §1 / PART 9 §6.9: a database that cannot be opened or migrated blocks start-up.
 * The window shows the error screen (Open logs, Copy details, Reset database, Restart).
 */
function fatalCore(file: string, logsDir: string, e: unknown, ipc: IpcMainLike): AppCore {
  const error: StartupError = {
    kind: 'database',
    title: t('startup.database.title'),
    message: t('startup.database.message'),
    details:
      e instanceof Error
        ? `${e.name}: ${e.message}${
            e instanceof MigrationError
              ? ''
              : `
${e.stack ?? ''}`
          }`
        : String(e),
  };
  const platform = electronPlatform(logsDir);
  const router = registerFatalHandlers(newRouter(), {
    error,
    platform,
    resetDatabase: () => {
      backupDatabase(file);
      log.warn('Database moved aside as a backup after a start-up failure');
      platform.restart();
    },
  });
  const detach = router.attach(ipc);
  return { router, startupError: error, dispose: detach };
}

/** `ipc` receives the invoke handlers: Electron's ipcMain, or the start-up IpcGate. */
export async function bootstrap(ipc: IpcMainLike = ipcMain): Promise<AppCore> {
  const userData = app.getPath('userData');
  const logsDir = join(userData, 'logs');
  mkdirSync(logsDir, { recursive: true });
  setupLogging(logsDir, false);
  log.info(`${app.getName()} ${app.getVersion()} starting`);
  // The OS language first, so even the database error screen is translated; then the setting.
  const systemLanguages = () => app.getPreferredSystemLanguages();
  onLanguageChanged(() => installAppMenu());
  await applyLanguage('system', systemLanguages());

  const dbFile = join(userData, 'scrapper.db');
  let db: DbHandle;
  try {
    db = openDatabase(dbFile);
  } catch (e) {
    log.error('Database could not be opened', e);
    return fatalCore(dbFile, logsDir, e, ipc);
  }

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
      void applyLanguage(s.general.language, systemLanguages());
      nativeTheme.themeSource = s.general.theme;
      broadcast('settings.changed', s);
    },
  });
  setDebugLogging(settings.getStored().ui.debugLogging);
  await applyLanguage(settings.getStored().general.language, systemLanguages());
  nativeTheme.themeSource = settings.getStored().general.theme;
  redactor.setSecrets(settings.secretValues());

  const validSelector = isValidSelectorText;
  const filters = new FilterService(db.db, { now, newId, isValidSelector: validSelector });
  const seeded = filters.seed();
  if (seeded) log.info(`Seeded ${seeded} built-in filter rules`);
  const presets = new PresetService(db.db, { now, newId, warn });
  // 2.0.5: the options of "Capture defaults" / "Uniqueize defaults" move into presets.
  presets.adoptLegacyDefaults();
  settings.adoptCollisionChoice(() => {
    const list = presets.list('uniqueize');
    const start = list.find((p) => p.isStart) ?? list[0];
    return (
      (start?.options as { onCollision?: 'overwrite' | 'suffix' } | undefined)?.onCollision ??
      'overwrite'
    );
  });
  const repo = new JobRepository(db.db, warn);

  const host = new UtilityEngineHost(fromMain('engine-host.js'), (m) => log.info(`[engine] ${m}`));
  const tmpRoot = join(userData, 'tmp');
  const platform = electronPlatform(logsDir);
  const showJob = (id: string) => {
    const [win] = BrowserWindow.getAllWindows();
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    broadcast('app.openJob', { id });
  };
  const afterJob = new AfterJob({
    afterJob: () => settings.getStored().general.afterJob,
    isFocused: () => BrowserWindow.getFocusedWindow() !== null,
    notify: ({ title, body, onClick }) => {
      if (!Notification.isSupported()) return;
      const n = new Notification({ title, body });
      n.on('click', onClick);
      n.show();
    },
    openFolder: (path, reveal) => {
      if (reveal) return shell.showItemInFolder(path);
      void shell
        .openPath(path)
        .then((e) => e && log.warn(`Opening the output folder failed: ${e}`));
    },
    outputs: (id) => jobs.get(id).outputs,
    showJob,
  });
  const emit = <E extends keyof AppEvents>(event: E, payload: AppEvents[E]) => {
    broadcast(event, payload);
    if (event === 'job.updated') afterJob.onJobUpdated(payload as JobDTO);
  };
  // CAP: interactive capture windows.
  const capture = new CaptureController({
    createWindow: (job, hooks) => {
      const net = settings.engineNetSettings((job.input as ScrapeInput).proxyId);
      const { proxy } = net;
      return createCaptureWindow({
        job,
        computedStyles: (job.input as ScrapeInput).options.computedStyles,
        maxDocumentBytes: net.maxDocumentBytes,
        userAgent: net.userAgent,
        proxy:
          proxy.enabled && proxy.host
            ? {
                protocol: proxy.protocol,
                host: proxy.host,
                port: proxy.port,
                ...(proxy.username ? { username: proxy.username } : {}),
                ...(proxy.password ? { password: proxy.password } : {}),
              }
            : null,
        tmpDir: join(tmpRoot, job.id),
        ...hooks,
        log: { warn: (m, e) => log.warn(m, e) },
      });
    },
    submit: (id, documents) => jobs.submitCapture(id, documents),
    cancel: (id) => void jobs.cancel(id),
    broadcast: (state) => broadcast('capture.state', state),
    onFinished: showJob,
    log: (m, e) => log.error(m, e),
  });
  app.on('before-quit', () => {
    capture.closeAll();
    preview.closeAll();
  });

  const jobs = new JobService({
    repo,
    settings,
    filters,
    host,
    emit,
    now,
    newId,
    removeTempDir: (jobId) => rm(join(tmpRoot, jobId), { recursive: true, force: true }),
    trash: (p) => shell.trashItem(p),
    pathExists: platform.pathExists,
    engineLog,
    redact: (t) => redactor.redact(t),
    ...(capture ? { capture } : {}),
  });

  // JOB-5 recovery and history retention, before any new job can start.
  const interrupted = await jobs.recover();
  if (interrupted) log.warn(`Marked ${interrupted} unfinished jobs as interrupted`);
  const pruned = jobs.prune();
  if (pruned) log.info(`Pruned ${pruned} old jobs from history`);
  // Warm the engine process up once the window is on screen, not during start-up (PART 10 §6).
  const engineWarmUp = setTimeout(() => host.start(), ENGINE_WARMUP_MS);

  // PRV: offline preview windows.
  const preview = new PreviewController({
    get: (id) => jobs.get(id),
    exists: platform.pathExists,
    createWindow: createPreviewWindow,
    openPath: async (p) => {
      const error = await shell.openPath(p);
      if (error) log.warn(`Opening the page failed: ${error}`);
    },
    showItemInFolder: (p) => shell.showItemInFolder(p),
    copyText: (t) => clipboard.writeText(t),
    findIndex: findSiteIndex,
    extractZip: (zip) => extractForPreview(zip, app.getPath('temp')),
    removeExtracted: (dir) => removePreviewDir(dirname(dir)),
  });
  // Previews of archives unpack to the temp folder; clear what a crash left there.
  void removeStalePreviewDirs(app.getPath('temp')).then((n) => {
    if (n) log.info(`Removed ${n} leftover preview folder(s)`);
  });

  const updates = new UpdateService({
    updater: await loadUpdater().catch((e: unknown) => {
      log.warn('Auto-update is unavailable', e);
      return null;
    }),
    emit: (state) => broadcast('updates.state', state),
    log: (level, message) => log[level](message),
    beforeInstall: () => {
      capture.closeAll();
      preview.closeAll();
    },
  });
  updates.start();

  const router = newRouter(
    (id) => capture.isToolbar(id),
    (id) => preview.isToolbar(id),
  );
  if (capture) registerCaptureHandlers(router, capture);
  if (preview) registerPreviewHandlers(router, preview);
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
    ...(capture ? { capture } : {}),
    ...(preview ? { preview } : {}),
    ...(updates.enabled ? { updates } : {}),
    // Development builds only: lets E2E point the proxy test at a local fixture.
    ...(!app.isPackaged && process.env.SCRAPPER_PROXY_TEST_URL
      ? { proxyTestUrl: process.env.SCRAPPER_PROXY_TEST_URL }
      : {}),
    ...(!app.isPackaged && process.env.SCRAPPER_PROXY_GEO_URL
      ? { proxyGeoUrl: process.env.SCRAPPER_PROXY_GEO_URL }
      : {}),
  });
  const detach = router.attach(ipc);

  return {
    jobs,
    settings,
    router,
    startupError: null,
    dispose: () => {
      updates.stop();
      clearTimeout(engineWarmUp);
      detach();
      host.dispose();
      jobs.dispose();
      db.close();
    },
  };
}
