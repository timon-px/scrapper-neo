// The entry file stays small: it imports only Electron and light helpers, so `ready` fires early.
// The window is created at once while the app core (database, services, IPC) loads in parallel;
// renderer requests wait at the IPC gate until the core is attached (PART 10 §6 start-up).
import { app, BrowserWindow, ipcMain } from 'electron';
import type { AppCore } from './bootstrap';
import { INVOKE_CHANNELS } from './ipc/channels';
import { IpcGate } from './ipc/gate';
import { log } from './logger';
import { installAppMenu } from './menu';
import { setMainDir } from './paths';
import { installContentSecurityPolicy } from './security';
import { createMainWindow } from './windows';

/** Milliseconds since the process was created. */
const sinceStart = () => Math.round(Date.now() - (process.getCreationTime() ?? Date.now()));

setMainDir(__dirname);

let core: AppCore | undefined;

function openMainWindow(ready: Promise<AppCore | undefined>): BrowserWindow {
  return createMainWindow({
    // Remembered bounds are applied before the window is first shown.
    bounds: ready.then((c) => c?.settings?.get().ui.windowBounds),
    onBoundsChange: (windowBounds) => {
      try {
        core?.settings?.update('ui', { windowBounds });
      } catch {
        // Bounds are a convenience; never block closing on them.
      }
    },
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows();
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  void app.whenReady().then(async () => {
    const ready = sinceStart();
    installContentSecurityPolicy();
    installAppMenu();
    const gate = new IpcGate(ipcMain, INVOKE_CHANNELS);
    let coreReady = 0;
    const started = import('./bootstrap')
      .then(({ bootstrap }) => bootstrap(gate))
      .then((c) => {
        core = c;
        coreReady = sinceStart();
        return c;
      });
    const win = openMainWindow(started.catch(() => undefined));
    win.once('show', () =>
      log.info(
        `Start-up: app ready ${ready} ms, core ${coreReady} ms, window shown ${sinceStart()} ms`,
      ),
    );
    try {
      await started;
    } catch (e) {
      log.error('Start-up failed', e);
      app.exit(1);
      return;
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) openMainWindow(Promise.resolve(core));
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('will-quit', () => {
    core?.dispose();
    core = undefined;
  });
}
