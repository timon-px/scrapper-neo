import { randomUUID } from 'node:crypto';
import {
  ExperimentalSettings,
  MAX_SAVED_PROXIES,
  GeneralSettings,
  NetworkSettings,
  ProxyFields,
  SavedProxy,
  ScrapeSettings,
  SETTINGS_SECTIONS,
  StoredSettings,
  toPublicSettings,
  UiSettings,
  UniqueizeSettings,
  type ProxyInput,
  type ProxyLocation,
  type PublicProxy,
  type SecretKey,
  type Settings,
  type SettingsSection,
  type UsedProxy,
} from '@scrapper/contracts';
import type { EngineNetSettings, TextRewriteConfig } from '@scrapper/engine';
import { isAllowedEndpoint } from '@scrapper/engine';
import type { z } from 'zod';
import type { Db } from '../db';
import { settings as settingsTable } from '../db/schema';
import { fail, zodIssues } from '../errors';

/** safeStorage abstraction (main only). */
export interface SecretCipher {
  isAvailable(): boolean;
  encrypt(plain: string): string;
  decrypt(encoded: string): string;
}

export interface SettingsDeps {
  defaults: StoredSettings;
  cipher: SecretCipher;
  now?: () => number;
  /** Ids of new saved proxies (default: random UUIDs). */
  newId?: () => string;
  onChange?: (settings: Settings) => void;
  warn?: (message: string) => void;
}

const SECTION_SCHEMAS: Record<SettingsSection, z.ZodType> = {
  general: GeneralSettings,
  network: NetworkSettings,
  scrape: ScrapeSettings,
  uniqueize: UniqueizeSettings,
  experimental: ExperimentalSettings,
  ui: UiSettings,
};

type Plain = Record<string, unknown>;
const isPlain = (v: unknown): v is Plain =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Deep merge; `null` in a patch removes an optional key. Arrays replace. */
export function deepMerge(base: Plain, patch: Plain): Plain {
  const out: Plain = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete out[k];
    else if (isPlain(v) && isPlain(out[k])) out[k] = deepMerge(out[k], v);
    else out[k] = v;
  }
  return out;
}

/**
 * Removes encrypted fields from a patch: secrets only change through `setSecret`, and saved
 * proxies (which carry passwords) only through the proxy methods.
 */
function stripSecrets(section: SettingsSection, patch: Plain): Plain {
  const copy = JSON.parse(JSON.stringify(patch)) as Plain;
  if (section === 'network') {
    delete copy.proxies;
    delete copy.proxy;
  }
  if (section === 'experimental' && isPlain(copy.textRewrite)) {
    delete copy.textRewrite.authTokenEnc;
    delete copy.textRewrite.hasToken;
  }
  return copy;
}

/** The id of the proxy migrated from the single proxy of 2.0.3 and earlier. */
export const LEGACY_PROXY_ID = 'proxy-1';

/**
 * Before 2.0.4 the network section held one proxy (`proxy: { enabled, protocol, host, … }`).
 * It becomes the first saved proxy, and the default when it was enabled.
 */
export function migrateLegacyProxy(network: Plain): Plain {
  const legacy = network.proxy;
  if (!('proxy' in network)) return network;
  const { proxy: _legacy, ...rest } = network;
  if (!isPlain(legacy) || typeof legacy.host !== 'string' || !legacy.host.trim()) return rest;
  if (Array.isArray(rest.proxies) && rest.proxies.length > 0) return rest;
  const migrated = SavedProxy.safeParse({
    id: LEGACY_PROXY_ID,
    name: '',
    protocol: legacy.protocol ?? 'http',
    host: legacy.host,
    port: legacy.port ?? 8080,
    ...(typeof legacy.username === 'string' && legacy.username
      ? { username: legacy.username }
      : {}),
    ...(typeof legacy.passwordEnc === 'string' ? { passwordEnc: legacy.passwordEnc } : {}),
  });
  if (!migrated.success) return rest;
  return {
    ...rest,
    proxies: [migrated.data],
    ...(legacy.enabled === true ? { defaultProxyId: LEGACY_PROXY_ID } : {}),
  };
}

