import { readFile, writeFile } from 'node:fs/promises';
import {
  formatProxyString,
  ProxyLocation,
  type AppInfo,
  type CaptureState,
  type StartupError,
} from '@scrapper/contracts';
import {
  checkDirectory,
  isInside,
  normalizeUrl,
  toAppError,
  validateHtmlFiles,
} from '@scrapper/engine';
import type { CaptureController } from '../capture/controller';

/** Loaded on first use (PART 10 §6 start-up): see ./diagnostics. */
const diagnostics = () => import('./diagnostics');
import type { PreviewController } from '../preview/controller';
import { fail } from '../errors';
import { UPDATES_UNAVAILABLE, type UpdateService } from '../updates';
import type { JobService } from '../jobs/service';
import type { JobRepository } from '../jobs/repository';
import type { FilterService } from '../services/filters';
import type { PresetService } from '../services/presets';
import type { SettingsService } from '../services/settings';
import { buildExport, parseImport } from '../services/transfer';
import type { IpcRouter } from './router';

/** Electron-facing operations, injected so the handlers stay testable. */
export interface Platform {
  appInfo(): AppInfo;
  /** Resolves to an error string ('' on success), like `shell.openPath`. */
  openPath(path: string): Promise<string>;
  showItemInFolder(path: string): void;
  openExternal(url: string): Promise<void>;
  pickDirectory(opts: { title?: string; defaultPath?: string }): Promise<string | null>;
  pickHtmlFiles(opts: { defaultPath?: string }): Promise<string[]>;
  pickSaveJson(defaultName: string): Promise<string | null>;
  pickOpenJson(): Promise<string | null>;
  pathExists(path: string): Promise<boolean>;
  /** Opens the logs folder in the file manager. */
  openLogs(): Promise<void>;
  /** Relaunches the app. */
  restart(): void;
  writeClipboard(text: string): void;
}

/** Security model §5: openPath/showItemInFolder only for job outputs and folders picked this session. */
export class PathGuard {
  private readonly picked = new Set<string>();

  constructor(private readonly repo: Pick<JobRepository, 'knownOutputPaths'>) {}

  allow(path: string): void {
    this.picked.add(path);
  }

  isAllowed(path: string): boolean {
    for (const root of this.picked) if (isInside(root, path)) return true;
    const known = this.repo.knownOutputPaths();
    if (known.files.some((f) => isInside(f, path))) return true;
    return known.dirs.some((d) => isInside(d, path));
  }
}

export interface HandlerServices {
  settings: SettingsService;
  filters: FilterService;
  presets: PresetService;
  jobs: JobService;
  repo: JobRepository;
  platform: Platform;
  guard: PathGuard;
  isValidSelector: (selector: string) => boolean;
  /** Called after a secret changes (log redaction). */
  onSecretsChanged?: () => void;
  /** Interactive capture. */
  capture?: Pick<CaptureController, 'focus' | 'state'>;
  /** The offline preview. */
  preview?: Pick<PreviewController, 'open'>;
  /** REL-4 auto-update; absent when the build has no update feed. */
  updates?: Pick<UpdateService, 'check' | 'install'>;
  /** Overrides the proxy-test target (development builds only; E2E has no internet). */
  proxyTestUrl?: string;
  /** Overrides the proxy geolocation service (development builds only). */
  proxyGeoUrl?: string;
  /** ISO time for stored proxy locations (tests). */
  now?: () => Date;
}

/** Runs an engine call and maps an engine error to an app failure. */
async function engineCall<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    const error = toAppError(e);
    return fail(error.code, error.message);
  }
}

const NOT_YET = 'This feature is not available yet.';

