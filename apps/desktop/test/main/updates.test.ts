import type { UpdateState } from '@scrapper/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppFailure } from '../../src/main/errors';
import { UPDATE_INTERVAL_MS, UpdateService, type Updater } from '../../src/main/updates';

/** A scripted electron-updater. */
class FakeUpdater implements Updater {
  autoDownload = false;
  autoInstallOnAppQuit = false;
  checks = 0;
  installed: unknown[] = [];
  next: () => Promise<Awaited<ReturnType<Updater['checkForUpdates']>>> = async () => null;
  private listeners = new Map<string, Array<(a?: unknown) => void>>();
  on(event: string, listener: (arg: never) => void) {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener as never]);
    return this;
  }
  fire(event: string, arg?: unknown) {
    for (const l of this.listeners.get(event) ?? []) l(arg);
  }
  checkForUpdates() {
    this.checks++;
    return this.next();
  }
  quitAndInstall(...args: unknown[]) {
    this.installed.push(args);
  }
}

async function failure(run: () => unknown): Promise<AppFailure> {
  try {
    await run();
  } catch (e) {
    if (e instanceof AppFailure) return e;
    throw e;
  }
  throw new Error('expected a failure');
}

afterEach(() => vi.useRealTimers());

describe('UpdateService (REL-4)', () => {
  it('is UNSUPPORTED without an updater (development builds, no feed)', async () => {
    const s = new UpdateService({ updater: null, emit: () => undefined });
    expect(s.enabled).toBe(false);
    s.start();
    expect(await failure(() => s.check())).toMatchObject({
      code: 'UNSUPPORTED',
      message: 'Updates are only available in installed release builds.',
    });
    expect((await failure(() => s.install())).code).toBe('UNSUPPORTED');
  });

  it('downloads in the background and reports each state to the renderer', () => {
    const u = new FakeUpdater();
    const states: UpdateState[] = [];
    const s = new UpdateService({ updater: u, emit: (st) => states.push(st) });
    expect(u.autoDownload).toBe(true);
    expect(u.autoInstallOnAppQuit).toBe(true);
    u.fire('checking-for-update');
    u.fire('update-available', { version: '2.0.1' });
    u.fire('download-progress', { percent: 50 });
    u.fire('download-progress', { percent: 120 });
    u.fire('update-downloaded', { version: '2.0.1' });
    // A later check keeps the downloaded update ready.
    u.fire('checking-for-update');
    u.fire('error', new Error('offline'));
    expect(states).toEqual([
      { status: 'checking' },
      { status: 'available', version: '2.0.1' },
      { status: 'downloading', version: '2.0.1', progress: 0.5 },
      { status: 'downloading', version: '2.0.1', progress: 1 },
      { status: 'ready', version: '2.0.1' },
    ]);
    expect(s.state).toEqual({ status: 'ready', version: '2.0.1' });
  });

  it('goes back to idle when nothing is available and to error on failures', () => {
    const u = new FakeUpdater();
    const states: UpdateState[] = [];
    const log = vi.fn();
    new UpdateService({ updater: u, emit: (st) => states.push(st), log });
    u.fire('checking-for-update');
    u.fire('update-not-available');
    u.fire('checking-for-update');
    u.fire('error', new Error('getaddrinfo ENOTFOUND'));
    expect(states.map((st) => st.status)).toEqual(['checking', 'idle', 'checking', 'error']);
    expect(log).toHaveBeenCalledWith('warn', 'Update check failed: getaddrinfo ENOTFOUND');
  });

  it('checks at start-up and every 6 hours, quietly', async () => {
    vi.useFakeTimers();
    const u = new FakeUpdater();
    u.next = async () => {
      throw new Error('offline');
    };
    const s = new UpdateService({ updater: u, emit: () => undefined });
    s.start();
    s.start();
    expect(u.checks).toBe(1);
    await vi.advanceTimersByTimeAsync(UPDATE_INTERVAL_MS);
    expect(u.checks).toBe(2);
    s.stop();
    await vi.advanceTimersByTimeAsync(UPDATE_INTERVAL_MS);
    expect(u.checks).toBe(2);
  });

  it('updates.check answers availability, shares one request and maps errors', async () => {
    const u = new FakeUpdater();
    const s = new UpdateService({ updater: u, emit: () => undefined });
    u.next = async () => ({ isUpdateAvailable: true, updateInfo: { version: '2.1.0' } });
    const [a, b] = await Promise.all([s.check(), s.check()]);
    expect(a).toEqual({ available: true, version: '2.1.0' });
    expect(b).toBe(a);
    expect(u.checks).toBe(1);
    u.next = async () => ({ isUpdateAvailable: false, updateInfo: { version: '2.0.0' } });
    expect(await s.check()).toEqual({ available: false });
    u.next = async () => null;
    expect(await s.check()).toEqual({ available: false });
    u.next = async () => {
      throw new Error('HttpError: 404');
    };
    expect(await failure(() => s.check())).toMatchObject({
      code: 'NETWORK_ERROR',
      message: "Couldn't check for updates: HttpError: 404",
    });
  });

  it('installs only a downloaded update, silently, after closing windows', async () => {
    const u = new FakeUpdater();
    const order: string[] = [];
    const s = new UpdateService({
      updater: u,
      emit: () => undefined,
      beforeInstall: () => order.push('close'),
    });
    expect(await failure(() => s.install())).toMatchObject({
      code: 'CONFLICT',
      message: 'No update has been downloaded yet.',
    });
    u.fire('update-downloaded', { version: '2.0.1' });
    s.install();
    expect(order).toEqual(['close']);
    expect(u.installed).toEqual([[true, true]]);
  });
});
