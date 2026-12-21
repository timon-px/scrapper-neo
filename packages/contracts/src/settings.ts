import { z } from 'zod';

const MiB = 1024 * 1024;

export const TransformFlags = z.object({
  ogMeta: z.boolean().default(true),
  dataAttr: z.boolean().default(true),
  imgAlt: z.boolean().default(true),
  cacheBust: z.boolean().default(true),
  colorJitter: z.boolean().default(true),
  classSalt: z.boolean().default(true),
  hiddenDivs: z.boolean().default(true),
  consoleMarker: z.boolean().default(true),
  replaceLinks: z.boolean().default(false),
  homoglyphs: z.boolean().default(false),
  textRewrite: z.boolean().default(false),
});
export type TransformFlags = z.infer<typeof TransformFlags>;

export const LinkPlaceholder = z.string().min(1).max(200);

export const GeneralSettings = z.object({
  defaultOutputDir: z.string().default(''),
  afterJob: z.enum(['notify', 'openFolder', 'nothing']).default('notify'),
  historyLimit: z.number().int().min(50).max(5000).default(500),
  maxConcurrentJobs: z.number().int().min(1).max(4).default(2),
  theme: z.enum(['system', 'light', 'dark']).default('system'),
  confirmResponsibleUse: z.boolean().default(false),
});

export const ProxyProtocol = z.enum(['http', 'https', 'socks5']);
export type ProxyProtocol = z.infer<typeof ProxyProtocol>;

export const ProxySettings = z.object({
  enabled: z.boolean().default(false),
  protocol: ProxyProtocol.default('http'),
  host: z.string().max(255).default(''),
  port: z.number().int().min(1).max(65535).default(8080),
  username: z.string().max(255).optional(),
  /** safeStorage-encrypted, base64. Main process only; never sent to the renderer. */
  passwordEnc: z.string().optional(),
});

export const NetworkSettings = z.object({
  userAgent: z.string().default(''),
  timeoutMs: z.number().int().min(5000).max(120000).default(30000),
  connectTimeoutMs: z.number().int().min(1000).max(60000).default(10000),
  retries: z.number().int().min(0).max(5).default(2),
  maxConcurrentDownloads: z.number().int().min(1).max(32).default(8),
  maxPerHost: z.number().int().min(1).max(16).default(4),
  maxDocumentBytes: z
    .number()
    .int()
    .min(1 * MiB)
    .max(1024 * MiB)
    .default(50 * MiB),
  maxAssetBytes: z
    .number()
    .int()
    .min(1 * MiB)
    .max(4096 * MiB)
    .default(200 * MiB),
  sendReferer: z.boolean().default(true),
  proxy: ProxySettings.default(ProxySettings.parse({})),
});
export type NetworkSettings = z.infer<typeof NetworkSettings>;

export const ScrapeSettings = z.object({
  defaultMode: z.enum(['static', 'interactive']).default('static'),
  stripTrackers: z.boolean().default(true),
  replaceLinks: z.boolean().default(false),
  linkPlaceholder: LinkPlaceholder.default('{offer}'),
  computedStyles: z.boolean().default(false),
  folderNameTemplate: z.literal('host_timestamp').default('host_timestamp'),
});

export const UniqueizeSettings = z.object({
  transforms: TransformFlags.default(TransformFlags.parse({})),
  linkPlaceholder: LinkPlaceholder.default('{offer}'),
  outputDirMode: z.enum(['sameAsFirstInput', 'fixed']).default('sameAsFirstInput'),
  fixedOutputDir: z.string().optional(),
  onCollision: z.enum(['overwrite', 'suffix']).default('overwrite'),
});

export const TextRewriteSettings = z.object({
  enabled: z.boolean().default(false),
  endpoint: z.string().default(''),
  lang: z.string().min(1).max(20).default('en'),
  timeoutMs: z.number().int().min(1000).max(600000).default(120000),
  authHeaderName: z.string().max(100).optional(),
  authTokenEnc: z.string().optional(),
});

export const ExperimentalSettings = z.object({
  textRewrite: TextRewriteSettings.default(TextRewriteSettings.parse({})),
});

export const WindowBounds = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
  maximized: z.boolean(),
});

export type WindowBounds = z.infer<typeof WindowBounds>;

export const UiSettings = z.object({
  sidebarCollapsed: z.boolean().default(false),
  debugLogging: z.boolean().default(false),
  windowBounds: WindowBounds.optional(),
});

/** Stored settings shape (main process). Contains encrypted secrets. */
export const StoredSettings = z.object({
  general: GeneralSettings.default(GeneralSettings.parse({})),
  network: NetworkSettings.default(NetworkSettings.parse({})),
  scrape: ScrapeSettings.default(ScrapeSettings.parse({})),
  uniqueize: UniqueizeSettings.default(UniqueizeSettings.parse({})),
  experimental: ExperimentalSettings.default(ExperimentalSettings.parse({})),
  ui: UiSettings.default(UiSettings.parse({})),
});
export type StoredSettings = z.infer<typeof StoredSettings>;

export const SETTINGS_SECTIONS = [
  'general',
  'network',
  'scrape',
  'uniqueize',
  'experimental',
  'ui',
] as const;
export const SettingsSection = z.enum(SETTINGS_SECTIONS);
export type SettingsSection = z.infer<typeof SettingsSection>;

/** Settings as seen by the renderer: secrets replaced by `has*` flags. */
export type Settings = Omit<StoredSettings, 'network' | 'experimental'> & {
  network: Omit<StoredSettings['network'], 'proxy'> & {
    proxy: Omit<StoredSettings['network']['proxy'], 'passwordEnc'> & { hasPassword: boolean };
  };
  experimental: {
    textRewrite: Omit<StoredSettings['experimental']['textRewrite'], 'authTokenEnc'> & {
      hasToken: boolean;
    };
  };
};

export function toPublicSettings(s: StoredSettings): Settings {
  const { passwordEnc, ...proxy } = s.network.proxy;
  const { authTokenEnc, ...textRewrite } = s.experimental.textRewrite;
  return {
    ...s,
    network: { ...s.network, proxy: { ...proxy, hasPassword: Boolean(passwordEnc) } },
    experimental: { textRewrite: { ...textRewrite, hasToken: Boolean(authTokenEnc) } },
  };
}

export const SecretKey = z.enum(['proxyPassword', 'textRewriteToken']);
export type SecretKey = z.infer<typeof SecretKey>;

/** Builds the full default settings with platform-dependent values filled in. */
export function defaultSettings(platform: {
  documentsDir: string;
  chromeMajor: string;
  pathSep?: string;
}): StoredSettings {
  const s = StoredSettings.parse({});
  const sep = platform.pathSep ?? '/';
  s.general.defaultOutputDir = `${platform.documentsDir}${sep}Scrapper`;
  s.network.userAgent = defaultUserAgent(platform.chromeMajor);
  return s;
}

/** R4: Chrome-on-Windows UA with the bundled Chromium major. */
export function defaultUserAgent(chromeMajor: string): string {
  return `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeMajor}.0.0.0 Safari/537.36`;
}