export function registerHandlers(router: IpcRouter, s: HandlerServices): IpcRouter {
  /** The file the last import preview read; only that file can be applied. */
  let previewedImport: string | null = null;
  const guardedPath = async (path: string) => {
    if (!s.guard.isAllowed(path)) fail('PERMISSION_DENIED', "Scrapper can't open this location.");
    if (!(await s.platform.pathExists(path)))
      fail('NOT_FOUND', 'This folder was moved or deleted.');
  };

  return (
    router
      // app
      .handle('app.getInfo', () => s.platform.appInfo())
      .handle('app.getStartupError', () => null)
      .handle('app.openLogs', () => s.platform.openLogs())
      .handle('app.restart', () => s.platform.restart())
      .handle('app.resetDatabase', () =>
        fail('UNSUPPORTED', 'The database can only be reset from the start-up error screen.'),
      )
      .handle('app.openPath', async ({ path }) => {
        await guardedPath(path);
        const error = await s.platform.openPath(path);
        if (error) fail('FS_ERROR', "This item couldn't be opened.", { reason: error });
      })
      .handle('app.showItemInFolder', async ({ path }) => {
        await guardedPath(path);
        s.platform.showItemInFolder(path);
      })
      .handle('app.openExternal', async ({ url }) => {
        let parsed: URL;
        try {
          parsed = new URL(url);
        } catch {
          fail('VALIDATION_ERROR', 'This is not a valid web address.');
        }
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          fail('VALIDATION_ERROR', 'Only http and https links can be opened.');
        }
        await s.platform.openExternal(parsed.href);
      })
      // dialogs
      .handle('dialog.pickDirectory', async (input) => {
        const path = await s.platform.pickDirectory(input ?? {});
        if (!path) return null;
        s.guard.allow(path);
        return { path };
      })
      .handle('dialog.pickHtmlFiles', async (input) => ({
        paths: await s.platform.pickHtmlFiles(input ?? {}),
      }))
      // validation
      .handle('validate.url', ({ url }) => {
        const r = normalizeUrl(url);
        if (!r.ok)
          fail('VALIDATION_ERROR', r.message, { issues: [{ path: ['url'], message: r.detail }] });
        return { normalized: r.normalized, host: r.host };
      })
      .handle('validate.directory', ({ path }) => checkDirectory(path))
      .handle('validate.htmlFiles', async ({ paths }) => ({
        results: (await validateHtmlFiles(paths)).map(({ realPath: _r, ...rest }) => rest),
      }))
      // settings
      .handle('settings.get', () => s.settings.get())
      .handle('settings.update', ({ section, patch }) => {
        const next = s.settings.update(section, patch);
        if (section === 'general') s.jobs.settingsChanged();
        return next;
      })
      .handle('settings.setSecret', ({ key, value }) => {
        s.settings.setSecret(key, value);
        s.onSecretsChanged?.();
      })
      .handle('settings.reset', ({ section }) => s.settings.reset(section))
      .handle('settings.export', async () => {
        const path = await s.platform.pickSaveJson('scrapper-settings.json');
        if (!path) return null;
        const data = buildExport(s.settings, s.filters, s.presets);
        await writeFile(path, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
        return { path };
      })
      .handle('settings.import', async (input) => {
        const apply = input?.path;
        if (apply && apply !== previewedImport) {
          fail('VALIDATION_ERROR', 'Choose the file to import again.');
        }
        const path = apply ?? (await s.platform.pickOpenJson());
        if (!path) return null;
        let text: string;
        try {
          text = await readFile(path, 'utf8');
        } catch {
          fail('FS_ERROR', "This file couldn't be read.");
        }
        const data = parseImport(text);
        const sections = Object.keys(data.settings).length;
        if (!apply) {
          previewedImport = path;
          return {
            path,
            presets: data.presets.length,
            filters: data.filters.custom.length + data.filters.disabledBuiltins.length,
            sections,
            applied: false,
          };
        }
        previewedImport = null;
        s.settings.importSections(data.settings);
        const filters = s.filters.importRules(data.filters);
        const presets = s.presets.importPresets(data.presets);
        if (sections) s.jobs.settingsChanged();
        s.onSecretsChanged?.();
        return { path, presets, filters, sections, applied: true };
      })
      // proxies (saved in the network section; passwords encrypted in main)
      .handle('proxies.create', (input) => {
        const proxy = s.settings.createProxy(input);
        s.onSecretsChanged?.();
        return proxy;
      })
      .handle('proxies.import', ({ proxies }) => {
        const created = s.settings.createProxies(proxies);
        s.onSecretsChanged?.();
        return { created };
      })
      .handle('proxies.update', ({ id, ...patch }) => {
        const proxy = s.settings.updateProxy(id, patch);
        s.onSecretsChanged?.();
        return proxy;
      })
      .handle('proxies.delete', ({ id }) => {
        s.settings.deleteProxy(id);
        s.onSecretsChanged?.();
      })
      .handle('proxies.deleteMany', ({ ids }) => {
        const deleted = s.settings.deleteProxies(ids);
        s.onSecretsChanged?.();
        return { deleted };
      })
      .handle('proxies.copy', (input) => {
        const { proxy } = s.settings.proxyTestSettings(input);
        s.platform.writeClipboard(formatProxyString(proxy));
        return { withPassword: Boolean(proxy.password) };
      })
      .handle('proxies.test', async (input) => {
        const settings = s.settings.proxyTestSettings(input);
        const { testProxy, lookupProxyGeo } = await diagnostics();
        const result = await engineCall(() =>
          testProxy(settings, { ...(s.proxyTestUrl ? { url: s.proxyTestUrl } : {}) }),
        );
        // Best effort: a connected proxy whose location can't be read still passes the test.
        const geo = await lookupProxyGeo(settings, {
          ...(s.proxyGeoUrl ? { url: s.proxyGeoUrl } : {}),
        });
        const parsed = geo
          ? ProxyLocation.safeParse({ ...geo, checkedAt: (s.now?.() ?? new Date()).toISOString() })
          : null;
        if (!parsed?.success) return result;
        const location = parsed.data;
        if (input.id && !input.draft) s.settings.setProxyLocation(input.id, location);
        return { ...result, location };
      })
      .handle('settings.testTextRewrite', async () => {
        const config = s.settings.textRewriteConfig({ ignoreEnabled: true });
        if (!config) fail('VALIDATION_ERROR', 'Enter the endpoint first.');
        const { testTextRewrite, TEXT_REWRITE_SAMPLES } = await diagnostics();
        const { texts } = await engineCall(() =>
          testTextRewrite(config, s.settings.defaultNetSettings()),
        );
        return { samples: [...TEXT_REWRITE_SAMPLES], texts };
      })
      // filters
      .handle('filters.list', (input) => s.filters.list(input?.list))
      .handle('filters.create', (input) =>
        s.filters.create({
          list: input.list,
          value: input.value,
          ...(input.note !== undefined ? { note: input.note } : {}),
        }),
      )
      .handle('filters.update', (input) =>
        s.filters.update({
          id: input.id,
          ...(input.value !== undefined ? { value: input.value } : {}),
          ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
          ...(input.note !== undefined ? { note: input.note } : {}),
        }),
      )
      .handle('filters.delete', ({ id }) => s.filters.delete(id))
      .handle('filters.resetDefaults', (input) => s.filters.resetDefaults(input?.list))
      // presets
      .handle('presets.list', ({ type }) => s.presets.list(type))
      .handle('presets.create', (input) =>
        s.presets.create({
          type: input.type,
          name: input.name,
          options: input.options,
          ...(input.isStart !== undefined ? { isStart: input.isStart } : {}),
        }),
      )
      .handle('presets.update', (input) =>
        s.presets.update({
          id: input.id,
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.options !== undefined ? { options: input.options } : {}),
          ...(input.isStart !== undefined ? { isStart: input.isStart } : {}),
        }),
      )
      .handle('presets.delete', ({ id }) => s.presets.delete(id))
      // jobs
      .handle('jobs.createScrape', async (input) => ({ job: await s.jobs.createScrape(input) }))
      .handle('jobs.createUniqueize', async (input) => ({
        job: await s.jobs.createUniqueize(input),
      }))
      .handle('jobs.cancel', ({ id }) => ({ job: s.jobs.cancel(id) }))
      .handle('jobs.get', ({ id }) => s.jobs.get(id))
      .handle('jobs.list', (input) => s.jobs.list(stripUndefined(input ?? {})))
      .handle('jobs.assets', ({ id, ...query }) => s.jobs.assets(id, stripUndefined(query)))
      .handle('jobs.logs', ({ id, afterId, limit }) => s.jobs.logs(id, afterId, limit))
      .handle('jobs.rerun', async ({ id }) => ({ job: await s.jobs.rerun(id) }))
      .handle('jobs.uniqueizeOutput', ({ id }) => s.jobs.uniqueizeOutput(id))
      .handle('jobs.delete', ({ ids, deleteFiles }) => s.jobs.delete(ids, deleteFiles))
      .handle('jobs.focusCapture', ({ id }) =>
        s.capture ? s.capture.focus(id) : fail('UNSUPPORTED', NOT_YET),
      )
      .handle('jobs.captureState', ({ id }): CaptureState | null =>
        s.capture ? s.capture.state(id) : null,
      )
      .handle('jobs.retryFailedAssets', async ({ id }) => ({
        job: await s.jobs.retryFailedAssets(id),
      }))
      .handle('preview.open', ({ jobId, ordinal }) =>
        s.preview ? s.preview.open(jobId, ordinal) : fail('UNSUPPORTED', NOT_YET),
      )
      .handle('updates.check', () =>
        s.updates ? s.updates.check() : fail('UNSUPPORTED', UPDATES_UNAVAILABLE),
      )
      .handle('updates.install', () =>
        s.updates ? s.updates.install() : fail('UNSUPPORTED', UPDATES_UNAVAILABLE),
      )
  );
}

