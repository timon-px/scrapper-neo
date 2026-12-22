import { describe, expect, it } from 'vitest';
import {
  builtinPresetId,
  defaultPresetOptions,
  sameOptions,
  DEFAULT_SCRAPE_OPTIONS,
  DEFAULT_UNIQUEIZE_OPTIONS,
  NetworkSettings,
  StoredSettings,
  defaultSettings,
  defaultUserAgent,
  toPublicSettings,
} from '../src';

describe('settings schema', () => {
  it('provides the documented defaults', () => {
    const s = StoredSettings.parse({});
    expect(s.general).toMatchObject({
      afterJob: 'notify',
      historyLimit: 500,
      maxConcurrentJobs: 2,
      theme: 'system',
      confirmResponsibleUse: false,
    });
    expect(s.network).toMatchObject({
      timeoutMs: 30000,
      connectTimeoutMs: 10000,
      retries: 2,
      maxConcurrentDownloads: 8,
      maxPerHost: 4,
      maxDocumentBytes: 50 * 1024 * 1024,
      maxAssetBytes: 200 * 1024 * 1024,
      sendReferer: true,
    });
    expect(s.network.proxies).toEqual([]);
    expect(s.network.defaultProxyId).toBeUndefined();
    expect(s.network.proxyRegionDisplay).toBe('code');
    expect(s.scrape).toEqual({ defaultMode: 'static', folderNameTemplate: 'host_timestamp' });
    expect(DEFAULT_SCRAPE_OPTIONS).toEqual({
      stripTrackers: true,
      replaceLinks: false,
      linkPlaceholder: '{offer}',
      computedStyles: false,
    });
    expect(DEFAULT_UNIQUEIZE_OPTIONS.transforms).toEqual({
      ogMeta: true,
      dataAttr: true,
      imgAlt: true,
      cacheBust: true,
      colorJitter: true,
      classSalt: true,
      hiddenDivs: true,
      consoleMarker: true,
      replaceLinks: false,
      homoglyphs: false,
      textRewrite: false,
    });
    expect(s.uniqueize.outputDirMode).toBe('sameAsFirstInput');
    expect(DEFAULT_UNIQUEIZE_OPTIONS.onCollision).toBe('overwrite');
    expect(s.experimental.textRewrite).toMatchObject({
      enabled: false,
      lang: 'en',
      timeoutMs: 120000,
    });
  });

  it('rejects a saved proxy port outside 1–65535 and a host with a scheme', () => {
    const proxy = { id: 'p1', protocol: 'http', host: 'proxy.local', port: 3128 };
    const ok = (p: object) => NetworkSettings.safeParse({ proxies: [p] }).success;
    expect(ok(proxy)).toBe(true);
    expect(ok({ ...proxy, port: 0 })).toBe(false);
    expect(ok({ ...proxy, port: 65536 })).toBe(false);
    expect(ok({ ...proxy, host: 'http://proxy.local' })).toBe(false);
  });

  it('enforces numeric bounds', () => {
    expect(NetworkSettings.safeParse({ retries: 6 }).success).toBe(false);
    expect(NetworkSettings.safeParse({ maxPerHost: 0 }).success).toBe(false);
  });

  it('fills platform defaults', () => {
    const s = defaultSettings({ documentsDir: 'C:/Users/me/Documents', chromeMajor: '140' });
    expect(s.general.defaultOutputDir).toBe('C:/Users/me/Documents/Scrapper');
    expect(s.network.userAgent).toBe(defaultUserAgent('140'));
    expect(s.network.userAgent).toContain('Chrome/140.0.0.0');
  });

  it('never exposes secrets in public settings', () => {
    const s = StoredSettings.parse({});
    s.network.proxies = [
      { id: 'p1', name: '', protocol: 'http', host: 'h', port: 1, passwordEnc: 'c2VjcmV0' },
    ];
    s.experimental.textRewrite.authTokenEnc = 'dG9rZW4=';
    const pub = toPublicSettings(s);
    const json = JSON.stringify(pub);
    expect(json).not.toContain('c2VjcmV0');
    expect(json).not.toContain('dG9rZW4=');
    expect(pub.network.proxies[0]!.hasPassword).toBe(true);
    expect(pub.experimental.textRewrite.hasToken).toBe(true);
  });
});

describe('presets', () => {
  it('compares option sets by value and hands out copies of the defaults', () => {
    expect(sameOptions({ a: 1, b: { c: true } }, { b: { c: true }, a: 1 })).toBe(true);
    expect(sameOptions({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameOptions({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(sameOptions(null, {})).toBe(false);
    const copy = defaultPresetOptions('uniqueize');
    expect(copy).toEqual(DEFAULT_UNIQUEIZE_OPTIONS);
    expect(copy).not.toBe(DEFAULT_UNIQUEIZE_OPTIONS);
    expect(builtinPresetId('scrape')).toBe('default-scrape');
  });
});
