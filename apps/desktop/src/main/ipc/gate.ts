import type { IpcMainLike } from './router';

type Listener = Parameters<IpcMainLike['handle']>[1];

/**
 * PART 10 §6 start-up: the main window is created while the app core is still starting. The gate
 * owns the invoke channels from the first moment and holds each call until the core's router has
 * attached its handler, so an early renderer request waits instead of failing.
 */
export class IpcGate implements IpcMainLike {
  private readonly handlers = new Map<string, Listener>();
  private readonly waiting = new Map<string, Array<(l: Listener) => void>>();

  constructor(ipcMain: IpcMainLike, channels: readonly string[]) {
    for (const channel of channels) {
      ipcMain.handle(channel, async (event, ...args) =>
        (await this.listener(channel))(event, ...args),
      );
    }
  }

  handle(channel: string, listener: Listener): void {
    this.handlers.set(channel, listener);
    for (const resume of this.waiting.get(channel) ?? []) resume(listener);
    this.waiting.delete(channel);
  }

  removeHandler(channel: string): void {
    this.handlers.delete(channel);
  }

  private listener(channel: string): Promise<Listener> {
    const l = this.handlers.get(channel);
    if (l) return Promise.resolve(l);
    return new Promise((resolve) => {
      const list = this.waiting.get(channel) ?? [];
      list.push(resolve);
      this.waiting.set(channel, list);
    });
  }
}
