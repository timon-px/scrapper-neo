import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import type { PreloadApi } from './types';

/** The preview toolbar's API: preview channels only (PRV). */
const api: PreloadApi = {
  invoke: (channel, input) => ipcRenderer.invoke('preview-api', channel, input),
  on: (event, handler) => {
    const listener = (_e: IpcRendererEvent, message: { type: string; payload: unknown }) => {
      if (message.type === event) handler(message.payload);
    };
    ipcRenderer.on('event', listener);
    return () => ipcRenderer.removeListener('event', listener);
  },
  platform: process.platform,
  pathForFile: (file) => webUtils.getPathForFile(file),
};

contextBridge.exposeInMainWorld('previewApi', api);
