// The renderer's translations (every window has its own instance, all from @scrapper/i18n).
// Components use `useTranslation()` from react-i18next; code outside React uses `i18n.t`.
import {
  createI18n,
  DEFAULT_LANGUAGE,
  isLanguage,
  languageInfo,
  resolveLanguage,
  setLanguage,
  type Language,
  type LanguageSetting,
  type MessageParams,
} from '@scrapper/i18n';
import en from '@scrapper/i18n/locales/en.json';
import { useEffect, useState } from 'react';
import { initReactI18next } from 'react-i18next';

export const i18n = createI18n([initReactI18next]);

/** The language in use now, for `Intl` formatting. */
export function currentLanguage(): Language {
  return i18n.language as Language;
}

/** Switches the window to the language and sets <html lang dir> to match. */
export async function switchLanguage(language: Language): Promise<void> {
  await setLanguage(i18n, language);
  document.documentElement.lang = language;
  document.documentElement.dir = languageInfo(language).dir;
}

/**
 * Applies the language setting (resolved against the OS languages) and follows its changes.
 * Returns false until the first language is ready, so the first frame is already translated.
 */
export function useApplyLanguage(
  setting: LanguageSetting | undefined,
  systemLanguages: readonly string[] | undefined,
): boolean {
  const known = setting !== undefined && systemLanguages !== undefined;
  const language = known ? resolveLanguage(setting, systemLanguages) : undefined;
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!language) return;
    let live = true;
    void switchLanguage(language)
      .catch(() => switchLanguage('en'))
      .finally(() => live && setReady(true));
    return () => {
      live = false;
    };
  }, [language]);
  return ready || (language !== undefined && i18n.language === language);
}

/**
 * The capture and preview toolbars: the language comes in the page URL (`?lang=`) and then with
 * each `app.languageChanged` event (they have no settings of their own).
 */
export function useToolbarLanguage(
  subscribe: (handler: (payload: { language: Language }) => void) => () => void,
): boolean {
  const [language, setLanguageState] = useState<Language>(() => {
    const lang = new URLSearchParams(window.location.search).get('lang');
    return lang && isLanguage(lang) ? lang : DEFAULT_LANGUAGE;
  });
  useEffect(() => subscribe((p) => setLanguageState(p.language)), [subscribe]);
  return useApplyLanguage(language, []);
}

type Untyped = (key: string, options?: object) => string;

/** An error from the main process or the engine in the current language (English without a key). */
export function errorText(e: { message: string; key?: string; params?: MessageParams }): string {
  return e.key && i18n.exists(e.key)
    ? (i18n.t as unknown as Untyped)(e.key, e.params)
    : issueText(e.message);
}

/** English validation messages (zod schemas, field issues) by their text, to translate them. */
const ENGLISH_ISSUES = new Map<string, string>(
  (['validation', 'issues'] as const).flatMap((section) =>
    Object.entries(en[section]).map(([k, v]) => [v, `${section}.${k}`] as [string, string]),
  ),
);

/** A field message in the current language: schema messages are written in English. */
export function issueText(message: string): string {
  const key = ENGLISH_ISSUES.get(message);
  return key ? (i18n.t as unknown as Untyped)(key) : message;
}

/**
 * Engine warnings are stored in job summaries as English text. The known ones are matched here
 * and shown in the current language; a `name: ` prefix (the site or file) is kept as it is, and
 * anything unknown (a parser's own message) stays in English.
 */
const WARNINGS: ReadonlyArray<[RegExp, string, (m: RegExpMatchArray) => Record<string, unknown>]> =
  [
    [
      /^The page returned HTTP (\d+)\. The saved copy contains that response\.$/,
      'warnings.httpStatus',
      (m) => ({ status: m[1] }),
    ],
    [
      /^Module scripts may not run when opened from disk; use a local web server or the in-app preview\.$/,
      'warnings.moduleScripts',
      () => ({}),
    ],
    [
      /^Removed (\d+) tracker elements?$/,
      'warnings.trackersRemoved',
      (m) => ({ count: Number(m[1]) }),
    ],
    [
      /^(\d+) assets? couldn't be downloaded and still point to the web$/,
      'warnings.assetsFailed',
      (m) => ({ count: Number(m[1]) }),
    ],
    [
      /^Stylesheet import depth over (\d+); kept remote: (.*)$/,
      'warnings.importDepth',
      (m) => ({ depth: m[1], url: m[2] }),
    ],
    [/^Invalid filter selector: (.*)$/, 'warnings.invalidSelector', (m) => ({ selector: m[1] })],
    [
      /^Unknown encoding (.*); decoded as UTF-8$/,
      'warnings.unknownEncoding',
      (m) => ({ encoding: m[1] }),
    ],
    [
      /^Couldn't open (.*); its references were not updated$/,
      'warnings.notOpened',
      (m) => ({ path: m[1] }),
    ],
    [/^(\d+) PHP blocks were lost$/, 'warnings.phpLost', (m) => ({ count: Number(m[1]) })],
  ];

export function warningText(warning: string): string {
  for (const [pattern, key, params] of WARNINGS) {
    const m = pattern.exec(warning);
    if (m) return (i18n.t as unknown as Untyped)(key, params(m));
  }
  const prefixed = /^([^:]+): (.+)$/.exec(warning);
  if (prefixed) {
    const rest = warningText(prefixed[2]!);
    if (rest !== prefixed[2]) return `${prefixed[1]!}: ${rest}`;
  }
  return warning;
}
