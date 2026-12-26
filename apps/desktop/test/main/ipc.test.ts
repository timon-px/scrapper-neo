import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { CaptureIpcInputs, IpcInputs, type Channel, type Result } from '@scrapper/contracts';
import { isValidSelector, parseHtml } from '@scrapper/engine';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppFailure } from '../../src/main/errors';
import {
  PathGuard,
  registerFatalHandlers,
  registerCaptureHandlers,
  registerHandlers,
  type Platform,
} from '../../src/main/ipc/handlers';
import {
  APP_INVOKE_CHANNEL,
  CAPTURE_INVOKE_CHANNEL,
  IpcRouter,
  type InvokeEvent,
  type IpcMainLike,
} from '../../src/main/ipc/router';
import {
  createHarness,
  FakeHost,
  SCRAPE_OPTIONS,
  tempDir,
  UNIQUEIZE_OPTIONS,
  type Harness,
} from './helpers';
import { startHttpProxy } from '../../../../packages/engine/test/helpers/proxy';
import { send, startFixtureServer } from '../../../../packages/engine/test/helpers/server';

const APP_URL = 'file:///app/out/renderer/app/index.html';
const appEvent: InvokeEvent = { sender: { id: 1 }, senderFrame: { url: APP_URL } };
const capturePageEvent: InvokeEvent = {
  sender: { id: 7 },
  senderFrame: { url: 'https://evil.example/' },
};
const toolbarEvent: InvokeEvent = {
  sender: { id: 42 },
  senderFrame: { url: 'file:///app/out/renderer/capture-toolbar/index.html' },
};

/** A fake ipcMain that records handlers and lets tests invoke them like a renderer would. */
class FakeIpcMain implements IpcMainLike {
  readonly handlers = new Map<string, (e: InvokeEvent, ...args: unknown[]) => unknown>();
  handle(channel: string, listener: (e: InvokeEvent, ...args: unknown[]) => unknown): void {
    this.handlers.set(channel, listener);
  }
  removeHandler(channel: string): void {
    this.handlers.delete(channel);
  }
  invoke(event: InvokeEvent, channel: string, input?: unknown): Promise<Result<unknown>> {
    return this.handlers.get(APP_INVOKE_CHANNEL)!(event, channel, input) as Promise<
      Result<unknown>
    >;
  }
  invokeCapture(event: InvokeEvent, channel: string, input?: unknown): Promise<Result<unknown>> {
    return this.handlers.get(CAPTURE_INVOKE_CHANNEL)!(event, channel, input) as Promise<
      Result<unknown>
    >;
  }
}

let dir: string;
let file: string;
let site: string;
let h: Harness;
let ipc: FakeIpcMain;
let platform: Platform & { opened: string[]; picked: string | null; jsonPath: string | null };

function build(extras: Partial<Parameters<typeof registerHandlers>[1]> = {}) {
  h = createHarness({ host: new FakeHost() });
  ipc = new FakeIpcMain();
  platform = {
    opened: [],
    picked: dir,
    jsonPath: join(dir, 'export.json'),
    appInfo: () => ({
      version: '2.0.0',
      platform: 'win32',
      arch: 'x64',
      userDataDir: '/ud',
      systemLanguages: ['en-US'],
      logsDir: '/ud/logs',
    }),
    openPath: async (p) => {
      platform.opened.push(p);
      return p.endsWith('broken') ? 'No application' : '';
    },
    showItemInFolder: (p) => void platform.opened.push(`show:${p}`),
    openExternal: async (u) => void platform.opened.push(`ext:${u}`),
    pickDirectory: async () => platform.picked,
    pickSites: async ({ kind }) => (kind === 'folders' ? [site] : []),
    pickSaveJson: async () => platform.jsonPath,
    pickOpenJson: async () => platform.jsonPath,
    pathExists: async (p) => !p.includes('gone'),
    openLogs: async () => void platform.opened.push('logs'),
    restart: () => void platform.opened.push('restart'),
    writeClipboard: (t) => void platform.opened.push(`clip:${t}`),
  };
  const router = new IpcRouter({
    senders: {
      isAppFrame: (u) => u.startsWith('file:///app/out/renderer/app/'),
      isCaptureToolbar: (id) => id === 42,
    },
    onError: () => undefined,
  });
  const probe = parseHtml('');
  registerHandlers(router, {
    settings: h.settings,
    filters: h.filters,
    presets: h.presets,
    jobs: h.jobs,
    repo: h.repo,
    platform,
    guard: new PathGuard(h.repo),
    isValidSelector: (s) => isValidSelector(probe, s),
    ...extras,
  });
  router.attach(ipc);
  return router;
}

