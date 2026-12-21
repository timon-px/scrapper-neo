import {
  ExperimentalSettings,
  GeneralSettings,
  NetworkSettings,
  ScrapeSettings,
  SETTINGS_SECTIONS,
  StoredSettings,
  toPublicSettings,
  UiSettings,
  UniqueizeSettings,
  type SecretKey,
  type Settings,
  type SettingsSection,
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

/** Removes encrypted fields from a patch: secrets only change through `setSecret`. */
function stripSecrets(section: SettingsSection, patch: Plain): Plain {
  const copy = JSON.parse(JSON.stringify(patch)) as Plain;
  if (section === 'network' && isPlain(copy.proxy)) {
    delete copy.proxy.passwordEnc;
    delete copy.proxy.hasPassword;
  }
  if (section === 'experimental' && isPlain(copy.textRewrite)) {
    delete copy.textRewrite.authTokenEnc;
    delete copy.textRewrite.hasToken;
  }
  return copy;
}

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
    for (const section of SETTINGS_SECTIONS) {
      const raw = byKey.get(section);
      if (raw === undefined) continue;
      try {
        const merged = deepMerge(out[section] as Plain, JSON.parse(raw) as Plain);
        const parsed = SECTION_SCHEMAS[section].safeParse(merged);
        if (parsed.success) out[section] = parsed.data;
        else this.deps.warn?.(`Invalid stored settings for "${section}"; using defaults`);
      } catch {
        this.deps.warn?.(`Unreadable stored settings for "${section}"; using defaults`);
      }
    }
    return StoredSettings.parse(out);
  }

  private save(section: SettingsSection, value: unknown): void {
    const valueJson = JSON.stringify(value);
    const updatedAt = this.now();
    this.db
      .insert(settingsTable)
      .values({ key: section, valueJson, updatedAt })
      .onConflictDoUpdate({ target: settingsTable.key, set: { valueJson, updatedAt } })
      .run();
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

  reset(section: SettingsSection): Settings {
    this.save(section, structuredClone(this.deps.defaults[section]));
    return this.get();
  }

  setSecret(key: SecretKey, value: string | null): void {
    let encoded: string | undefined;
    if (value !== null && value !== '') {
      if (!this.deps.cipher.isAvailable()) {
        fail(
          'UNSUPPORTED',
          "Secure storage isn't available on this system, so the secret can't be saved.",
        );
      }
      encoded = this.deps.cipher.encrypt(value);
    }
    if (key === 'proxyPassword') {
      const network = structuredClone(this.current.network);
      if (encoded) network.proxy.passwordEnc = encoded;
      else delete network.proxy.passwordEnc;
      this.save('network', network);
    } else {
      const experimental = structuredClone(this.current.experimental);
      if (encoded) experimental.textRewrite.authTokenEnc = encoded;
      else delete experimental.textRewrite.authTokenEnc;
      this.save('experimental', experimental);
    }
  }

  /** Decrypted secret, or undefined when absent or undecryptable. */
  getSecret(key: SecretKey): string | undefined {
    const enc =
      key === 'proxyPassword'
        ? this.current.network.proxy.passwordEnc
        : this.current.experimental.textRewrite.authTokenEnc;
    if (!enc) return undefined;
    try {
      return this.deps.cipher.decrypt(enc);
    } catch {
      this.deps.warn?.(`The stored ${key} could not be decrypted`);
      return undefined;
    }
  }

  /** EngineSettings: network settings with the decrypted proxy password (never logged). */
  engineNetSettings(): EngineNetSettings {
    const { passwordEnc: _enc, ...proxy } = this.current.network.proxy;
    const password = this.getSecret('proxyPassword');
    return {
      ...this.current.network,
      proxy: { ...proxy, ...(password ? { password } : {}) },
    };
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
    return [this.getSecret('proxyPassword'), this.getSecret('textRewriteToken')].filter(
      (v): v is string => Boolean(v),
    );
  }

  /** Settings for export: secrets removed. */
  exportable(): Record<SettingsSection, unknown> {
    const s = this.getStored();
    delete s.network.proxy.passwordEnc;
    delete s.experimental.textRewrite.authTokenEnc;
    return s;
  }

  /** Replaces sections from an import, keeping the stored secrets. */
  importSections(data: Partial<Record<SettingsSection, unknown>>): void {
    for (const section of SETTINGS_SECTIONS) {
      if (data[section] === undefined) continue;
      const patch = isPlain(data[section]) ? (data[section] as Plain) : {};
      const parsed = SECTION_SCHEMAS[section].safeParse(
        deepMerge(
          structuredClone(this.deps.defaults[section]) as unknown as Plain,
          stripSecrets(section, patch),
        ),
      );
      if (!parsed.success) continue;
      const value = parsed.data as Record<string, unknown>;
      if (section === 'network' && this.current.network.proxy.passwordEnc) {
        (value.proxy as Plain).passwordEnc = this.current.network.proxy.passwordEnc;
      }
      if (section === 'experimental' && this.current.experimental.textRewrite.authTokenEnc) {
        (value.textRewrite as Plain).authTokenEnc =
          this.current.experimental.textRewrite.authTokenEnc;
      }
      this.save(section, value);
    }
  }
}