/** Capture toolbar channels (PART 8 §2.3); the router has already checked the sender. */
export function registerCaptureHandlers(
  router: IpcRouter,
  capture: Pick<CaptureController, 'forToolbar' | 'finish' | 'discard'>,
): IpcRouter {
  const win = (event: { sender: { id: number } }) => capture.forToolbar(event.sender.id);
  return router
    .handleCapture('capture.navigate', ({ url }, e) => {
      const target = normalizeUrl(url);
      if (!target.ok) {
        fail('VALIDATION_ERROR', target.message, {
          issues: [{ path: ['url'], message: target.detail }],
        });
      }
      win(e).navigate(target.normalized);
    })
    .handleCapture('capture.back', (_i, e) => win(e).back())
    .handleCapture('capture.forward', (_i, e) => win(e).forward())
    .handleCapture('capture.reload', (_i, e) => win(e).reload())
    .handleCapture('capture.stop', (_i, e) => win(e).stop())
    .handleCapture('capture.snapshot', (_i, e) => win(e).session.snapshot())
    .handleCapture('capture.removeSnapshot', ({ index }, e) => ({
      snapshots: win(e).session.remove(index),
    }))
    .handleCapture('capture.finish', (_i, e) => capture.finish(win(e).session.jobId))
    .handleCapture('capture.discard', (_i, e) => capture.discard(win(e).session.jobId))
    .handleCapture('capture.getState', (_i, e) => win(e).session.state())
    .handleCapture('capture.setOverlay', ({ open }, e) => win(e).setOverlay(open));
}