const call = (channel: string, input?: unknown) => ipc.invoke(appEvent, channel, input);
const data = async <T = unknown>(channel: string, input?: unknown): Promise<T> => {
  const r = await call(channel, input);
  if (!r.ok) throw new Error(`${channel}: ${r.error.code} ${r.error.message}`);
  return r.data as T;
};
const error = async (channel: string, input?: unknown) => {
  const r = await call(channel, input);
  if (r.ok) throw new Error(`${channel} unexpectedly succeeded`);
  return r.error;
};

beforeAll(async () => {
  dir = await tempDir();
  file = join(dir, 'page.html');
  await writeFile(file, '<p>x</p>');
  site = join(dir, 'site');
  await mkdir(site);
  await writeFile(join(site, 'index.html'), '<p>x</p>');
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

const ALL_CHANNELS = Object.keys(IpcInputs) as Channel[];

describe('router guarantees for every channel', () => {
  let router: IpcRouter;
  beforeEach(() => {
    router = build();
  });

  it('registers a handler for every channel of the contract', () => {
    expect(router.registeredChannels.sort()).toEqual([...ALL_CHANNELS].sort());
  });

  it.each(ALL_CHANNELS)('%s rejects a sender that is not the app renderer', async (channel) => {
    for (const event of [
      capturePageEvent,
      { sender: { id: 1 }, senderFrame: null },
      toolbarEvent,
    ]) {
      const r = await ipc.invoke(event, channel, {});
      expect(r).toEqual({
        ok: false,
        error: { code: 'PERMISSION_DENIED', message: expect.any(String), key: 'errors.notAllowed' },
      });
    }
  });

  it.each(ALL_CHANNELS)(
    '%s returns a VALIDATION_ERROR with issues for malformed input',
    async (channel) => {
      const r = await call(channel, {
        unexpected: 1,
        id: 42,
        path: 7,
        url: 7,
        paths: 'x',
        section: 'nope',
        type: 'x',
        list: 'x',
        ids: [],
        jobId: 1,
        sources: [],
        title: 7,
        defaultPath: 7,
      });
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.error.code).toBe('VALIDATION_ERROR');
      expect(r.error.details?.issues).toEqual(
        expect.arrayContaining([{ path: expect.any(Array), message: expect.any(String) }]),
      );
    },
  );

  it('rejects unknown channels and maps unexpected errors to INTERNAL', async () => {
    expect((await error('fs.deleteEverything')).code).toBe('VALIDATION_ERROR');
    expect((await error('__proto__')).code).toBe('VALIDATION_ERROR');
    h.close(); // every DB access now throws a non-AppFailure error
    const e = await error('jobs.list', {});
    expect(e).toEqual({
      code: 'INTERNAL',
      message: 'Something went wrong. Details are in the log.',
      key: 'errors.internal',
    });
  });

  it('capture channels accept only the capture toolbar', async () => {
    for (const channel of Object.keys(CaptureIpcInputs)) {
      expect((await ipc.invokeCapture(appEvent, channel)).ok).toBe(false);
      expect(await ipc.invokeCapture(capturePageEvent, channel)).toMatchObject({
        ok: false,
        error: { code: 'PERMISSION_DENIED' },
      });
      // Not registered by registerHandlers: the capture window registers them.
      expect(await ipc.invokeCapture(toolbarEvent, channel)).toMatchObject({
        ok: false,
        error: { code: 'UNSUPPORTED' },
      });
    }
    expect(await ipc.invokeCapture(toolbarEvent, 'capture.nope')).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_ERROR' },
    });
  });

  it('the capture toolbar cannot call app channels, even from an app-like URL', async () => {
    const disguised: InvokeEvent = { sender: { id: 42 }, senderFrame: { url: APP_URL } };
    expect(await ipc.invoke(disguised, 'settings.get')).toMatchObject({
      ok: false,
      error: { code: 'PERMISSION_DENIED' },
    });
  });
});

