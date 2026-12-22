import { describe, expect, it } from 'vitest';
import { IpcGate } from '../../src/main/ipc/gate';
import type { InvokeEvent, IpcMainLike } from '../../src/main/ipc/router';

type Listener = Parameters<IpcMainLike['handle']>[1];

function fakeIpcMain() {
  const handlers = new Map<string, Listener>();
  const ipc: IpcMainLike = {
    handle: (c, l) => {
      if (handlers.has(c)) throw new Error(`second handler for ${c}`);
      handlers.set(c, l);
    },
    removeHandler: (c) => handlers.delete(c),
  };
  const call = (c: string, ...args: unknown[]) =>
    Promise.resolve(handlers.get(c)!({} as InvokeEvent, ...args));
  return { ipc, call, handlers };
}

describe('IpcGate (start-up)', () => {
  it('owns the channels at once and holds early calls until a handler attaches', async () => {
    const main = fakeIpcMain();
    const gate = new IpcGate(main.ipc, ['api', 'capture-api']);
    expect([...main.handlers.keys()]).toEqual(['api', 'capture-api']);

    const early = main.call('api', 'settings.get', 1);
    let settled = false;
    void early.then(() => (settled = true));
    await new Promise((r) => setTimeout(r, 10));
    expect(settled).toBe(false);

    gate.handle('api', (_e, channel, input) => `${String(channel)}:${String(input)}`);
    await expect(early).resolves.toBe('settings.get:1');
    await expect(main.call('api', 'jobs.list', 2)).resolves.toBe('jobs.list:2');
  });

  it('attaching twice through the gate does not register twice on ipcMain', async () => {
    const main = fakeIpcMain();
    const gate = new IpcGate(main.ipc, ['api']);
    gate.handle('api', () => 'first');
    gate.removeHandler('api');
    gate.handle('api', () => 'second');
    await expect(main.call('api')).resolves.toBe('second');
  });
});
