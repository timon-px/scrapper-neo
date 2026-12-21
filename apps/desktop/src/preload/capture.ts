import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import type { PreloadApi } from './types';

/** The capture toolbar's API: capture channels only (PART 8 §2.3). */
const api: PreloadApi = {
  invoke: (channel, input) => ipcRenderer.invoke('capture-api', channel, input),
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

contextBridge.exposeInMainWorld('captureApi', api);