/** `proxies.update`: absent fields stay; `null` removes the username or password. */
export interface ProxyUpdate {
  name?: string | undefined;
  protocol?: ProxyFields['protocol'] | undefined;
  host?: string | undefined;
  port?: number | undefined;
  username?: string | null | undefined;
  password?: string | null | undefined;
}

const publicProxy = ({ passwordEnc, ...p }: SavedProxy): PublicProxy => ({
  ...p,
  hasPassword: Boolean(passwordEnc),
});

const MISSING_PROXY = 'This proxy no longer exists. Choose another one.';

export class SettingsService {
  private current: StoredSettings;
  private readonly now: () => number;

  constructor(
    private readonly db: Db,
    private readonly deps: SettingsDeps,
  ) {
    this.now = deps.now ?? Date.now;
    this.current = this.load();
  }

  /** Reads every section; invalid stored JSON is logged and replaced with the default. */
  private load(): StoredSettings {
    const rows = this.db.select().from(settingsTable).all();
    const byKey = new Map(rows.map((r) => [r.key, r.valueJson]));
    const out = structuredClone(this.deps.defaults) as Record<SettingsSection, unknown>;
    let migrated = false;
    for (const section of SETTINGS_SECTIONS) {
      const raw = byKey.get(section);
      if (raw === undefined) continue;
      try {
        let stored = JSON.parse(raw) as Plain;
        if (section === 'network' && isPlain(stored) && 'proxy' in stored) {
          stored = migrateLegacyProxy(stored);
          migrated = true;
        }
        const merged = deepMerge(out[section] as Plain, stored);
        const parsed = SECTION_SCHEMAS[section].safeParse(merged);
        if (parsed.success) out[section] = parsed.data;
        else this.deps.warn?.(`Invalid stored settings for "${section}"; using defaults`);
      } catch {
        this.deps.warn?.(`Unreadable stored settings for "${section}"; using defaults`);
      }
    }
    const loaded = StoredSettings.parse(out);
    if (migrated) this.write('network', loaded.network);
    return loaded;
  }

  private write(section: SettingsSection, value: unknown): void {
    const valueJson = JSON.stringify(value);
    const updatedAt = this.now();
    this.db
      .insert(settingsTable)
      .values({ key: section, valueJson, updatedAt })
      .onConflictDoUpdate({ target: settingsTable.key, set: { valueJson, updatedAt } })
      .run();
  }

  private save(section: SettingsSection, value: unknown): void {
    this.write(section, value);
    (this.current as Record<SettingsSection, unknown>)[section] = value;
    this.deps.onChange?.(this.get());
  }

  get(): Settings {
    return toPublicSettings(this.current);
  }

  /** Full stored settings, encrypted secrets included (main process only). */
  getStored(): StoredSettings {
    return structuredClone(this.current);
  }

  update(section: SettingsSection, patch: Record<string, unknown>): Settings {
    const merged = deepMerge(
      this.current[section] as unknown as Plain,
      stripSecrets(section, patch),
    );
    const parsed = SECTION_SCHEMAS[section].safeParse(merged);
    if (!parsed.success) {
      fail('VALIDATION_ERROR', 'Some settings are not valid.', {
        issues: zodIssues(parsed.error.issues),
      });
    }
    if (section === 'network') {
      const net = parsed.data as StoredSettings['network'];
      if (net.defaultProxyId && !net.proxies.some((p) => p.id === net.defaultProxyId)) {
        fail('VALIDATION_ERROR', MISSING_PROXY, {
          issues: [{ path: ['defaultProxyId'], message: 'Unknown proxy' }],
        });
      }
    }
    if (section === 'experimental') {
      const tr = (parsed.data as StoredSettings['experimental']).textRewrite;
      if (tr.enabled && !isAllowedEndpoint(tr.endpoint)) {
        fail('VALIDATION_ERROR', 'Enter an https:// address for the text rewrite service.', {
          issues: [{ path: ['textRewrite', 'endpoint'], message: 'An https URL is required' }],
        });
      }
    }
    this.save(section, parsed.data);
    return this.get();
  }

