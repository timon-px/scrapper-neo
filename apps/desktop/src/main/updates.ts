import { message } from '@scrapper/contracts';
import type { UpdateState } from '@scrapper/contracts';
import { AppFailure, fail } from './errors';

/** REL-4: checks at start-up and every 6 h. */
export const UPDATE_INTERVAL_MS = 6 * 60 * 60 * 1000;
export const UPDATES_UNAVAILABLE = message('errors.updatesUnavailable');
export const NOTHING_TO_INSTALL = message('errors.nothingToInstall');

interface UpdateInfoLike {
  version: string;
}

/** The part of electron-updater's `AppUpdater` the service uses (injectable for tests). */
export interface Updater {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  on(event: 'checking-for-update' | 'update-not-available', listener: () => void): unknown;
  on(
    event: 'update-available' | 'update-downloaded',
    listener: (info: UpdateInfoLike) => void,
  ): unknown;
  on(event: 'download-progress', listener: (p: { percent: number }) => void): unknown;
  on(event: 'error', listener: (e: Error) => void): unknown;
  checkForUpdates(): Promise<{ isUpdateAvailable?: boolean; updateInfo: UpdateInfoLike } | null>;
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
}

export interface UpdateServiceOptions {
  /** null when updates are not available (development or no feed in the build). */
  updater: Updater | null;
  emit: (state: UpdateState) => void;
  log?: (level: 'info' | 'warn', message: string) => void;
  intervalMs?: number;
  /** Runs before the app quits to install (closes windows, stops jobs). */
  beforeInstall?: () => void;
}

/**
 * REL-4 auto-update: background check and download through electron-updater; the renderer shows
 * a sidebar dot while an update is available and "Update ready — Restart to install" when it is
 * downloaded.
 */
export class UpdateService {
  private current: UpdateState = { status: 'idle' };
  private timer: ReturnType<typeof setInterval> | undefined;
  private inflight: Promise<{ available: boolean; version?: string }> | null = null;

  constructor(private readonly opts: UpdateServiceOptions) {
    const u = opts.updater;
    if (!u) return;
    u.autoDownload = true;
    u.autoInstallOnAppQuit = true;
    u.on('checking-for-update', () => {
      // A finished download stays ready; a new check does not hide it.
      if (this.current.status !== 'ready' && this.current.status !== 'downloading')
        this.set({ status: 'checking' });
    });
    u.on('update-not-available', () => {
      if (this.current.status === 'checking') this.set({ status: 'idle' });
    });
    u.on('update-available', (info) => this.set({ status: 'available', version: info.version }));
    u.on('download-progress', (p) =>
      this.set({
        status: 'downloading',
        ...(this.current.version ? { version: this.current.version } : {}),
        progress: Math.max(0, Math.min(1, p.percent / 100)),
      }),
    );
    u.on('update-downloaded', (info) => this.set({ status: 'ready', version: info.version }));
    u.on('error', (e) => {
      this.opts.log?.('warn', `Update check failed: ${e.message}`);
      if (this.current.status !== 'ready') this.set({ status: 'error' });
    });
  }

  get enabled(): boolean {
    return this.opts.updater !== null;
  }

  get state(): UpdateState {
    return this.current;
  }

  /** Checks now and then every 6 h. Background checks never throw. */
  start(): void {
    if (!this.opts.updater || this.timer) return;
    const quiet = () => void this.check().catch(() => undefined);
    quiet();
    this.timer = setInterval(quiet, this.opts.intervalMs ?? UPDATE_INTERVAL_MS);
    this.timer.unref?.();
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /** `updates.check`: concurrent calls share one request. */
  check(): Promise<{ available: boolean; version?: string }> {
    const u = this.opts.updater;
    if (!u) fail('UNSUPPORTED', UPDATES_UNAVAILABLE);
    this.inflight ??= (async () => {
      try {
        const r = await u.checkForUpdates();
        const available = Boolean(r?.isUpdateAvailable ?? false);
        return available && r ? { available, version: r.updateInfo.version } : { available };
      } catch (e) {
        if (e instanceof AppFailure) throw e;
        const text = e instanceof Error ? e.message : String(e);
        fail('NETWORK_ERROR', message('errors.updateCheckFailed', { reason: text }));
      } finally {
        this.inflight = null;
      }
    })();
    return this.inflight;
  }

  /** `updates.install`: restarts into the downloaded version. */
  install(): void {
    const u = this.opts.updater;
    if (!u) fail('UNSUPPORTED', UPDATES_UNAVAILABLE);
    if (this.current.status !== 'ready') fail('CONFLICT', NOTHING_TO_INSTALL);
    this.opts.log?.('info', `Installing version ${this.current.version ?? '?'}`);
    this.opts.beforeInstall?.();
    // Silent install on Windows (no wizard), then run the new version.
    u.quitAndInstall(true, true);
  }

  private set(state: UpdateState): void {
    this.current = state;
    this.opts.emit(state);
  }
}
