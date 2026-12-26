// The supported languages. To add one: a row here, its catalog in locales/<code>.json and its
// loader in src/index.ts (docs/I18N.md). No i18next import here: settings schemas use this file.

export interface LanguageInfo {
  /** BCP 47 language code, also the catalog's file name. */
  readonly code: string;
  /** The language's own name, shown in the language picker. */
  readonly name: string;
  /** English name, for logs and docs. */
  readonly englishName: string;
  /** Text direction; every supported language is left-to-right so far. */
  readonly dir: 'ltr' | 'rtl';
}

export const LANGUAGES = [
  { code: 'en', name: 'English', englishName: 'English', dir: 'ltr' },
  { code: 'uk', name: 'Українська', englishName: 'Ukrainian', dir: 'ltr' },
  { code: 'ru', name: 'Русский', englishName: 'Russian', dir: 'ltr' },
  { code: 'de', name: 'Deutsch', englishName: 'German', dir: 'ltr' },
  { code: 'fr', name: 'Français', englishName: 'French', dir: 'ltr' },
  { code: 'es', name: 'Español', englishName: 'Spanish', dir: 'ltr' },
  { code: 'pt', name: 'Português', englishName: 'Portuguese', dir: 'ltr' },
  { code: 'it', name: 'Italiano', englishName: 'Italian', dir: 'ltr' },
  { code: 'pl', name: 'Polski', englishName: 'Polish', dir: 'ltr' },
  { code: 'nl', name: 'Nederlands', englishName: 'Dutch', dir: 'ltr' },
  { code: 'tr', name: 'Türkçe', englishName: 'Turkish', dir: 'ltr' },
] as const satisfies readonly LanguageInfo[];

export type Language = (typeof LANGUAGES)[number]['code'];

/** The development language, the source of every key, and the fallback for missing ones. */
export const DEFAULT_LANGUAGE: Language = 'en';

export const LANGUAGE_CODES = LANGUAGES.map((l) => l.code) as [Language, ...Language[]];

/** The stored preference: a language, or `system` to follow the operating system. */
export type LanguageSetting = 'system' | Language;

export function isLanguage(value: string): value is Language {
  return (LANGUAGE_CODES as readonly string[]).includes(value);
}

export function languageInfo(code: Language): LanguageInfo {
  return LANGUAGES.find((l) => l.code === code) ?? LANGUAGES[0];
}

/**
 * The language to show. An explicit choice always wins; `system` takes the first of the OS's
 * preferred languages (BCP 47 tags such as `uk-UA` or `pt-BR`) that is supported, else English.
 */
export function resolveLanguage(
  setting: LanguageSetting | undefined,
  preferred: readonly string[],
): Language {
  if (setting && setting !== 'system' && isLanguage(setting)) return setting;
  for (const tag of preferred) {
    const base = tag.toLowerCase().split(/[-_]/)[0] ?? '';
    if (isLanguage(base)) return base;
  }
  return DEFAULT_LANGUAGE;
}
