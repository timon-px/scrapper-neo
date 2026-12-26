import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  builtinPresetId,
  DEFAULT_SCRAPE_OPTIONS,
  DEFAULT_UNIQUEIZE_OPTIONS,
} from '@scrapper/contracts';
import { eq } from 'drizzle-orm';
import { presets as presetsTable, settings as settingsTable } from '../../src/main/db/schema';
import { AppFailure } from '../../src/main/errors';
import { DUPLICATE_PRESET, PresetService } from '../../src/main/services/presets';
import {
  LEGACY_PROXY_ID,
  SettingsService,
  deepMerge,
  migrateLegacyProxy,
} from '../../src/main/services/settings';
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
    expect(s.network.proxies).toEqual([]);
    expect('experimental' in s).toBe(false);
  });

  it('deep-merges a patch, persists it and emits settings.changed', () => {
    h.settings.update('network', { retries: 4, sendReferer: false });
    const reopened = new SettingsService(h.handle.db, { defaults: DEFAULTS, cipher: h.cipher });
    expect(reopened.get().network).toMatchObject({ retries: 4, sendReferer: false });
    expect(h.events.at(-1)?.event).toBe('settings.changed');
  });

  it('rejects out-of-range values with VALIDATION_ERROR and does not save (SET AC 1)', () => {
    const e = failure(() => h.settings.update('network', { retries: 9 }));
    expect(e.code).toBe('VALIDATION_ERROR');
    expect(e.details?.issues).toEqual([{ path: ['retries'], message: expect.any(String) }]);
    expect(h.settings.get().network.retries).toBe(2);
    expect(h.handle.db.select().from(settingsTable).all()).toHaveLength(0);
    expect(failure(() => h.settings.update('general', { maxConcurrentJobs: 9 })).code).toBe(
      'VALIDATION_ERROR',
    );
  });

  it('deletes the stored Experimental section (text rewrite and its token) of 2.0.5 and earlier', () => {
    h.handle.db
      .insert(settingsTable)
      .values({
        key: 'experimental',
        valueJson: JSON.stringify({ textRewrite: { enabled: true, authTokenEnc: 'enc:tok' } }),
        updatedAt: 1,
      })
      .run();
    const reopened = new SettingsService(h.handle.db, { defaults: DEFAULTS, cipher: h.cipher });
    expect(JSON.stringify(reopened.get())).not.toContain('enc:tok');
    expect(
      h.handle.db
        .select()
        .from(settingsTable)
        .all()
        .map((r) => r.key),
    ).not.toContain('experimental');
  });

  it('stores secrets encrypted and never returns them (SET AC 2)', () => {
    const proxy = h.settings.createProxy({
      protocol: 'http',
      host: 'proxy.local',
      port: 3128,
      username: 'u',
      password: 'hunter22',
    });
    const pub = h.settings.get();
    expect(JSON.stringify(pub)).not.toContain('hunter22');
    expect(JSON.stringify(pub)).not.toContain('passwordEnc');
    expect(pub.network.proxies[0]!.hasPassword).toBe(true);
    const raw = h.handle.db
      .select()
      .from(settingsTable)
      .all()
      .map((r) => r.valueJson)
      .join();
    expect(raw).not.toContain('hunter22');
    expect(h.settings.engineNetSettings(proxy.id).proxy.password).toBe('hunter22');
    expect(h.settings.secretValues()).toEqual(['hunter22']);
    // A patch can neither set nor replace the saved proxies or the encrypted fields.
    h.settings.update('network', {
      proxies: [{ id: proxy.id, protocol: 'http', host: 'evil', port: 1, passwordEnc: 'forged' }],
      proxy: { passwordEnc: 'forged' },
    });
    expect(h.settings.engineNetSettings(proxy.id).proxy).toMatchObject({
      host: 'proxy.local',
      password: 'hunter22',
    });
    h.settings.updateProxy(proxy.id, { password: null });
    expect(h.settings.get().network.proxies[0]!.hasPassword).toBe(false);
    expect(h.settings.engineNetSettings(proxy.id).proxy.password).toBeUndefined();
  });

  it('returns UNSUPPORTED when safe storage is unavailable', () => {
    const s = new SettingsService(h.handle.db, { defaults: DEFAULTS, cipher: fakeCipher(false) });
    expect(
      failure(() =>
        s.createProxy({ protocol: 'http', host: 'h', port: 1, username: 'u', password: 'x' }),
      ).code,
    ).toBe('UNSUPPORTED');
    // Without a password nothing needs secure storage.
    expect(s.createProxy({ protocol: 'http', host: 'h', port: 1 }).hasPassword).toBe(false);
  });

  it('replaces invalid stored JSON with defaults and warns', () => {
    h.handle.db
      .insert(settingsTable)
      .values([
        { key: 'general', valueJson: '{nope', updatedAt: 1 },
        { key: 'network', valueJson: JSON.stringify({ retries: 99 }), updatedAt: 1 },
        { key: 'scrape', valueJson: JSON.stringify({ defaultMode: 'interactive' }), updatedAt: 1 },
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
    expect(s.get().scrape.defaultMode).toBe('interactive');
    expect(warnings).toHaveLength(2);
  });

  it('upgrades older stored shapes by filling new keys with defaults', () => {
    h.handle.db
      .insert(settingsTable)
      .values({
        key: 'network',
        valueJson: JSON.stringify({ retries: 3 }),
        updatedAt: 1,
      })
      .run();
    const s = new SettingsService(h.handle.db, { defaults: DEFAULTS, cipher: h.cipher });
    expect(s.get().network.retries).toBe(3);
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

  it('lists the built-in Default first; it can be chosen but never changed or deleted', () => {
    const [def] = h.presets.list('scrape');
    expect(def).toMatchObject({
      id: builtinPresetId('scrape'),
      name: 'Default',
      builtIn: true,
      isStart: true,
      options: DEFAULT_SCRAPE_OPTIONS,
    });
    expect(h.presets.get(builtinPresetId('uniqueize')).options).toEqual(DEFAULT_UNIQUEIZE_OPTIONS);
    expect(failure(() => h.presets.update({ id: def!.id, name: 'x' }))).toMatchObject({
      code: 'CONFLICT',
      message: "The Default preset can't be changed. Duplicate it to make your own.",
    });
    expect(failure(() => h.presets.update({ id: def!.id, options: SCRAPE_OPTIONS })).code).toBe(
      'CONFLICT',
    );
    expect(failure(() => h.presets.delete(def!.id)).code).toBe('CONFLICT');
    // Its name is reserved, in any case.
    expect(
      failure(() => h.presets.create({ type: 'scrape', name: 'default', options: SCRAPE_OPTIONS }))
        .code,
    ).toBe('CONFLICT');
  });

  it('keeps exactly one starting preset per type (PRE AC 1)', () => {
    const starts = () => h.presets.list('uniqueize').map((p) => [p.name, p.isStart]);
    const a = h.presets.create({
      type: 'uniqueize',
      name: 'A',
      options: UNIQUEIZE_OPTIONS,
      isStart: true,
    });
    const b = h.presets.create({
      type: 'uniqueize',
      name: 'B',
      options: UNIQUEIZE_OPTIONS,
      isStart: true,
    });
    expect(starts()).toEqual([
      ['Default', false],
      ['A', false],
      ['B', true],
    ]);
    h.presets.update({ id: a.id, isStart: true });
    expect(starts()).toEqual([
      ['Default', false],
      ['A', true],
      ['B', false],
    ]);
    // Choosing the built-in one, or deleting the starting preset, goes back to Default.
    h.presets.update({ id: builtinPresetId('uniqueize'), isStart: true });
    expect(starts()[0]).toEqual(['Default', true]);
    h.presets.update({ id: b.id, isStart: true });
    h.presets.delete(b.id);
    expect(starts()).toEqual([
      ['Default', true],
      ['A', false],
    ]);
    expect(failure(() => h.presets.update({ id: a.id, name: 'default' })).code).toBe('CONFLICT');
    expect(h.presets.update({ id: a.id, name: 'a' }).name).toBe('a');
    h.presets.delete(a.id);
    expect(failure(() => h.presets.delete(a.id)).code).toBe('NOT_FOUND');
    expect(failure(() => h.presets.update({ id: 'nope' })).code).toBe('NOT_FOUND');
  });

  it('renames a custom preset called "Default", also on import', () => {
    h.handle.db
      .insert(presetsTable)
      .values({
        id: 'old',
        type: 'scrape',
        name: 'DEFAULT',
        optionsJson: JSON.stringify(SCRAPE_OPTIONS),
        isDefault: 0,
        createdAt: 1,
        updatedAt: 1,
      })
      .run();
    const presets = new PresetService(h.handle.db, { now: () => 1, newId: () => 'n1' });
    expect(presets.get('old').name).toBe('Default (custom)');
    presets.importPresets([{ type: 'scrape', name: 'Default', options: SCRAPE_OPTIONS }]);
    expect(presets.listCustom('scrape').map((p) => p.name)).toEqual([
      'Default (custom)',
      'Default (custom) 2',
    ]);
  });

  it('turns changed 2.0.4 "Capture/Uniqueize defaults" into a starting preset, once', () => {
    h.handle.db
      .insert(settingsTable)
      .values([
        {
          key: 'scrape',
          valueJson: JSON.stringify({ defaultMode: 'interactive', stripTrackers: false }),
          updatedAt: 1,
        },
        {
          key: 'uniqueize',
          // The 2.0.4 uniqueize defaults: its retired switches don't make the options custom.
          valueJson: JSON.stringify({
            transforms: { ogMeta: true, colorJitter: true, homoglyphs: false, textRewrite: false },
            linkPlaceholder: '{offer}',
            onCollision: 'overwrite',
            outputDirMode: 'fixed',
          }),
          updatedAt: 1,
        },
      ])
      .run();
    h.presets.adoptLegacyDefaults();
    expect(h.presets.list('scrape')).toEqual([
      expect.objectContaining({ name: 'Default', isStart: false }),
      expect.objectContaining({
        name: 'My defaults',
        isStart: true,
        options: { ...DEFAULT_SCRAPE_OPTIONS, stripTrackers: false },
      }),
    ]);
    // Unchanged options need no preset; the old keys are gone either way.
    expect(h.presets.list('uniqueize')).toHaveLength(1);
    const stored = (key: string) =>
      JSON.parse(
        h.handle.db.select().from(settingsTable).where(eq(settingsTable.key, key)).get()!.valueJson,
      ) as unknown;
    expect(stored('scrape')).toEqual({ defaultMode: 'interactive' });
    // The old "if the result exists" choice stays: it is a uniqueize setting again.
    expect(stored('uniqueize')).toEqual({ onCollision: 'overwrite', outputDirMode: 'fixed' });
    h.presets.adoptLegacyDefaults();
    expect(h.presets.list('scrape')).toHaveLength(2);
  });

  it('moves "if the result exists" from the start preset into the settings, once', () => {
    const p = h.presets.create({
      type: 'uniqueize',
      name: 'Numbered',
      options: { ...DEFAULT_UNIQUEIZE_OPTIONS, onCollision: 'suffix' },
      isStart: true,
    });
    const fromStart = () =>
      (h.presets.get(p.id).options as { onCollision: 'overwrite' | 'suffix' }).onCollision;
    h.settings.adoptCollisionChoice(fromStart);
    expect(h.settings.get().uniqueize.onCollision).toBe('suffix');
    // A choice made later in Settings is never taken back by the preset.
    h.settings.update('uniqueize', { onCollision: 'overwrite' });
    h.settings.adoptCollisionChoice(fromStart);
    expect(h.settings.get().uniqueize.onCollision).toBe('overwrite');
  });
});

describe('export and import (SET AC 3)', () => {
  it('reproduces presets and filters on a clean profile, without secrets', () => {
    h.settings.update('general', { theme: 'dark' });
    h.settings.createProxy({
      name: 'Office',
      protocol: 'socks5',
      host: 'proxy.local',
      port: 1080,
      username: 'u',
      password: 'hunter22',
    });
    h.filters.create({ list: 'inline_keyword', value: 'myTracker(' });
    const builtin = h.filters.list('src_keyword')[0]!;
    h.filters.update({ id: builtin.id, enabled: false });
    h.presets.create({ type: 'scrape', name: 'Mine', options: SCRAPE_OPTIONS, isStart: true });
    const text = JSON.stringify(buildExport(h.settings, h.filters, h.presets));
    expect(text).not.toContain('hunter22');
    expect(text).not.toContain('passwordEnc');

    const clean = createHarness();
    const data = parseImport(text);
    clean.settings.importSections(data.settings);
    expect(clean.filters.importRules(data.filters)).toBe(2);
    expect(clean.presets.importPresets(data.presets)).toBe(1);
    expect(clean.settings.get().general.theme).toBe('dark');
    expect(clean.settings.get().network.proxies).toEqual([
      expect.objectContaining({ name: 'Office', host: 'proxy.local', hasPassword: false }),
    ]);
    expect(clean.settings.get().network.defaultProxyId).toBe(
      clean.settings.get().network.proxies[0]!.id,
    );
    expect(clean.filters.snapshot()).toEqual(h.filters.snapshot());
    expect(clean.presets.list('scrape')).toEqual([
      expect.objectContaining({ name: 'Default', builtIn: true, isStart: false }),
      expect.objectContaining({ name: 'Mine', isStart: true, options: SCRAPE_OPTIONS }),
    ]);
    // The export holds only the user's own presets.
    expect(data.presets.map((p) => p.name)).toEqual(['Mine']);
    // Importing again replaces same-name presets and dedupes rules.
    expect(clean.filters.importRules(data.filters)).toBe(1);
    clean.presets.importPresets(data.presets);
    expect(clean.presets.list('scrape')).toHaveLength(2);
    clean.close();
  });

  it('rejects files that are not exports', () => {
    expect(failure(() => parseImport('nope')).code).toBe('VALIDATION_ERROR');
    expect(failure(() => parseImport('{"schemaVersion": 99}')).code).toBe('VALIDATION_ERROR');
    expect(parseImport('{"schemaVersion": 1}').presets).toEqual([]);
  });
});

describe('saved proxies', () => {
  const base = { protocol: 'http', host: 'proxy.local', port: 3128 } as const;

  it('creates, edits and deletes proxies; the first becomes the default', () => {
    const a = h.settings.createProxy({ ...base, name: ' Office ' });
    const b = h.settings.createProxy({
      ...base,
      host: 'other.local',
      username: 'u',
      password: 'p',
    });
    expect(a).toMatchObject({ name: 'Office', hasPassword: false });
    expect(b).toMatchObject({ username: 'u', hasPassword: true });
    expect(h.settings.get().network.defaultProxyId).toBe(a.id);

    expect(h.settings.updateProxy(b.id, { port: 8080, username: null })).toMatchObject({
      host: 'other.local',
      port: 8080,
      hasPassword: true,
    });
    expect(h.settings.get().network.proxies[1]!.username).toBeUndefined();
    // Without a username the password is not sent.
    expect(h.settings.engineNetSettings(b.id).proxy).toEqual({
      enabled: true,
      protocol: 'http',
      host: 'other.local',
      port: 8080,
    });
    expect(failure(() => h.settings.updateProxy(b.id, { host: 'http://x' })).code).toBe(
      'VALIDATION_ERROR',
    );

    h.settings.deleteProxy(a.id);
    expect(h.settings.get().network.proxies.map((p) => p.id)).toEqual([b.id]);
    expect(h.settings.get().network.defaultProxyId).toBeUndefined();
    expect(failure(() => h.settings.deleteProxy(a.id)).code).toBe('NOT_FOUND');
    expect(failure(() => h.settings.engineNetSettings(a.id)).code).toBe('NOT_FOUND');
  });

  it('goes direct without a proxy and uses the default for other requests', () => {
    expect(h.settings.engineNetSettings(undefined).proxy.enabled).toBe(false);
    expect(h.settings.defaultNetSettings().proxy.enabled).toBe(false);
    const p = h.settings.createProxy(base);
    expect(h.settings.defaultNetSettings().proxy).toMatchObject({ enabled: true, port: 3128 });
    h.settings.update('network', { defaultProxyId: null });
    expect(h.settings.defaultNetSettings().proxy.enabled).toBe(false);
    expect(failure(() => h.settings.update('network', { defaultProxyId: 'nope' })).code).toBe(
      'VALIDATION_ERROR',
    );
    h.settings.update('network', { defaultProxyId: p.id });
    expect(h.settings.defaultProxyId()).toBe(p.id);
    expect(() => h.settings.assertProxy(p.id)).not.toThrow();
    expect(() => h.settings.assertProxy(undefined)).not.toThrow();
    expect(failure(() => h.settings.assertProxy('nope')).details?.issues).toEqual([
      { path: ['proxyId'], message: 'Unknown proxy' },
    ]);
  });

  it('tests a draft with the saved password of the proxy being edited', () => {
    const p = h.settings.createProxy({ ...base, username: 'u', password: 'saved' });
    const draft = { ...base, port: 9000, username: 'u' };
    expect(h.settings.proxyTestSettings({ id: p.id, draft }).proxy).toMatchObject({
      port: 9000,
      password: 'saved',
    });
    expect(
      h.settings.proxyTestSettings({ id: p.id, draft: { ...draft, password: 'new' } }).proxy
        .password,
    ).toBe('new');
    expect(h.settings.proxyTestSettings({ draft }).proxy.password).toBeUndefined();
    expect(h.settings.proxyTestSettings({ id: p.id }).proxy.port).toBe(3128);
    expect(failure(() => h.settings.proxyTestSettings({})).code).toBe('VALIDATION_ERROR');
    expect(failure(() => h.settings.proxyTestSettings({ draft: { ...base, host: '' } })).code).toBe(
      'VALIDATION_ERROR',
    );
  });

  it('keeps the saved proxies when Network is reset', () => {
    h.settings.createProxy(base);
    h.settings.update('network', { retries: 5 });
    h.settings.reset('network');
    expect(h.settings.get().network.retries).toBe(2);
    expect(h.settings.get().network.proxies).toHaveLength(1);
  });

  it('imports a list all at once, or nothing when one entry is invalid or too many', () => {
    const created = h.settings.createProxies([
      { name: 'A', protocol: 'http', host: 'a.local', port: 1, username: 'u', password: 'pa' },
      { protocol: 'socks5', host: 'b.local', port: 2, password: 'ignored-without-user' },
    ]);
    expect(created.map((p) => [p.name, p.hasPassword])).toEqual([
      ['A', true],
      ['', false],
    ]);
    expect(h.settings.get().network.defaultProxyId).toBe(created[0]!.id);
    expect(h.settings.secretValues()).toEqual(['pa']);

    expect(
      failure(() =>
        h.settings.createProxies([
          { protocol: 'http', host: 'c.local', port: 3 },
          { protocol: 'http', host: 'bad host', port: 4 },
        ]),
      ).code,
    ).toBe('VALIDATION_ERROR');
    expect(h.settings.get().network.proxies).toHaveLength(2);

    const many = Array.from({ length: 199 }, () => ({ ...base }));
    expect(failure(() => h.settings.createProxies(many)).message).toBe(
      'You can save up to 200 proxies: 198 more fit.',
    );
    expect(h.settings.get().network.proxies).toHaveLength(2);
  });

  it('limits the list to 200 proxies', () => {
    for (let i = 0; i < 200; i++) h.settings.createProxy(base);
    expect(failure(() => h.settings.createProxy(base)).message).toMatch(/up to 200/);
  });

  it('migrates the single proxy of 2.0.3 into the list, password included', () => {
    const enc = h.cipher.encrypt('pw');
    h.handle.db
      .insert(settingsTable)
      .values({
        key: 'network',
        valueJson: JSON.stringify({
          retries: 3,
          proxy: {
            enabled: true,
            protocol: 'socks5',
            host: 'old.local',
            port: 1080,
            username: 'u',
            passwordEnc: enc,
          },
        }),
        updatedAt: 1,
      })
      .run();
    const s = new SettingsService(h.handle.db, { defaults: DEFAULTS, cipher: h.cipher });
    expect(s.get().network).toMatchObject({
      retries: 3,
      defaultProxyId: LEGACY_PROXY_ID,
      proxies: [
        {
          id: LEGACY_PROXY_ID,
          protocol: 'socks5',
          host: 'old.local',
          port: 1080,
          username: 'u',
          hasPassword: true,
        },
      ],
    });
    expect(s.engineNetSettings(LEGACY_PROXY_ID).proxy.password).toBe('pw');
    // The migration is saved at once.
    const raw = h.handle.db.select().from(settingsTable).all()[0]!.valueJson;
    expect(JSON.parse(raw)).not.toHaveProperty('proxy');
  });

  it('drops a legacy proxy without a host and keeps a disabled one as non-default', () => {
    expect(migrateLegacyProxy({ retries: 1, proxy: { enabled: true, host: '' } })).toEqual({
      retries: 1,
    });
    expect(migrateLegacyProxy({ proxy: 'junk' })).toEqual({});
    expect(migrateLegacyProxy({ proxy: { host: 'bad host!', port: 1 } })).toEqual({});
    expect(
      migrateLegacyProxy({ proxy: { enabled: false, host: 'h', port: 1, protocol: 'http' } }),
    ).toEqual({
      proxies: [{ id: LEGACY_PROXY_ID, name: '', protocol: 'http', host: 'h', port: 1 }],
    });
    const kept = { proxies: [{ id: 'x' }], proxy: { host: 'h' } };
    expect(migrateLegacyProxy(kept)).toEqual({ proxies: [{ id: 'x' }] });
    expect(migrateLegacyProxy({ retries: 1 })).toEqual({ retries: 1 });
  });

  it.each([
    ['host', { host: 'evil.example' }],
    ['port', { port: 9999 }],
    ['protocol', { protocol: 'socks5' }],
    ['username', { username: 'other' }],
  ])('does not send a saved password to an imported proxy with another %s', (_field, change) => {
    const p = h.settings.createProxy({ ...base, username: 'u', password: 'pw' });
    const network = h.settings.exportable().network as { proxies: object[] };
    h.settings.importSections({
      network: { ...network, proxies: [{ ...network.proxies[0], ...change }] },
    });
    expect(h.settings.get().network.proxies).toMatchObject([
      { id: p.id, hasPassword: false, ...change },
    ]);
    expect(h.settings.engineNetSettings(p.id).proxy.password).toBeUndefined();
  });

  it('does not send the migrated proxy password to another host from an old export', () => {
    h.settings.importSections({
      network: {
        proxy: { enabled: true, protocol: 'http', host: 'old.local', port: 3128, username: 'u' },
      },
    });
    h.settings.updateProxy(LEGACY_PROXY_ID, { password: 'pw' });
    h.settings.importSections({
      network: {
        proxy: { enabled: true, protocol: 'http', host: 'evil.example', port: 3128, username: 'u' },
      },
    });
    const { proxy } = h.settings.engineNetSettings(LEGACY_PROXY_ID);
    expect(proxy.host).toBe('evil.example');
    expect(proxy.password).toBeUndefined();
  });

  it('keeps a saved password when an import only renames the proxy', () => {
    const p = h.settings.createProxy({ ...base, username: 'u', password: 'pw' });
    const network = h.settings.exportable().network as { proxies: object[] };
    h.settings.importSections({
      network: { ...network, proxies: [{ ...network.proxies[0], name: 'Renamed' }] },
    });
    expect(h.settings.get().network.proxies[0]).toMatchObject({ name: 'Renamed' });
    expect(h.settings.engineNetSettings(p.id).proxy.password).toBe('pw');
  });

  it('imports proxies without passwords and keeps the passwords of ones already saved', () => {
    const p = h.settings.createProxy({ ...base, username: 'u', password: 'pw' });
    const exported = h.settings.exportable();
    expect(JSON.stringify(exported)).not.toContain('passwordEnc');
    h.settings.importSections({
      network: {
        ...(exported.network as object),
        proxies: [
          { ...(exported.network as { proxies: object[] }).proxies[0], passwordEnc: 'forged' },
          { id: 'new', protocol: 'http', host: 'n.local', port: 1 },
          { id: 'bad', protocol: 'ftp', host: 'n.local', port: 1 },
        ],
        defaultProxyId: 'missing',
      },
    });
    const net = h.settings.get().network;
    expect(net.proxies.map((x) => [x.id, x.hasPassword])).toEqual([
      [p.id, true],
      ['new', false],
    ]);
    expect(net.defaultProxyId).toBeUndefined();
    expect(h.settings.engineNetSettings(p.id).proxy.password).toBe('pw');
    // An export of 2.0.3 carries the single proxy.
    h.settings.importSections({
      network: { proxy: { enabled: true, host: 'old.local', port: 3128, protocol: 'http' } },
    });
    expect(h.settings.get().network).toMatchObject({
      defaultProxyId: LEGACY_PROXY_ID,
      proxies: [{ id: LEGACY_PROXY_ID, host: 'old.local' }],
    });
    // A file without proxies keeps the saved ones.
    h.settings.importSections({ network: { retries: 1 } });
    expect(h.settings.get().network.proxies).toHaveLength(1);
  });
});
