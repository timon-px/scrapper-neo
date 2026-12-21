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
    if (!core) {
      app.quit();
      return;
    }
    createMainWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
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
