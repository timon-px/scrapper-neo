import { describe, expect, it } from 'vitest';
import {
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
    expect(s.network.proxy.enabled).toBe(false);
    expect(s.scrape).toMatchObject({
      defaultMode: 'static',
      stripTrackers: true,
      replaceLinks: false,
      linkPlaceholder: '{offer}',
      computedStyles: false,
    });
    expect(s.uniqueize.transforms).toEqual({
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
    expect(s.uniqueize.onCollision).toBe('overwrite');
    expect(s.experimental.textRewrite).toMatchObject({
      enabled: false,
      lang: 'en',
      timeoutMs: 120000,
    });
  });

  it('rejects a proxy port outside 1–65535', () => {
    const base = NetworkSettings.parse({});
    expect(NetworkSettings.safeParse({ ...base, proxy: { ...base.proxy, port: 0 } }).success).toBe(
      false,
    );
    expect(
      NetworkSettings.safeParse({ ...base, proxy: { ...base.proxy, port: 65536 } }).success,
    ).toBe(false);
    expect(
      NetworkSettings.safeParse({ ...base, proxy: { ...base.proxy, port: 3128 } }).success,
    ).toBe(true);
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
    s.network.proxy.passwordEnc = 'c2VjcmV0';
    s.experimental.textRewrite.authTokenEnc = 'dG9rZW4=';
    const pub = toPublicSettings(s);
    const json = JSON.stringify(pub);
    expect(json).not.toContain('c2VjcmV0');
    expect(json).not.toContain('dG9rZW4=');
    expect(pub.network.proxy.hasPassword).toBe(true);
    expect(pub.experimental.textRewrite.hasToken).toBe(true);
  });
});
