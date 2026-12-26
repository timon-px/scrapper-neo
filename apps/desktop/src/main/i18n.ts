// The main process's translations: notifications, native dialogs, the macOS menu, window titles
// and the capture window's error page. The app windows translate themselves from the same
// catalogs (renderer/lib/i18n.ts); the capture and preview toolbars get the language from here.
import {
  createI18n,
  resolveLanguage,
  setLanguage,
  type Language,
  type LanguageSetting,
  type Message,
  type MessageParams,
} from '@scrapper/i18n';

export const i18n = createI18n();

/** Shorthand for `i18n.t`, typed against the English catalog. */
type Untyped = (key: string, options?: object) => string;
export const t = ((key: string, options?: object) =>
  (i18n.t as unknown as Untyped)(key, options)) as unknown as typeof i18n.t;

type Listener = (language: Language) => void;
const listeners = new Set<Listener>();

/** The language in use now. */
export function currentLanguage(): Language {
  return i18n.language as Language;
}

/** Resolves the setting against the OS languages, loads that catalog and tells the listeners. */
export async function applyLanguage(
  setting: LanguageSetting | undefined,
  systemLanguages: readonly string[],
): Promise<Language> {
  const language = resolveLanguage(setting, systemLanguages);
  const changed = language !== i18n.language;
  await setLanguage(i18n, language);
  if (changed) for (const listener of listeners) listener(language);
  return language;
}

/** Called after every change of language; returns the unsubscribe function. */
export function onLanguageChanged(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** An error or notice in the current language: its key when the catalog has it, else its text. */
export function errorText(e: { message: string; key?: string; params?: MessageParams }): string {
  return e.key && i18n.exists(e.key) ? (i18n.t as unknown as Untyped)(e.key, e.params) : e.message;
}

export { languageInfo } from '@scrapper/i18n';

/** A translatable message in the current language. */
export function messageText(m: Message): string {
  return (i18n.t as unknown as Untyped)(m.key, m.params);
}
