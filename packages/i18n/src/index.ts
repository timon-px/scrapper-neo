// Scrapper's localization: one i18next instance per process (main, and each renderer window),
// English catalogs bundled, every other language loaded when it is first used. docs/I18N.md.
import { createInstance, type i18n as I18n, type ThirdPartyModule } from 'i18next';
import en from '../locales/en.json';
import { DEFAULT_LANGUAGE, type Language } from './languages';

export * from './english';
export * from './languages';
export type { I18n };

/** The English catalog: the source of truth for every key, and the shape of every other one. */
export type Catalog = typeof en;

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    resources: { translation: Catalog };
  }
}

type Loader = () => Promise<{ default: unknown }>;

/** One entry per non-English language; each becomes its own chunk in the bundles. */
const LOADERS: Record<Exclude<Language, 'en'>, Loader> = {
  uk: () => import('../locales/uk.json'),
  ru: () => import('../locales/ru.json'),
  de: () => import('../locales/de.json'),
  fr: () => import('../locales/fr.json'),
  es: () => import('../locales/es.json'),
  pt: () => import('../locales/pt.json'),
  it: () => import('../locales/it.json'),
  pl: () => import('../locales/pl.json'),
  nl: () => import('../locales/nl.json'),
  tr: () => import('../locales/tr.json'),
};

/**
 * A ready instance in English. Synchronous, so the first frame and the tests always have text;
 * `setLanguage` then switches. A key missing in a language falls back to English, and a key
 * missing everywhere shows the key itself, never an empty string or an exception. `plugins`:
 * react-i18next in the renderer.
 */
export function createI18n(plugins: readonly ThirdPartyModule[] = []): I18n {
  const instance = createInstance();
  for (const plugin of plugins) instance.use(plugin);
  void instance.init({
    lng: DEFAULT_LANGUAGE,
    fallbackLng: DEFAULT_LANGUAGE,
    resources: { en: { translation: en } },
    initAsync: false,
    // React and the native APIs escape on their own; HTML built by hand escapes at the call site.
    interpolation: { escapeValue: false },
    returnEmptyString: false,
  });
  return instance;
}

/** Loads the language's catalog once, then switches every `t` of the instance to it. */
export async function setLanguage(instance: I18n, language: Language): Promise<void> {
  if (language !== 'en' && !instance.hasResourceBundle(language, 'translation')) {
    const catalog = await LOADERS[language]();
    instance.addResourceBundle(language, 'translation', catalog.default, true, true);
  }
  if (instance.language !== language) await instance.changeLanguage(language);
}