describe('capture toolbar channels (CAP)', () => {
  const calls: string[] = [];
  const state = {
    jobId: 'J1',
    url: 'https://example.com/',
    title: 'Example',
    canGoBack: false,
    canGoForward: false,
    loading: false,
    snapshots: [],
    status: 'ready' as const,
  };
  const win = {
    session: {
      jobId: 'J1',
      snapshot: async () => {
        calls.push('snapshot');
        return { snapshot: { index: 0, url: state.url, title: 'Example', thumbnailDataUrl: '' } };
      },
      remove: (index: number) => {
        calls.push(`remove:${index}`);
        return [];
      },
      state: () => state,
    },
    navigate: (url: string) => void calls.push(`navigate:${url}`),
    back: () => void calls.push('back'),
    forward: () => void calls.push('forward'),
    reload: () => void calls.push('reload'),
    stop: () => void calls.push('stop'),
    setOverlay: (open: boolean) => void calls.push(`overlay:${open}`),
  };

  beforeEach(() => {
    calls.length = 0;
    const router = build();
    registerCaptureHandlers(router, {
      forToolbar: (id) => {
        if (id !== 42) throw new AppFailure('PERMISSION_DENIED', 'no');
        return win as never;
      },
      finish: async (jobId) => void calls.push(`finish:${jobId}`),
      discard: (jobId) => void calls.push(`discard:${jobId}`),
    });
  });

  const cap = async (channel: string, input?: unknown) => {
    const r = await ipc.invokeCapture(toolbarEvent, channel, input);
    if (!r.ok) throw new Error(`${channel}: ${r.error.code} ${r.error.message}`);
    return r.data;
  };

  it('routes every channel to the sender window', async () => {
    await cap('capture.navigate', { url: 'example.org/a' });
    for (const c of ['back', 'forward', 'reload', 'stop', 'finish', 'discard'])
      await cap(`capture.${c}`);
    expect(await cap('capture.snapshot')).toMatchObject({ snapshot: { index: 0 } });
    expect(await cap('capture.removeSnapshot', { index: 0 })).toEqual({ snapshots: [] });
    expect(await cap('capture.getState')).toEqual(state);
    await cap('capture.setOverlay', { open: true });
    expect(calls).toEqual([
      'navigate:https://example.org/a',
      'back',
      'forward',
      'reload',
      'stop',
      'finish:J1',
      'discard:J1',
      'snapshot',
      'remove:0',
      'overlay:true',
    ]);
  });

  it('validates inputs and the address (SCR-IN-1)', async () => {
    expect(
      await ipc.invokeCapture(toolbarEvent, 'capture.navigate', { url: 'ftp://x' }),
    ).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_ERROR', details: { issues: [{ path: ['url'] }] } },
    });
    expect(
      await ipc.invokeCapture(toolbarEvent, 'capture.removeSnapshot', { index: -1 }),
    ).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });
    expect(await ipc.invokeCapture(toolbarEvent, 'capture.setOverlay', {})).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_ERROR' },
    });
    expect(calls).toEqual([]);
  });
});

describe('job detail capture channels', () => {
  it('without the capture window code: focus is unsupported and there is no state', async () => {
    build();
    expect((await error('jobs.focusCapture', { id: 'J1' })).code).toBe('UNSUPPORTED');
    expect(await data('jobs.captureState', { id: 'J1' })).toBeNull();
  });

  it('focus and state go to the capture controller', async () => {
    const focused: string[] = [];
    const router = new IpcRouter({
      senders: { isAppFrame: (u) => u === APP_URL, isCaptureToolbar: () => false },
    });
    build();
    registerHandlers(router, {
      settings: h.settings,
      filters: h.filters,
      presets: h.presets,
      jobs: h.jobs,
      repo: h.repo,
      platform,
      guard: new PathGuard(h.repo),
      isValidSelector: () => true,
      capture: {
        focus: (id) => void focused.push(id),
        state: (id) => (id === 'J1' ? ({ jobId: 'J1' } as never) : null),
      },
    });
    const local = new FakeIpcMain();
    router.attach(local);
    expect(await local.invoke(appEvent, 'jobs.focusCapture', { id: 'J1' })).toEqual({
      ok: true,
      data: null,
    });
    expect(focused).toEqual(['J1']);
    expect(await local.invoke(appEvent, 'jobs.captureState', { id: 'J1' })).toEqual({
      ok: true,
      data: { jobId: 'J1' },
    });
    expect(await local.invoke(appEvent, 'jobs.captureState', { id: 'J2' })).toEqual({
      ok: true,
      data: null,
    });
  });
});

