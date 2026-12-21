import { join } from 'node:path';
import { BrowserWindow, nativeTheme } from 'electron';
import { hardenAppWebContents } from './security';

const BG_LIGHT = '#F7F7F9';
const BG_DARK = '#0C0C10';

export function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1200,
    height: 780,
    minWidth: 900,
    minHeight: 600,
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? BG_DARK : BG_LIGHT,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: {
      preload: join(__dirname, '../preload/app.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });

  hardenAppWebContents(win.webContents);
  win.once('ready-to-show', () => win.show());

  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (devUrl) {
    void win.loadURL(`${devUrl}/app/index.html`);
  } else {
    void win.loadFile(join(__dirname, '../renderer/app/index.html'));
  }
  return win;
}
