import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { settings as settingsTable } from '../../src/main/db/schema';
import { AppFailure } from '../../src/main/errors';
import { DUPLICATE_PRESET } from '../../src/main/services/presets';
import { SettingsService, deepMerge } from '../../src/main/services/settings';
import { buildExport, parseImport } from '../../src/main/services/transfer';
import {
  createHarness,
  DEFAULTS,
  fakeCipher,
  SCRAPE_OPTIONS,
  UNIQUEIZE_OPTIONS,
  type Harness,
} from './helpers';

function failure(fn: () => unknown): AppFailure {
  try {
    fn();
  } catch (e) {
    if (e instanceof AppFailure) return e;
    throw e;
  }
  throw new Error('expected an AppFailure');
}

let h: Harness;
beforeEach(() => {
  h = createHarness();
});
afterEach(() => h.close());

describe('SettingsService', () => {
  it('returns defaults with secrets replaced by flags', () => {
    const s = h.settings.get();
    expect(s.general.defaultOutputDir).toBe('/docs/Scrapper');
    expect(s.network.userAgent).toContain('Chrome/140.0.0.0');
    expect(s.network.proxy.hasPassword).toBe(false);
    expect(s.experimental.textRewrite.hasToken).toBe(false);
  });

  it('deep-merges a patch, persists it and emits settings.changed', () => {
    h.settings.update('network', { proxy: { enabled: true, host: 'proxy.local', port: 3128 } });
    const reopened = new SettingsService(h.handle.db, { defaults: DEFAULTS, cipher: h.cipher });
    expect(reopened.get().network.proxy).toMatchObject({
      enabled: true,
      host: 'proxy.local',
      port: 3128,
      protocol: 'http',
    });
    expect(h.events.at(-1)?.event).toBe('settings.changed');
  });

  it('rejects out-of-range values with VALIDATION_ERROR and does not save (SET AC 1)', () => {
    const e = failure(() => h.settings.update('network', { proxy: { port: 70000 } }));
    expect(e.code).toBe('VALIDATION_ERROR');
    expect(e.details?.issues).toEqual([{ path: ['proxy', 'port'], message: expect.any(String) }]);
    expect(h.settings.get().network.proxy.port).toBe(8080);
    expect(h.handle.db.select().from(settingsTable).all()).toHaveLength(0);
    expect(failure(() => h.settings.update('general', { maxConcurrentJobs: 9 })).code).toBe(
      'VALIDATION_ERROR',
    );
  });

  it('requires an https endpoint when text rewrite is enabled', () => {
    expect(
      failure(() =>
        h.settings.update('experimental', {
          textRewrite: { enabled: true, endpoint: 'http://api.test' },
        }),
      ).code,
    ).toBe('VALIDATION_ERROR');
    h.settings.update('experimental', {
      textRewrite: { enabled: true, endpoint: 'https://api.test/rw', authHeaderName: 'X-Key' },
    });
    expect(h.settings.textRewriteConfig()).toEqual({
      endpoint: 'https://api.test/rw',
      lang: 'en',
      timeoutMs: 120000,
      authHeaderName: 'X-Key',
    });
  });

  it('stores secrets encrypted and never returns them (SET AC 2)', () => {
    h.settings.setSecret('proxyPassword', 'hunter22');
    h.settings.setSecret('textRewriteToken', 'tok-123');
    const pub = h.settings.get();
    expect(JSON.stringify(pub)).not.toContain('hunter22');
    expect(JSON.stringify(pub)).not.toContain('passwordEnc');
    expect(pub.network.proxy.hasPassword).toBe(true);
    expect(pub.experimental.textRewrite.hasToken).toBe(true);
    const raw = h.handle.db
      .select()
      .from(settingsTable)
      .all()
      .map((r) => r.valueJson)
      .join();
    expect(raw).not.toContain('hunter22');
    expect(h.settings.engineNetSettings().proxy.password).toBe('hunter22');
    expect(h.settings.secretValues().sort()).toEqual(['hunter22', 'tok-123']);
    // A patch can neither set nor clear an encrypted field.
    h.settings.update('network', { proxy: { passwordEnc: 'forged', hasPassword: false } });
    expect(h.settings.getSecret('proxyPassword')).toBe('hunter22');
    h.settings.setSecret('proxyPassword', null);
    expect(h.settings.get().network.proxy.hasPassword).toBe(false);
    expect(h.settings.engineNetSettings().proxy.password).toBeUndefined();
  });

  it('returns UNSUPPORTED when safe storage is unavailable', () => {
    const s = new SettingsService(h.handle.db, { defaults: DEFAULTS, cipher: fakeCipher(false) });
    expect(failure(() => s.setSecret('proxyPassword', 'x')).code).toBe('UNSUPPORTED');
    s.setSecret('proxyPassword', null);
  });

  it('replaces invalid stored JSON with defaults and warns', () => {
    h.handle.db
      .insert(settingsTable)
      .values([
        { key: 'general', valueJson: '{nope', updatedAt: 1 },
        { key: 'network', valueJson: JSON.stringify({ retries: 99 }), updatedAt: 1 },
        { key: 'scrape', valueJson: JSON.stringify({ stripTrackers: false }), updatedAt: 1 },
      ])
      .run();
    const warnings: string[] = [];
    const s = new SettingsService(h.handle.db, {
      defaults: DEFAULTS,
      cipher: h.cipher,
      warn: (m) => warnings.push(m),
    });
    expect(s.get().general.historyLimit).toBe(500);
    expect(s.get().network.retries).toBe(2);
    expect(s.get().scrape.stripTrackers).toBe(false);
    expect(warnings).toHaveLength(2);
  });

  it('upgrades older stored shapes by filling new keys with defaults', () => {
    h.handle.db
      .insert(settingsTable)
      .values({
        key: 'uniqueize',
        valueJson: JSON.stringify({ transforms: { ogMeta: false } }),
        updatedAt: 1,
      })
      .run();
    const s = new SettingsService(h.handle.db, { defaults: DEFAULTS, cipher: h.cipher });
    expect(s.get().uniqueize.transforms).toMatchObject({
      ogMeta: false,
      dataAttr: true,
      homoglyphs: false,
    });
    expect(s.get().uniqueize.onCollision).toBe('overwrite');
  });

  it('resets a section to defaults', () => {
    h.settings.update('general', { theme: 'dark' });
    expect(h.settings.reset('general').general.theme).toBe('system');
  });

  it('deepMerge removes keys set to null and replaces arrays', () => {
    expect(deepMerge({ a: { b: 1, c: 2 }, d: [1, 2] }, { a: { c: null }, d: [3] })).toEqual({
      a: { b: 1 },
      d: [3],
    });
  });
});