describe('channel behaviour with valid input', () => {
  beforeEach(() => {
    build();
  });

  it('app.*', async () => {
    expect(await data('app.getInfo')).toMatchObject({ version: '2.0.0' });
    expect(await data('app.getInfo', {})).toMatchObject({ platform: 'win32' });
    // Not an output and not picked: refused.
    expect((await error('app.openPath', { path: dir })).code).toBe('PERMISSION_DENIED');
    expect((await error('app.showItemInFolder', { path: file })).code).toBe('PERMISSION_DENIED');
    await data('dialog.pickDirectory', {});
    expect(await data('app.openPath', { path: dir })).toBeNull();
    expect(await data('app.showItemInFolder', { path: file })).toBeNull();
    expect((await error('app.openPath', { path: join(dir, 'gone') })).message).toBe(
      'This folder was moved or deleted.',
    );
    expect((await error('app.openPath', { path: join(dir, 'broken') })).code).toBe('FS_ERROR');
    expect((await error('app.openPath', { path: join(dir, '..') })).code).toBe('PERMISSION_DENIED');
    expect(await data('app.openExternal', { url: 'https://example.com/a b' })).toBeNull();
    expect(platform.opened).toContain('ext:https://example.com/a%20b');
    expect((await error('app.openExternal', { url: 'javascript:alert(1)' })).code).toBe(
      'VALIDATION_ERROR',
    );
    expect((await error('app.openExternal', { url: 'https://' })).code).toBe('VALIDATION_ERROR');
  });

  it('allows opening recorded job outputs', async () => {
    const job = await data<{ job: { id: string } }>('jobs.createUniqueize', {
      sources: [site],
      outputDir: dir,
      options: UNIQUEIZE_OPTIONS,
    });
    expect(await data('app.openPath', { path: join(dir, 'site-unique') })).toBeNull();
    expect(job.job.id).toBeTruthy();
  });

  it('dialog.*', async () => {
    expect(await data('dialog.pickDirectory', { title: 'Pick' })).toEqual({ path: dir });
    platform.picked = null;
    expect(await data('dialog.pickDirectory')).toBeNull();
    expect(await data('dialog.pickSites', { kind: 'folders' })).toEqual({ paths: [site] });
    expect(await data('dialog.pickSites', { kind: 'archives' })).toEqual({ paths: [] });
    expect((await error('dialog.pickSites', { kind: 'files' })).code).toBe('VALIDATION_ERROR');
  });

  it('validate.*', async () => {
    expect(await data('validate.url', { url: 'example.com/x' })).toEqual({
      normalized: 'https://example.com/x',
      host: 'example.com',
    });
    const e = await error('validate.url', { url: 'ftp://x' });
    expect(e).toEqual({
      code: 'VALIDATION_ERROR',
      message: 'Enter a web address that starts with http:// or https://',
      details: { issues: [{ path: ['url'], message: expect.stringContaining('ftp') }] },
    });
    expect(await data('validate.directory', { path: dir })).toEqual({
      exists: true,
      writable: true,
      creatable: true,
    });
    expect(await data('validate.directory', { path: join(dir, 'nope') })).toEqual({
      exists: false,
      writable: false,
      creatable: true,
    });
    expect(await data('validate.directory', { path: join(file, 'nope') })).toEqual({
      exists: false,
      writable: false,
      creatable: false,
    });
    const r = await data<{ results: Array<Record<string, unknown>> }>('validate.sites', {
      paths: [site, join(dir, 'x.zip'), file, dir],
    });
    expect(r.results[0]).toMatchObject({ path: site, ok: false, reason: 'nested' });
    expect(r.results[1]).toMatchObject({ ok: false, reason: 'missing' });
    expect(r.results[2]).toMatchObject({ ok: false, reason: 'unsupported' });
    const one = await data<{ results: Array<Record<string, unknown>> }>('validate.sites', {
      paths: [site],
    });
    expect(one.results).toEqual([
      { path: site, ok: true, kind: 'folder', size: 8, files: 1, pages: 1 },
    ]);
    // Folders and files count; missing and relative paths don't.
    expect(
      await data('validate.existing', { paths: [dir, file, join(dir, 'nope'), 'relative'] }),
    ).toEqual({ existing: [dir, file] });
  });

  it('jobs.delete closes the previews of the deleted jobs only', async () => {
    const closed: string[] = [];
    build({ preview: { open: async () => undefined, close: (id) => void closed.push(id) } });
    const create = async () =>
      (
        await data<{ job: { id: string } }>('jobs.createUniqueize', {
          sources: [site],
          outputDir: dir,
          options: UNIQUEIZE_OPTIONS,
        })
      ).job.id;
    const [done, active] = [await create(), await create()];
    (h.host as FakeHost).finish(done);
    expect(await data('jobs.delete', { ids: [done, active], deleteFiles: false })).toEqual({
      deleted: 1,
      skipped: [active],
    });
    expect(closed).toEqual([done]);
    (h.host as FakeHost).finish(active);
  });

  it('settings.reset of General starts jobs that were waiting for a slot', async () => {
    await data('settings.update', { section: 'general', patch: { maxConcurrentJobs: 1 } });
    const create = async () =>
      (
        await data<{ job: { id: string } }>('jobs.createUniqueize', {
          sources: [site],
          outputDir: dir,
          options: UNIQUEIZE_OPTIONS,
        })
      ).job.id;
    const ids = [await create(), await create()];
    expect(h.jobs.queuedJobIds).toEqual([ids[1]]);
    await data('settings.reset', { section: 'general' });
    expect(h.jobs.queuedJobIds).toEqual([]);
    expect(h.jobs.activeJobIds).toEqual(ids);
    for (const id of ids) (h.host as FakeHost).finish(id);
  });

  it('settings.*', async () => {
    expect(await data('settings.get')).toMatchObject({ general: { theme: 'system' } });
    expect(
      await data('settings.update', { section: 'general', patch: { theme: 'dark' } }),
    ).toMatchObject({ general: { theme: 'dark' } });
    const bad = await error('settings.update', {
      section: 'network',
      patch: { retries: 99 },
    });
    expect(bad.code).toBe('VALIDATION_ERROR');
    expect(await data('settings.reset', { section: 'general' })).toMatchObject({
      general: { theme: 'system' },
    });
    await data('proxies.create', {
      protocol: 'http',
      host: 'proxy.local',
      port: 3128,
      username: 'u',
      password: 'hunter22',
    });
    expect(await data('settings.export')).toEqual({ path: platform.jsonPath });
    const exported = await readFile(platform.jsonPath!, 'utf8');
    expect(exported).not.toContain('hunter22');
    // Preview first (nothing applied), then apply the previewed file only.
    expect(await data('settings.import', {})).toEqual({
      path: platform.jsonPath,
      presets: 0,
      filters: 0,
      sections: 5,
      applied: false,
    });
    expect((await error('settings.import', { path: join(dir, 'other.json') })).message).toBe(
      'Choose the file to import again.',
    );
    expect(await data('settings.import', { path: platform.jsonPath })).toEqual({
      path: platform.jsonPath,
      presets: 0,
      filters: 0,
      sections: 5,
      applied: true,
    });
    expect((await error('settings.import', { path: platform.jsonPath })).code).toBe(
      'VALIDATION_ERROR',
    );
    await writeFile(platform.jsonPath!, '{"schemaVersion":"x"}');
    expect((await error('settings.import')).code).toBe('VALIDATION_ERROR');
    platform.jsonPath = join(dir, 'missing.json');
    expect((await error('settings.import')).code).toBe('FS_ERROR');
    platform.jsonPath = null;
    expect(await data('settings.export')).toBeNull();
    expect(await data('settings.import')).toBeNull();
  });

  it('filters.*', async () => {
    const all = await data<unknown[]>('filters.list');
    expect(all.length).toBeGreaterThan(50);
    expect((await data<unknown[]>('filters.list', { list: 'src_keyword' })).length).toBeLessThan(
      all.length,
    );
    const rule = await data<{ id: string }>('filters.create', {
      list: 'inline_keyword',
      value: ' myTracker( ',
      note: 'n',
    });
    expect(rule).toMatchObject({ value: 'myTracker(', builtin: false });
    expect(
      (await error('filters.create', { list: 'inline_keyword', value: 'myTracker(' })).code,
    ).toBe('CONFLICT');
    expect(await error('filters.create', { list: 'element_selector', value: 'a[' })).toMatchObject({
      code: 'VALIDATION_ERROR',
      message: 'Not a valid CSS selector',
    });
    expect(await data('filters.update', { id: rule.id, enabled: false, note: null })).toMatchObject(
      { enabled: false },
    );
    expect(await data('filters.update', { id: rule.id, value: 'other(' })).toMatchObject({
      value: 'other(',
    });
    expect((await error('filters.update', { id: 'nope', enabled: true })).code).toBe('NOT_FOUND');
    expect(await data('filters.delete', { id: rule.id })).toBeNull();
    expect(
      (await data<unknown[]>('filters.resetDefaults', { list: 'inline_keyword' })).length,
    ).toBeGreaterThan(0);
    expect((await data<unknown[]>('filters.resetDefaults')).length).toBe(all.length);
  });

  it('presets.*', async () => {
    const p = await data<{ id: string }>('presets.create', {
      type: 'uniqueize',
      name: 'Mine',
      options: UNIQUEIZE_OPTIONS,
      isStart: true,
    });
    expect(
      await error('presets.create', {
        type: 'uniqueize',
        name: 'mine',
        options: UNIQUEIZE_OPTIONS,
      }),
    ).toMatchObject({ code: 'CONFLICT', message: 'A preset with this name already exists' });
    expect(await data('presets.list', { type: 'uniqueize' })).toEqual([
      expect.objectContaining({ name: 'Default', builtIn: true, isStart: false }),
      expect.objectContaining({ name: 'Mine', isStart: true }),
    ]);
    expect(
      await data('presets.update', {
        id: p.id,
        name: 'Renamed',
        options: UNIQUEIZE_OPTIONS,
        isStart: false,
      }),
    ).toMatchObject({ name: 'Renamed', isStart: false });
    expect(await data('presets.delete', { id: p.id })).toBeNull();
    expect((await error('presets.delete', { id: p.id })).code).toBe('NOT_FOUND');
  });

  it('jobs.*', async () => {
    const host = h.host as FakeHost;
    const s = await data<{ job: { id: string; status: string } }>('jobs.createScrape', {
      url: 'example.com',
      mode: 'static',
      outputDir: dir,
      options: SCRAPE_OPTIONS,
    });
    expect(s.job.status).toBe('running');
    expect(
      await error('jobs.createScrape', {
        url: 'example.com',
        mode: 'static',
        outputDir: dir,
        options: { ...SCRAPE_OPTIONS, computedStyles: true },
      }),
    ).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: {
        issues: [
          {
            path: ['options', 'computedStyles'],
            message: 'Computed styles are only available in interactive mode',
          },
        ],
      },
    });
    expect(
      (
        await error('jobs.createScrape', {
          url: 'example.com',
          mode: 'static',
          outputDir: join(file, 'nope'),
          options: SCRAPE_OPTIONS,
        })
      ).code,
    ).toBe('FS_ERROR');
    const u = await data<{ job: { id: string } }>('jobs.createUniqueize', {
      sources: [site],
      outputDir: dir,
      options: UNIQUEIZE_OPTIONS,
    });
    expect(
      (
        await error('jobs.createUniqueize', {
          sources: [site, site],
          outputDir: dir,
          options: UNIQUEIZE_OPTIONS,
        })
      ).code,
    ).toBe('VALIDATION_ERROR');
    expect(await data('jobs.get', { id: u.job.id })).toMatchObject({
      job: { id: u.job.id },
      outputs: [],
    });
    expect((await error('jobs.get', { id: 'nope' })).code).toBe('NOT_FOUND');
    expect(await data('jobs.list', { q: 'example', limit: 10 })).toMatchObject({
      total: 1,
      items: [{ id: s.job.id }],
    });
    expect(await data('jobs.list')).toMatchObject({ total: 2 });
    expect(await data('jobs.assets', { id: s.job.id, status: ['failed'] })).toMatchObject({
      items: [],
      counts: { total: 0 },
    });
    expect(await data('jobs.logs', { id: s.job.id, limit: 10 })).toEqual({ items: [] });
    expect(await data('jobs.cancel', { id: u.job.id })).toMatchObject({
      job: { status: 'running' },
    });
    host.finish(u.job.id, 'cancelled');
    expect((await error('jobs.cancel', { id: u.job.id })).code).toBe('CONFLICT');
    expect((await error('jobs.delete', { ids: [], deleteFiles: false })).code).toBe(
      'VALIDATION_ERROR',
    );
    expect(await data('jobs.delete', { ids: [s.job.id, u.job.id], deleteFiles: false })).toEqual({
      deleted: 1,
      skipped: [s.job.id],
    });
    host.finish(s.job.id, 'succeeded', { outputDir: dir });
    expect(await data('jobs.uniqueizeOutput', { id: s.job.id })).toEqual({
      sources: [dir],
      outputDir: dirname(dir),
      title: 'example.com',
    });
    expect(await data('jobs.rerun', { id: s.job.id })).toMatchObject({
      job: { parentJobId: s.job.id },
    });
    // A succeeded capture has nothing to retry; preview needs the preview service.
    expect((await error('jobs.retryFailedAssets', { id: s.job.id })).code).toBe('CONFLICT');
    expect((await error('preview.open', { jobId: s.job.id, ordinal: 0 })).code).toBe('UNSUPPORTED');
    expect((await error('updates.check')).code).toBe('UNSUPPORTED');
    expect((await error('updates.install')).code).toBe('UNSUPPORTED');
  });

  it('proxies.test reports missing configuration', async () => {
    expect(await error('proxies.test', {})).toMatchObject({
      code: 'VALIDATION_ERROR',
      message: 'Choose a proxy to test.',
    });
    expect((await error('proxies.test', { id: 'nope' })).code).toBe('NOT_FOUND');
  });

  it('proxies.test finds where a saved proxy exits, stores it, and drops it when the address changes', async () => {
    const server = await startFixtureServer({
      '/ok': send('ok', 'text/plain'),
      '/geo': send(
        JSON.stringify({
          ip: '203.0.113.7',
          city: 'Frankfurt am Main',
          region: 'Hesse',
          country: 'de',
        }),
        'application/json',
      ),
      '/geo-bad': send(JSON.stringify({ country: 'Germany' }), 'application/json'),
    });
    const fixture = await startHttpProxy();
    try {
      build({
        proxyTestUrl: server.url('/ok'),
        proxyGeoUrl: server.url('/geo'),
        now: () => new Date('2026-12-22T10:00:00Z'),
      });
      const p = await data<{ id: string }>('proxies.create', {
        protocol: 'http',
        host: '127.0.0.1',
        port: fixture.port,
      });
      const location = {
        country: 'DE',
        region: 'Hesse',
        city: 'Frankfurt am Main',
        ip: '203.0.113.7',
        checkedAt: '2026-12-22T10:00:00.000Z',
      };
      expect(await data('proxies.test', { id: p.id })).toMatchObject({ status: 200, location });
      expect(h.settings.get().network.proxies[0]!.location).toEqual(location);
      // A draft test reports the location but stores nothing; a rename keeps it.
      await data('proxies.update', { id: p.id, name: 'Office' });
      expect(h.settings.get().network.proxies[0]!.location).toEqual(location);
      await data('proxies.update', { id: p.id, username: 'u' });
      expect(h.settings.get().network.proxies[0]!.location).toBeUndefined();
      expect(
        await data('proxies.test', {
          id: p.id,
          draft: { protocol: 'http', host: '127.0.0.1', port: fixture.port },
        }),
      ).toMatchObject({ location });
      expect(h.settings.get().network.proxies[0]!.location).toBeUndefined();

      // An unusable answer still passes the test, without a location.
      build({ proxyTestUrl: server.url('/ok'), proxyGeoUrl: server.url('/geo-bad') });
      const q = await data<{ id: string }>('proxies.create', {
        protocol: 'http',
        host: '127.0.0.1',
        port: fixture.port,
      });
      const r = await data<Record<string, unknown>>('proxies.test', { id: q.id });
      expect(r.status).toBe(200);
      expect(r).not.toHaveProperty('location');
    } finally {
      await server.close();
      await fixture.close();
    }
  });

  it('proxies.* save passwords as secrets and never return them', async () => {
    const created = await data<{ id: string; hasPassword: boolean }>('proxies.create', {
      protocol: 'socks5',
      host: 'proxy.local',
      port: 1080,
      username: 'u',
      password: 'pw-secret',
    });
    expect(created).toMatchObject({ host: 'proxy.local', hasPassword: true });
    expect(JSON.stringify(created)).not.toContain('pw-secret');
    expect((await error('proxies.create', { protocol: 'http', host: 'a b', port: 1 })).code).toBe(
      'VALIDATION_ERROR',
    );
    // Copy: main fills in the saved password and writes the clipboard itself.
    expect(await data('proxies.copy', { id: created.id })).toEqual({ withPassword: true });
    expect(platform.opened.at(-1)).toBe('clip:socks5://u:pw-secret@proxy.local:1080');
    expect(
      await data('proxies.copy', {
        id: created.id,
        draft: { protocol: 'socks5', host: 'proxy.local', port: 1082 },
      }),
    ).toEqual({ withPassword: false });
    expect(platform.opened.at(-1)).toBe('clip:socks5://proxy.local:1082');
    expect(
      await data('proxies.update', { id: created.id, port: 1081, password: null }),
    ).toMatchObject({ port: 1081, hasPassword: false });
    const s = await data<{ network: { proxies: unknown[]; defaultProxyId: string } }>(
      'settings.get',
    );
    expect(s.network.proxies).toHaveLength(1);
    expect(s.network.defaultProxyId).toBe(created.id);
    const imported = await data<{ created: Array<{ id: string; name: string }> }>(
      'proxies.import',
      {
        proxies: [
          { name: 'One', protocol: 'http', host: 'one.local', port: 1 },
          { name: 'Two', protocol: 'https', host: 'two.local', port: 2 },
        ],
      },
    );
    expect(imported.created.map((p) => p.name)).toEqual(['One', 'Two']);
    expect((await error('proxies.import', { proxies: [] })).code).toBe('VALIDATION_ERROR');
    expect(await data('proxies.delete', { id: created.id })).toBeNull();
    expect((await error('proxies.delete', { id: created.id })).code).toBe('NOT_FOUND');
    // Bulk delete is all or nothing: one unknown id deletes none.
    const [one, two] = imported.created;
    expect((await error('proxies.deleteMany', { ids: [one!.id, 'missing'] })).code).toBe(
      'NOT_FOUND',
    );
    expect(
      (await data<{ network: { proxies: unknown[] } }>('settings.get')).network.proxies,
    ).toHaveLength(2);
    expect((await error('proxies.deleteMany', { ids: [] })).code).toBe('VALIDATION_ERROR');
    expect(await data('proxies.deleteMany', { ids: [one!.id, two!.id] })).toEqual({ deleted: 2 });
    const after = await data<{ network: { proxies: unknown[]; defaultProxyId?: string } }>(
      'settings.get',
    );
    expect(after.network.proxies).toEqual([]);
    expect(after.network.defaultProxyId).toBeUndefined();
  });

  it('maps AppFailure to its own code and message', () => {
    const f = new AppFailure('CONFLICT', 'x', { a: 1 });
    expect(f.toAppError()).toEqual({ code: 'CONFLICT', message: 'x', details: { a: 1 } });
  });
});

