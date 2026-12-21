import { app, BrowserWindow } from 'electron';
import { bootstrap, type AppCore } from './bootstrap';
import { installContentSecurityPolicy } from './security';
import { createMainWindow } from './windows';

let core: AppCore | undefined;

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
    installContentSecurityPolicy();
    core = await bootstrap();
    const open = () => {
      const settings = core?.settings;
      createMainWindow({
        bounds: settings?.get().ui.windowBounds,
        ...(settings
          ? {
              onBoundsChange: (windowBounds) => {
                try {
                  settings.update('ui', { windowBounds });
                } catch {
                  // Bounds are a convenience; never block closing on them.
                }
              },
            }
          : {}),
      });
    };
    open();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) open();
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
