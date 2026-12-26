import {
  builtinPresetId,
  defaultPresetOptions,
  defaultSettings,
  type JobType,
  type AppError,
  type JobAsset,
  type JobLog,
  type JobOutput,
  type Preset,
  toPublicSettings,
  type JobDTO,
  type Result,
  type Settings,
  type StartupError,
} from '@scrapper/contracts';

const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function deepMergeForTests<T>(base: T, patch: Record<string, unknown>): T {
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(patch)) {
    out[k] = isPlain(v) && isPlain(out[k]) ? deepMergeForTests(out[k], v) : v;
  }
  return out as T;
}

/** Throw from a handler to answer `{ok:false}`. */
export class FakeFailure extends Error {
  constructor(
    readonly code: AppError['code'],
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export interface FakeApi {
  presets: Preset[];
  outputs: Record<string, JobOutput[]>;
  assets: Record<string, JobAsset[]>;
  logs: Record<string, JobLog[]>;
  calls: Array<{ channel: string; input: unknown }>;
  settings: Settings;
  jobs: JobDTO[];
  startupError: StartupError | null;
  emit(event: string, payload: unknown): void;
  /** Override a channel's response. */
  handlers: Record<string, (input: unknown) => unknown>;
}

/** Installs a fake `window.api` that answers like the main process. */
export function installFakeApi(
  opts: { onboarded?: boolean; startupError?: StartupError } = {},
): FakeApi {
  const stored = defaultSettings({
    documentsDir: 'C:\\Users\\me\\Documents',
    chromeMajor: '156',
    pathSep: '\\',
  });
  stored.general.confirmResponsibleUse = opts.onboarded ?? true;
  const listeners = new Map<string, Set<(p: unknown) => void>>();
  const api: FakeApi = {
    calls: [],
    presets: [],
    outputs: {},
    assets: {},
    logs: {},
    settings: toPublicSettings(stored),
    jobs: [],
    startupError: opts.startupError ?? null,
    emit: (event, payload) => listeners.get(event)?.forEach((l) => l(payload)),
    handlers: {},
  };
  const answer = (channel: string, input: unknown): unknown => {
    const custom = api.handlers[channel];
    if (custom) return custom(input);
    switch (channel) {
      case 'app.getStartupError':
        return api.startupError;
      case 'app.getInfo':
        return {
          version: '2.0.0',
          platform: 'win32',
          arch: 'x64',
          userDataDir: 'C:\\ud',
          systemLanguages: ['en-US'],
          logsDir: 'C:\\ud\\logs',
        };
      case 'settings.get':
        return api.settings;
      case 'settings.update': {
        const { section, patch } = input as {
          section: keyof Settings;
          patch: Record<string, unknown>;
        };
        api.settings = {
          ...api.settings,
          [section]: deepMergeForTests(api.settings[section], patch),
        };
        return api.settings;
      }
      // Saved proxies: kept in api.settings like main does; passwords become a flag.
      case 'proxies.create': {
        const { password, ...fields } = input as Record<string, unknown> & { password?: string };
        const proxy = {
          name: '',
          ...fields,
          id: `proxy-${api.settings.network.proxies.length + 1}`,
          hasPassword: Boolean(password),
        } as Settings['network']['proxies'][number];
        const first = api.settings.network.proxies.length === 0;
        api.settings = {
          ...api.settings,
          network: {
            ...api.settings.network,
            proxies: [...api.settings.network.proxies, proxy],
            ...(first ? { defaultProxyId: proxy.id } : {}),
          },
        };
        return proxy;
      }
      case 'proxies.import': {
        const { proxies } = input as { proxies: unknown[] };
        return { created: proxies.map((p) => answer('proxies.create', p)) };
      }
      case 'proxies.update': {
        const { id, password, username, ...fields } = input as Record<string, unknown> & {
          id: string;
          password?: string | null;
          username?: string | null;
        };
        let updated: unknown;
        const proxies = api.settings.network.proxies.map((p) => {
          if (p.id !== id) return p;
          const next = { ...p, ...fields } as typeof p;
          if (username === null) delete next.username;
          else if (username !== undefined) next.username = username;
          if (password !== undefined) next.hasPassword = password !== null;
          // Like main: a new address or login means the proxy may exit elsewhere.
          const moved = (['protocol', 'host', 'port', 'username'] as const).some(
            (k) => next[k] !== p[k],
          );
          if (moved || password !== undefined) delete next.location;
          updated = next;
          return next;
        });
        api.settings = { ...api.settings, network: { ...api.settings.network, proxies } };
        return updated;
      }
      case 'proxies.deleteMany': {
        const ids = new Set((input as { ids: string[] }).ids);
        const { defaultProxyId, ...network } = api.settings.network;
        api.settings = {
          ...api.settings,
          network: {
            ...network,
            proxies: network.proxies.filter((p) => !ids.has(p.id)),
            ...(defaultProxyId && !ids.has(defaultProxyId) ? { defaultProxyId } : {}),
          },
        };
        return { deleted: ids.size };
      }
      case 'proxies.delete': {
        const { id } = input as { id: string };
        const { defaultProxyId, ...network } = api.settings.network;
        api.settings = {
          ...api.settings,
          network: {
            ...network,
            proxies: network.proxies.filter((p) => p.id !== id),
            ...(defaultProxyId && defaultProxyId !== id ? { defaultProxyId } : {}),
          },
        };
        return null;
      }
      case 'jobs.list': {
        const f = (input ?? {}) as { type?: string; status?: string[]; limit?: number };
        const items = api.jobs
          .filter(
            (j) => (!f.type || j.type === f.type) && (!f.status || f.status.includes(j.status)),
          )
          .slice(0, f.limit ?? 50);
        return { items, total: items.length };
      }
      case 'updates.check':
        return { available: false };
      // Like main: the built-in Default first (starting unless a custom preset is), then the rest.
      case 'presets.list': {
        const type = (input as { type: JobType }).type;
        const custom = api.presets.filter((p) => p.type === type);
        return [
          {
            id: builtinPresetId(type),
            type,
            name: 'Default',
            options: defaultPresetOptions(type),
            builtIn: true,
            isStart: !custom.some((p) => p.isStart),
            createdAt: 0,
            updatedAt: 0,
          },
          // Copies, like IPC: the renderer never shares objects with main.
          ...custom.map((p) => structuredClone(p)),
        ];
      }
      case 'presets.create': {
        const i = input as Pick<Preset, 'type' | 'name' | 'options'> & { isStart?: boolean };
        if (i.name.toLowerCase() === 'default' || api.presets.some((p) => p.name === i.name)) {
          throw new FakeFailure('CONFLICT', 'A preset with this name already exists', {
            issues: [{ path: ['name'], message: 'A preset with this name already exists' }],
          });
        }
        const preset: Preset = {
          id: `P${api.presets.length + 1}`,
          type: i.type,
          name: i.name,
          options: i.options,
          builtIn: false,
          isStart: Boolean(i.isStart),
          createdAt: 1,
          updatedAt: 1,
        };
        api.presets.push(preset);
        return preset;
      }
      case 'presets.update': {
        const i = input as {
          id: string;
          name?: string;
          options?: Preset['options'];
          isStart?: boolean;
        };
        const builtin = (['scrape', 'uniqueize'] as const).find((t) => builtinPresetId(t) === i.id);
        if (builtin) {
          if (i.isStart) for (const p of api.presets) if (p.type === builtin) p.isStart = false;
          return (answer('presets.list', { type: builtin }) as Preset[])[0];
        }
        const p = api.presets.find((x) => x.id === i.id)!;
        if (i.isStart) for (const x of api.presets) if (x.type === p.type) x.isStart = false;
        Object.assign(p, {
          ...(i.name !== undefined ? { name: i.name } : {}),
          ...(i.options !== undefined ? { options: structuredClone(i.options) } : {}),
          ...(i.isStart !== undefined ? { isStart: i.isStart } : {}),
        });
        return structuredClone(p);
      }
      case 'presets.delete':
        api.presets = api.presets.filter((p) => p.id !== (input as { id: string }).id);
        return null;
      case 'validate.url': {
        const raw = (input as { url: string }).url.trim();
        const withScheme = /^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`;
        let u: URL;
        try {
          u = new URL(withScheme);
        } catch {
          throw new FakeFailure('VALIDATION_ERROR', 'Invalid URL', {
            issues: [{ path: ['url'], message: 'bad' }],
          });
        }
        if (
          !/^https?:$/.test(u.protocol) ||
          (!u.hostname.includes('.') && u.hostname !== 'localhost')
        ) {
          throw new FakeFailure('VALIDATION_ERROR', 'Invalid URL', {
            issues: [{ path: ['url'], message: 'bad' }],
          });
        }
        return { normalized: u.href, host: u.host };
      }
      case 'validate.existing': {
        // Anything named "taken…" already exists.
        const paths = (input as { paths: string[] }).paths;
        return { existing: paths.filter((p) => /[\\/]taken[^\\/]*$/.test(p)) };
      }
      case 'validate.directory': {
        const path = (input as { path: string }).path;
        // 'missing': gone and can't be created; 'new-folder': missing, the job creates it.
        const exists = !path.includes('missing') && !path.includes('new-folder');
        const writable = exists && !path.includes('readonly');
        return { exists, writable, creatable: writable || path.includes('new-folder') };
      }
      case 'jobs.createScrape': {
        const i = input as { url: string; mode: 'static' | 'interactive'; outputDir: string };
        const job = {
          id: `J${api.jobs.length + 1}`,
          type: 'scrape',
          mode: i.mode,
          status: 'queued',
          title: new URL(i.url).host,
          input,
          options: {},
          createdAt: Date.now(),
        } as JobDTO;
        api.jobs.unshift(job);
        return { job };
      }
      case 'jobs.get': {
        const id = (input as { id: string }).id;
        const job = api.jobs.find((j) => j.id === id);
        if (!job) throw new FakeFailure('NOT_FOUND', 'This job no longer exists.');
        return { job, outputs: api.outputs[id] ?? [] };
      }
      case 'jobs.assets': {
        const { id, status } = input as { id: string; status?: string[] };
        const all = api.assets[id] ?? [];
        const items = status ? all.filter((a) => status.includes(a.status)) : all;
        const count = (st: string) => all.filter((a) => a.status === st).length;
        return {
          items,
          counts: {
            total: all.length,
            downloaded: count('downloaded'),
            failed: count('failed'),
            skipped: count('skipped'),
            pending: count('pending'),
          },
        };
      }
      case 'jobs.logs':
        return { items: api.logs[(input as { id: string }).id] ?? [] };
      case 'jobs.cancel': {
        const job = api.jobs.find((j) => j.id === (input as { id: string }).id)!;
        return { job };
      }
      case 'dialog.pickDirectory':
        return { path: 'D:\\Out' };
      default:
        return null;
    }
  };
  window.api = {
    platform: 'win32',
    // Tests attach the path as `file.path`, like the old Electron File API.
    pathForFile: (file: File) => (file as File & { path?: string }).path ?? '',
    invoke: async <T>(channel: string, input?: unknown): Promise<Result<T>> => {
      api.calls.push({ channel, input });
      try {
        return { ok: true, data: answer(channel, input) as T };
      } catch (e) {
        if (e instanceof FakeFailure) {
          return {
            ok: false,
            error: {
              code: e.code,
              message: e.message,
              ...(e.details ? { details: e.details } : {}),
            },
          };
        }
        return {
          ok: false,
          error: { code: 'INTERNAL', message: e instanceof Error ? e.message : String(e) },
        };
      }
    },
    on: (event, handler) => {
      const set = listeners.get(event) ?? new Set();
      set.add(handler);
      listeners.set(event, set);
      return () => set.delete(handler);
    },
  };
  return api;
}