  /** Resets a section; Network keeps the saved proxies (they are a list, not a setting). */
  reset(section: SettingsSection): Settings {
    const value = structuredClone(this.deps.defaults[section]);
    if (section === 'network') {
      (value as StoredSettings['network']).proxies = this.current.network.proxies;
    }
    this.save(section, value);
    return this.get();
  }

  private encrypt(value: string): string {
    if (!this.deps.cipher.isAvailable()) {
      fail(
        'UNSUPPORTED',
        "Secure storage isn't available on this system, so the secret can't be saved.",
      );
    }
    return this.deps.cipher.encrypt(value);
  }

  private decrypt(enc: string | undefined, what: string): string | undefined {
    if (!enc) return undefined;
    try {
      return this.deps.cipher.decrypt(enc);
    } catch {
      this.deps.warn?.(`The stored ${what} could not be decrypted`);
      return undefined;
    }
  }

  private saveProxies(proxies: SavedProxy[], defaultProxyId?: string): void {
    const network = structuredClone(this.current.network);
    network.proxies = proxies;
    if (defaultProxyId !== undefined) network.defaultProxyId = defaultProxyId;
    if (network.defaultProxyId && !proxies.some((p) => p.id === network.defaultProxyId)) {
      delete network.defaultProxyId;
    }
    this.save('network', network);
  }

  private proxy(id: string): SavedProxy {
    const p = this.current.network.proxies.find((x) => x.id === id);
    if (!p) fail('NOT_FOUND', MISSING_PROXY);
    return p;
  }

  private validProxy(value: unknown): SavedProxy {
    const parsed = SavedProxy.safeParse(value);
    if (!parsed.success) {
      fail('VALIDATION_ERROR', 'Some proxy fields are not valid.', {
        issues: zodIssues(parsed.error.issues),
      });
    }
    return parsed.data;
  }

  /** Saves a new proxy; the first one saved becomes the default. */
  createProxy(input: ProxyInput): PublicProxy {
    return this.createProxies([input])[0]!;
  }

  /**
   * Saves several proxies at once (bulk import): all of them or, when one is invalid or the list
   * would pass the limit, none. The first proxy ever saved becomes the default.
   */
  createProxies(inputs: ProxyInput[]): PublicProxy[] {
    const proxies = this.current.network.proxies;
    if (proxies.length + inputs.length > MAX_SAVED_PROXIES) {
      const room = MAX_SAVED_PROXIES - proxies.length;
      fail(
        'VALIDATION_ERROR',
        room > 0
          ? `You can save up to ${MAX_SAVED_PROXIES} proxies: ${room} more fit.`
          : `You can save up to ${MAX_SAVED_PROXIES} proxies.`,
      );
    }
    // Validate everything before encrypting anything.
    const valid = inputs.map(({ password, ...fields }) => ({
      proxy: this.validProxy({ ...fields, id: 'pending' }),
      password,
    }));
    const created = valid.map(({ proxy, password }) => {
      const p: SavedProxy = { ...proxy, id: (this.deps.newId ?? randomUUID)() };
      if (!p.username) delete p.username;
      if (password && p.username) p.passwordEnc = this.encrypt(password);
      return p;
    });
    this.saveProxies(
      [...proxies, ...created],
      proxies.length === 0 && !this.current.network.defaultProxyId ? created[0]?.id : undefined,
    );
    return created.map(publicProxy);
  }

  /** `username`/`password`: a string replaces it, `null` removes it, absent keeps it. */
  updateProxy(id: string, patch: ProxyUpdate): PublicProxy {
    const current = this.proxy(id);
    const { password, username, ...fields } = patch;
    const next: Plain = { ...current };
    for (const [k, v] of Object.entries(fields)) if (v !== undefined) next[k] = v;
    if (username === null || username === '') delete next.username;
    else if (username !== undefined) next.username = username;
    if (password === null || password === '') delete next.passwordEnc;
    else if (password !== undefined) next.passwordEnc = this.encrypt(password);
    // A new address or new credentials may exit somewhere else.
    const moved =
      (['protocol', 'host', 'port'] as const).some(
        (k) => fields[k] !== undefined && fields[k] !== current[k],
      ) ||
      (username !== undefined && (username || undefined) !== current.username) ||
      password !== undefined;
    if (moved) delete next.location;
    const proxy = this.validProxy(next);
    this.saveProxies(this.current.network.proxies.map((p) => (p.id === id ? proxy : p)));
    return publicProxy(proxy);
  }