describe('FilterService', () => {
  it('seeds the built-in lists once', () => {
    const count = h.filters.list().length;
    expect(count).toBeGreaterThan(50);
    expect(h.filters.seed()).toBe(0);
    expect(h.filters.list().every((r) => r.builtin && r.enabled)).toBe(true);
    expect(h.filters.list('inline_keyword').every((r) => r.list === 'inline_keyword')).toBe(true);
  });

  it('creates, edits, disables and deletes custom rules', () => {
    const r = h.filters.create({ list: 'inline_keyword', value: 'myTracker(', note: 'ours' });
    expect(r).toMatchObject({ builtin: false, enabled: true, note: 'ours' });
    expect(
      failure(() => h.filters.create({ list: 'inline_keyword', value: 'myTracker(' })).code,
    ).toBe('CONFLICT');
    expect(h.filters.update({ id: r.id, value: 'otherTracker(', enabled: false }).value).toBe(
      'otherTracker(',
    );
    expect(h.filters.snapshot().inlineKeywords).not.toContain('otherTracker(');
    h.filters.update({ id: r.id, enabled: true, note: null });
    expect(h.filters.snapshot().inlineKeywords).toContain('otherTracker(');
    expect(h.filters.list('inline_keyword').at(-1)!.id).toBe(r.id);
    h.filters.delete(r.id);
    expect(failure(() => h.filters.delete(r.id)).code).toBe('NOT_FOUND');
  });

  it('validates element selectors with the engine selector engine', () => {
    const e = failure(() => h.filters.create({ list: 'element_selector', value: 'div[' }));
    expect(e.code).toBe('VALIDATION_ERROR');
    expect(e.message).toBe('Not a valid CSS selector');
    expect(h.filters.create({ list: 'element_selector', value: 'div.ad > span' }).value).toBe(
      'div.ad > span',
    );
  });

  it('protects built-ins: disable only (FLT-EDIT AC 2)', () => {
    const builtin = h.filters
      .list('element_selector')
      .find((r) => r.value.includes('description'))!;
    expect(failure(() => h.filters.update({ id: builtin.id, value: 'x' })).code).toBe(
      'PERMISSION_DENIED',
    );
    expect(failure(() => h.filters.delete(builtin.id)).code).toBe('PERMISSION_DENIED');
    h.filters.update({ id: builtin.id, enabled: false });
    expect(h.filters.snapshot().elementSelectors).not.toContain(builtin.value);
  });

  it('resets to defaults: custom rules deleted, built-ins re-enabled', () => {
    const builtin = h.filters.list('src_keyword')[0]!;
    h.filters.update({ id: builtin.id, enabled: false });
    h.filters.create({ list: 'src_keyword', value: 'custom.js' });
    h.filters.create({ list: 'inline_keyword', value: 'keepMe(' });
    const after = h.filters.resetDefaults('src_keyword');
    expect(after.every((r) => r.builtin && r.enabled)).toBe(true);
    expect(h.filters.list('inline_keyword').some((r) => r.value === 'keepMe(')).toBe(true);
    h.filters.resetDefaults();
    expect(h.filters.list().every((r) => r.builtin)).toBe(true);
  });
});

