import { access } from 'node:fs/promises';
import type { AppInfo } from '@scrapper/contracts';
import { app, BrowserWindow, clipboard, dialog, safeStorage, shell } from 'electron';
import type { Platform } from './ipc/handlers';
import type { SecretCipher } from './services/settings';
import { t } from './i18n';

const focused = () => BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];

export function electronPlatform(logsDir: string): Platform {
  return {
    appInfo: (): AppInfo => ({
      version: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
      userDataDir: app.getPath('userData'),
      logsDir,
      systemLanguages: app.getPreferredSystemLanguages(),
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
    pickSites: async ({ kind, defaultPath }) => {
      const win = focused();
      // Windows and Linux can't offer folders and files in one dialog, so each has its own.
      const opts: Electron.OpenDialogOptions =
        kind === 'folders'
          ? {
              title: t('dialogs.chooseSiteFolders'),
              buttonLabel: t('dialogs.addFolders'),
              properties: ['openDirectory', 'multiSelections'],
            }
          : {
              title: t('dialogs.chooseArchives'),
              buttonLabel: t('dialogs.addArchives'),
              properties: ['openFile', 'multiSelections'],
              filters: [{ name: t('dialogs.zipArchives'), extensions: ['zip'] }],
            };
      if (defaultPath) opts.defaultPath = defaultPath;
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
    writeClipboard: (text) => clipboard.writeText(text),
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