describe('start-up error channels', () => {
  beforeEach(() => {
    build();
  });

  it('report no start-up error and refuse a database reset in normal mode', async () => {
    expect(await data('app.getStartupError')).toBeNull();
    expect((await error('app.resetDatabase')).code).toBe('UNSUPPORTED');
  });

  it('open the logs folder and restart through the platform', async () => {
    await data('app.openLogs');
    await data('app.restart');
    expect(platform.opened).toEqual(['logs', 'restart']);
  });

  it('serve only the error screen in fatal mode', async () => {
    const fatalIpc = new FakeIpcMain();
    const done: string[] = [];
    const router = new IpcRouter({
      senders: {
        isAppFrame: (u) => u.startsWith('file:///app/out/renderer/app/'),
        isCaptureToolbar: () => false,
      },
    });
    const startupError = {
      kind: 'database' as const,
      title: 'No database',
      message: 'It broke.',
      details: 'MigrationError: x',
    };
    registerFatalHandlers(router, {
      error: startupError,
      platform: {
        appInfo: platform.appInfo,
        openLogs: async () => void done.push('logs'),
        restart: () => void done.push('restart'),
      },
      resetDatabase: () => void done.push('reset'),
    });
    router.attach(fatalIpc);
    const invoke = (channel: string) => fatalIpc.invoke(appEvent, channel, undefined);
    expect(await invoke('app.getStartupError')).toEqual({ ok: true, data: startupError });
    expect(await invoke('app.resetDatabase')).toEqual({ ok: true, data: null });
    expect(done).toEqual(['reset']);
    const settings = await invoke('settings.get');
    expect(settings.ok ? null : settings.error.code).toBe('UNSUPPORTED');
  });
});