/** Preview toolbar channels (PRV); the router has already checked the sender. */
export function registerPreviewHandlers(
  router: IpcRouter,
  preview: Pick<
    PreviewController,
    'state' | 'forToolbar' | 'openInBrowser' | 'reveal' | 'copyBlocked'
  >,
): IpcRouter {
  return router
    .handlePreview('preview.getState', (_i, e) => preview.state(e.sender.id))
    .handlePreview('preview.showPage', ({ ordinal }, e) =>
      preview.forToolbar(e.sender.id).show(ordinal),
    )
    .handlePreview('preview.openInBrowser', (_i, e) => preview.openInBrowser(e.sender.id))
    .handlePreview('preview.reveal', (_i, e) => preview.reveal(e.sender.id))
    .handlePreview('preview.copyBlocked', (_i, e) => preview.copyBlocked(e.sender.id))
    .handlePreview('preview.setOverlay', ({ open }, e) =>
      preview.forToolbar(e.sender.id).setOverlay(open),
    );
}

/** Drops keys whose value is `undefined` (exactOptionalPropertyTypes). */
function stripUndefined<T extends object>(o: T): { [K in keyof T]: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as never;
}

export interface FatalServices {
  error: StartupError;
  platform: Pick<Platform, 'appInfo' | 'openLogs' | 'restart'>;
  /** Moves the database aside as a backup, then relaunches. */
  resetDatabase?: () => Promise<void> | void;
}

/**
 * PART 9 §6.9: when start-up fails, only the error screen's channels exist;
 * every other channel answers UNSUPPORTED through the router.
 */
export function registerFatalHandlers(router: IpcRouter, s: FatalServices): IpcRouter {
  return router
    .handle('app.getInfo', () => s.platform.appInfo())
    .handle('app.getStartupError', () => s.error)
    .handle('app.openLogs', () => s.platform.openLogs())
    .handle('app.restart', () => s.platform.restart())
    .handle('app.resetDatabase', async () => {
      if (!s.resetDatabase) fail('UNSUPPORTED', 'The database is not the cause of this error.');
      await s.resetDatabase();
    });
}