  /** Stores where a saved proxy exits (after a successful test). */
  setProxyLocation(id: string, location: ProxyLocation): PublicProxy {
    const proxy = this.validProxy({ ...this.proxy(id), location });
    this.saveProxies(this.current.network.proxies.map((p) => (p.id === id ? proxy : p)));
    return publicProxy(proxy);
  }

  /** Deletes a saved proxy; when it was the default, new captures go direct. */
  deleteProxy(id: string): void {
    this.deleteProxies([id]);
  }

  /**
   * Deletes several proxies at once: all of them or, when one is not saved, none. Clears the
   * default when it is among them. Returns how many were deleted.
   */
  deleteProxies(ids: readonly string[]): number {
    for (const id of ids) this.proxy(id);
    const drop = new Set(ids);
    this.saveProxies(this.current.network.proxies.filter((p) => !drop.has(p.id)));
    return drop.size;
  }

  /** Fails when a capture names a proxy that is not saved. */
  assertProxy(id: string | undefined): void {
    if (id && !this.current.network.proxies.some((p) => p.id === id)) {
      fail('VALIDATION_ERROR', MISSING_PROXY, {
        issues: [{ path: ['proxyId'], message: 'Unknown proxy' }],
      });
    }
  }

  /** What a job records of the proxy it uses (no credentials); undefined without one. */
  usedProxy(id: string | undefined): UsedProxy | undefined {
    if (!id) return undefined;
    const p = this.proxy(id);
    return {
      name: p.name,
      protocol: p.protocol,
      host: p.host,
      port: p.port,
      ...(p.location ? { location: p.location } : {}),
    };
  }

  /** The id of the default proxy, if any. */
  defaultProxyId(): string | undefined {
    return this.current.network.defaultProxyId;
  }

  setSecret(key: SecretKey, value: string | null): void {
    const encoded = value !== null && value !== '' ? this.encrypt(value) : undefined;
    if (key === 'textRewriteToken') {
      const experimental = structuredClone(this.current.experimental);
      if (encoded) experimental.textRewrite.authTokenEnc = encoded;
      else delete experimental.textRewrite.authTokenEnc;
      this.save('experimental', experimental);
    }
  }

  /** Decrypted secret, or undefined when absent or undecryptable. */
  getSecret(key: SecretKey): string | undefined {
    return this.decrypt(this.current.experimental.textRewrite.authTokenEnc, key);
  }

  private withProxy(
    proxy: (ProxyFields & { password?: string | undefined }) | null,
  ): EngineNetSettings {
    const { proxies: _proxies, defaultProxyId: _default, ...net } = this.current.network;
    return {
      ...net,
      proxy: proxy
        ? {
            enabled: true,
            protocol: proxy.protocol,
            host: proxy.host,
            port: proxy.port,
            ...(proxy.username ? { username: proxy.username } : {}),
            ...(proxy.username && proxy.password ? { password: proxy.password } : {}),
          }
        : { enabled: false, protocol: 'http', host: '', port: 8080 },
    };
  }

  /**
   * Network settings for the engine with a saved proxy (decrypted password, never logged), or
   * direct without one. A proxy that was deleted fails.
   */
  engineNetSettings(proxyId: string | undefined): EngineNetSettings {
    if (!proxyId) return this.withProxy(null);
    const p = this.proxy(proxyId);
    return this.withProxy({ ...p, password: this.decrypt(p.passwordEnc, 'proxy password') });
  }

  /** Network settings with the default proxy (text rewrite and other non-capture requests). */
  defaultNetSettings(): EngineNetSettings {
    const id = this.current.network.defaultProxyId;
    return this.engineNetSettings(
      id && this.current.network.proxies.some((p) => p.id === id) ? id : undefined,
    );
  }

