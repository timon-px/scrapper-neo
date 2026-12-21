import {
  defaultSettings,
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

export interface FakeApi {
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
          edition: 'full',
          platform: 'win32',
          arch: 'x64',
          userDataDir: 'C:\\ud',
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
      case 'jobs.list':
        return { items: api.jobs, nextCursor: null, total: api.jobs.length };
      case 'dialog.pickDirectory':
        return { path: 'D:\\Out' };
      default:
        return null;
    }
  };
  window.api = {
    platform: 'win32',
    invoke: async <T>(channel: string, input?: unknown): Promise<Result<T>> => {
      api.calls.push({ channel, input });
      try {
        return { ok: true, data: answer(channel, input) as T };
      } catch (e) {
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
