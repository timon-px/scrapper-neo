import { describe, expect, it } from 'vitest';
import {
  createI18n,
  englishText,
  isMessage,
  LANGUAGES,
  message,
  resolveLanguage,
  setLanguage,
  type Language,
} from '../src';

describe('createI18n', () => {
  it('is ready in English straight away, with interpolation', () => {
    const i18n = createI18n();
    expect(i18n.language).toBe('en');
    expect(i18n.t('nav.capture')).toBe('Capture');
    expect(i18n.t('captureWindow.title', { title: 'Shop' })).toBe('Capture — Shop');
  });

  it('shows the key itself, never an empty string, for a key that exists nowhere', () => {
    const i18n = createI18n();
    // @ts-expect-error: deliberately not a catalog key.
    expect(i18n.t('nope.missing')).toBe('nope.missing');
  });
});

describe('setLanguage', () => {
  it('loads every supported language, and each one has its own text', async () => {
    const i18n = createI18n();
    for (const { code } of LANGUAGES) {
      await setLanguage(i18n, code);
      expect(i18n.language).toBe(code);
      const text = i18n.t('settings.general.language');
      expect(text).not.toBe('');
      if (code !== 'en') expect(text).not.toBe('Language');
    }
  });

  it('falls back to English for a key a language lacks', async () => {
    const i18n = createI18n();
    // A partial German catalog: setLanguage keeps an existing bundle rather than loading the file.
    i18n.addResourceBundle('de', 'translation', { nav: { history: 'Verlauf' } });
    await setLanguage(i18n, 'de');
    expect(i18n.t('nav.history')).toBe('Verlauf');
    expect(i18n.t('nav.settings')).toBe('Settings');
  });

  it('switches back to English', async () => {
    const i18n = createI18n();
    await setLanguage(i18n, 'fr');
    expect(i18n.t('nav.history')).toBe('Historique');
    await setLanguage(i18n, 'en');
    expect(i18n.t('nav.history')).toBe('History');
  });
});

describe('plurals follow each language’s rules', () => {
  const files = async (language: Language, counts: number[]) => {
    const i18n = createI18n();
    await setLanguage(i18n, language);
    return counts.map((count) => i18n.t('sites.files', { count }));
  };

  it('English: one and other', async () => {
    expect(await files('en', [1, 2, 0])).toEqual(['1 file', '2 files', '0 files']);
  });

  it('Ukrainian: one (also 21), few, many', async () => {
    expect(await files('uk', [1, 2, 5, 11, 21, 22, 25])).toEqual([
      '1 файл',
      '2 файли',
      '5 файлів',
      '11 файлів',
      '21 файл',
      '22 файли',
      '25 файлів',
    ]);
  });

  it('Russian: one (also 21), few, many', async () => {
    expect(await files('ru', [1, 3, 12, 21, 104])).toEqual([
      '1 файл',
      '3 файла',
      '12 файлов',
      '21 файл',
      '104 файла',
    ]);
  });

  it('Polish: one only for 1, few for 2–4 and 22–24, many otherwise', async () => {
    expect(await files('pl', [1, 2, 5, 12, 21, 22])).toEqual([
      '1 plik',
      '2 pliki',
      '5 plików',
      '12 plików',
      '21 plików',
      '22 pliki',
    ]);
  });

  it('French: one for 0 and 1, many for millions', async () => {
    expect(await files('fr', [0, 1, 2, 1_000_000])).toEqual([
      '0 fichier',
      '1 fichier',
      '2 fichiers',
      '1000000 fichiers',
    ]);
  });

  it('German: one and other', async () => {
    expect(await files('de', [1, 7])).toEqual(['1 Datei', '7 Dateien']);
  });
});

describe('englishText', () => {
  it('fills values and picks the English plural', () => {
    expect(englishText('sites.files', { count: 1 })).toBe('1 file');
    expect(englishText('sites.files', { count: 3 })).toBe('3 files');
    expect(englishText('engine.dns', { host: 'example.com' })).toBe(
      "Couldn't find the server example.com.",
    );
  });

  it('keeps an unknown placeholder and returns an unknown key as is', () => {
    expect(englishText('engine.dns')).toBe("Couldn't find the server {{host}}.");
    expect(englishText('nope.missing')).toBe('nope.missing');
  });

  it('works for messages built with message()', () => {
    const m = message('errors.folderMissing', { dir: 'C:\\Sites' });
    expect(isMessage(m)).toBe(true);
    expect(isMessage('errors.folderMissing')).toBe(false);
    expect(englishText(m.key, m.params)).toBe('The folder C:\\Sites no longer exists');
  });
});

describe('resolveLanguage', () => {
  it('lets an explicit choice win over the system', () => {
    expect(resolveLanguage('de', ['uk-UA'])).toBe('de');
  });

  it('follows the first supported system language, region ignored', () => {
    expect(resolveLanguage('system', ['ja-JP', 'pt-BR', 'en-US'])).toBe('pt');
    expect(resolveLanguage(undefined, ['uk_UA'])).toBe('uk');
  });

  it('falls back to English', () => {
    expect(resolveLanguage('system', ['ja-JP', 'zh-Hans'])).toBe('en');
    expect(resolveLanguage('system', [])).toBe('en');
  });
});