  /**
   * SET proxy test: a saved proxy, or the dialog's unsaved fields; a draft without a password
   * uses the saved password of `id`.
   */
  proxyTestSettings(opts: {
    id?: string | undefined;
    draft?: ProxyInput | undefined;
  }): EngineNetSettings {
    if (!opts.draft) {
      if (!opts.id) fail('VALIDATION_ERROR', 'Choose a proxy to test.');
      return this.engineNetSettings(opts.id);
    }
    const draft = ProxyFields.safeParse(opts.draft);
    if (!draft.success) {
      fail('VALIDATION_ERROR', 'Some proxy fields are not valid.', {
        issues: zodIssues(draft.error.issues),
      });
    }
    const saved = opts.id ? this.proxy(opts.id) : undefined;
    const password =
      opts.draft.password || this.decrypt(saved?.passwordEnc, 'proxy password') || undefined;
    return this.withProxy({ ...draft.data, password });
  }

  /** The text-rewrite config when Experimental → text rewrite is enabled. */
  textRewriteConfig(opts: { ignoreEnabled?: boolean } = {}): TextRewriteConfig | undefined {
    const tr = this.current.experimental.textRewrite;
    if ((!tr.enabled && !opts.ignoreEnabled) || !tr.endpoint) return undefined;
    const token = this.getSecret('textRewriteToken');
    return {
      endpoint: tr.endpoint,
      lang: tr.lang,
      timeoutMs: tr.timeoutMs,
      ...(tr.authHeaderName ? { authHeaderName: tr.authHeaderName } : {}),
      ...(token ? { authToken: token } : {}),
    };
  }

  /** Every decrypted secret (for log redaction). */
  secretValues(): string[] {
    return [
      ...this.current.network.proxies.map((p) => this.decrypt(p.passwordEnc, 'proxy password')),
      this.getSecret('textRewriteToken'),
    ].filter((v): v is string => Boolean(v));
  }

  /** Settings for export: secrets removed. */
  exportable(): Record<SettingsSection, unknown> {
    const s = this.getStored();
    for (const p of s.network.proxies) delete p.passwordEnc;
    delete s.experimental.textRewrite.authTokenEnc;
    return s;
  }

  /** Replaces sections from an import, keeping the stored secrets. */
  importSections(data: Partial<Record<SettingsSection, unknown>>): void {
    for (const section of SETTINGS_SECTIONS) {
      if (data[section] === undefined) continue;
      let patch = isPlain(data[section]) ? (data[section] as Plain) : {};
      // Saved proxies come from the file without passwords; ones already saved keep theirs.
      let proxies: SavedProxy[] | undefined;
      if (section === 'network') {
        patch = migrateLegacyProxy(patch);
        if (Array.isArray(patch.proxies)) {
          proxies = patch.proxies
            .map((p) => SavedProxy.safeParse(isPlain(p) ? { ...p, passwordEnc: undefined } : p))
            .filter((r) => r.success)
            .map((r) => {
              const enc = this.current.network.proxies.find((c) => c.id === r.data.id)?.passwordEnc;
              const { passwordEnc: _none, ...p } = r.data;
              return enc ? { ...p, passwordEnc: enc } : p;
            })
            .slice(0, MAX_SAVED_PROXIES);
        }
      }
      const parsed = SECTION_SCHEMAS[section].safeParse(
        deepMerge(
          structuredClone(this.deps.defaults[section]) as unknown as Plain,
          stripSecrets(section, patch),
        ),
      );
      if (!parsed.success) continue;
      const value = parsed.data as Record<string, unknown>;
      if (section === 'network') {
        const net = value as StoredSettings['network'];
        net.proxies = proxies ?? this.current.network.proxies;
        if (net.defaultProxyId && !net.proxies.some((p) => p.id === net.defaultProxyId)) {
          delete net.defaultProxyId;
        }
      }
      if (section === 'experimental' && this.current.experimental.textRewrite.authTokenEnc) {
        (value.textRewrite as Plain).authTokenEnc =
          this.current.experimental.textRewrite.authTokenEnc;
      }
      this.save(section, value);
    }
  }
}