describe('PresetService', () => {
  it('creates presets with a unique, case-insensitive name (PRE AC 2)', () => {
    const p = h.presets.create({ type: 'scrape', name: ' Fast ', options: SCRAPE_OPTIONS });
    expect(p.name).toBe('Fast');
    const e = failure(() =>
      h.presets.create({ type: 'scrape', name: 'FAST', options: SCRAPE_OPTIONS }),
    );
    expect(e.code).toBe('CONFLICT');
    expect(e.message).toBe(DUPLICATE_PRESET);
    // Same name, other type is fine.
    h.presets.create({ type: 'uniqueize', name: 'fast', options: UNIQUEIZE_OPTIONS });
  });

  it('validates options per type', () => {
    expect(
      failure(() => h.presets.create({ type: 'scrape', name: 'x', options: UNIQUEIZE_OPTIONS }))
        .code,
    ).toBe('VALIDATION_ERROR');
  });

  it('keeps at most one default per type (PRE AC 1)', () => {
    const a = h.presets.create({
      type: 'uniqueize',
      name: 'A',
      options: UNIQUEIZE_OPTIONS,
      isDefault: true,
    });
    const b = h.presets.create({
      type: 'uniqueize',
      name: 'B',
      options: UNIQUEIZE_OPTIONS,
      isDefault: true,
    });
    expect(h.presets.getDefault('uniqueize')!.id).toBe(b.id);
    h.presets.update({ id: a.id, isDefault: true });
    expect(h.presets.list('uniqueize').map((p) => [p.name, p.isDefault])).toEqual([
      ['A', true],
      ['B', false],
    ]);
    expect(failure(() => h.presets.update({ id: a.id, name: 'b' })).code).toBe('CONFLICT');
    expect(h.presets.update({ id: a.id, name: 'a' }).name).toBe('a');
    h.presets.delete(a.id);
    expect(failure(() => h.presets.delete(a.id)).code).toBe('NOT_FOUND');
    expect(failure(() => h.presets.update({ id: 'nope' })).code).toBe('NOT_FOUND');
  });
});

describe('export and import (SET AC 3)', () => {
  it('reproduces presets and filters on a clean profile, without secrets', () => {
    h.settings.update('general', { theme: 'dark' });
    h.settings.setSecret('proxyPassword', 'hunter22');
    h.filters.create({ list: 'inline_keyword', value: 'myTracker(' });
    const builtin = h.filters.list('src_keyword')[0]!;
    h.filters.update({ id: builtin.id, enabled: false });
    h.presets.create({ type: 'scrape', name: 'Mine', options: SCRAPE_OPTIONS, isDefault: true });
    const text = JSON.stringify(buildExport(h.settings, h.filters, h.presets));
    expect(text).not.toContain('hunter22');
    expect(text).not.toContain('passwordEnc');

    const clean = createHarness();
    const data = parseImport(text);
    clean.settings.importSections(data.settings);
    expect(clean.filters.importRules(data.filters)).toBe(2);
    expect(clean.presets.importPresets(data.presets)).toBe(1);
    expect(clean.settings.get().general.theme).toBe('dark');
    expect(clean.settings.get().network.proxy.hasPassword).toBe(false);
    expect(clean.filters.snapshot()).toEqual(h.filters.snapshot());
    expect(clean.presets.list('scrape')).toEqual([
      expect.objectContaining({ name: 'Mine', isDefault: true, options: SCRAPE_OPTIONS }),
    ]);
    // Importing again replaces same-name presets and dedupes rules.
    expect(clean.filters.importRules(data.filters)).toBe(1);
    clean.presets.importPresets(data.presets);
    expect(clean.presets.list('scrape')).toHaveLength(1);
    clean.close();
  });

  it('rejects files that are not exports', () => {
    expect(failure(() => parseImport('nope')).code).toBe('VALIDATION_ERROR');
    expect(failure(() => parseImport('{"schemaVersion": 99}')).code).toBe('VALIDATION_ERROR');
    expect(parseImport('{"schemaVersion": 1}').presets).toEqual([]);
  });
});
