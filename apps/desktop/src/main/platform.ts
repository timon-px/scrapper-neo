import { access } from 'node:fs/promises';
import type { AppInfo } from '@scrapper/contracts';
import { app, BrowserWindow, dialog, safeStorage, shell } from 'electron';
import type { Platform } from './ipc/handlers';
import type { SecretCipher } from './services/settings';

const edition = import.meta.env.APP_EDITION === 'uniqueizer' ? 'uniqueizer' : 'full';

const focused = () => BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];

export function electronPlatform(logsDir: string): Platform {
  return {
    appInfo: (): AppInfo => ({
      version: app.getVersion(),
      edition,
      platform: process.platform,
      arch: process.arch,
      userDataDir: app.getPath('userData'),
      logsDir,
    }),
    openPath: (path) => shell.openPath(path),
    showItemInFolder: (path) => shell.showItemInFolder(path),
    openExternal: (url) => shell.openExternal(url),
    pickDirectory: async ({ title, defaultPath }) => {
      const win = focused();
      const opts = {
        properties: ['openDirectory', 'createDirectory'] as Array<
          'openDirectory' | 'createDirectory'
        >,
        ...(title ? { title } : {}),
        ...(defaultPath ? { defaultPath } : {}),
      };
      const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
      return r.canceled ? null : (r.filePaths[0] ?? null);
    },
    pickHtmlFiles: async ({ defaultPath }) => {
      const win = focused();
      const opts = {
        properties: ['openFile', 'multiSelections'] as Array<'openFile' | 'multiSelections'>,
        filters: [{ name: 'HTML and PHP', extensions: ['html', 'htm', 'php'] }],
        ...(defaultPath ? { defaultPath } : {}),
      };
      const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
      return r.canceled ? [] : r.filePaths;
    },
    pickSaveJson: async (defaultName) => {
      const opts = { defaultPath: defaultName, filters: [{ name: 'JSON', extensions: ['json'] }] };
      const win = focused();
      const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
      return r.canceled || !r.filePath ? null : r.filePath;
    },
    pickOpenJson: async () => {
      const opts = {
        properties: ['openFile'] as Array<'openFile'>,
        filters: [{ name: 'JSON', extensions: ['json'] }],
      };
      const win = focused();
      const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
      return r.canceled ? null : (r.filePaths[0] ?? null);
    },
    openLogs: async () => {
      await shell.openPath(logsDir);
    },
    restart: () => {
      app.relaunch();
      app.exit(0);
    },
    pathExists: async (path) => {
      try {
        await access(path);
        return true;
      } catch {
        return false;
      }
    },
  };
}

/** Security model §6: secrets encrypted with safeStorage, stored as base64. */
export const safeStorageCipher: SecretCipher = {
  isAvailable: () => safeStorage.isEncryptionAvailable(),
  encrypt: (plain) => safeStorage.encryptString(plain).toString('base64'),
  decrypt: (encoded) => safeStorage.decryptString(Buffer.from(encoded, 'base64')),
};
