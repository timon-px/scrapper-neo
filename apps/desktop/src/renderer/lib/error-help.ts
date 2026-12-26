import type { ErrorCode } from '@scrapper/contracts';
import en from '@scrapper/i18n/locales/en.json';
import { i18n } from './i18n';

type HelpCode = keyof typeof en.help;

/** PART 9 §6.3: "What you can try" suggestions per error code (`help.<code>.*`, in order). */
export function whatYouCanTry(code: ErrorCode | string | undefined): string[] {
  const section: HelpCode = code && code in en.help ? (code as HelpCode) : 'FALLBACK';
  return Object.keys(en.help[section]).map((tip) =>
    (i18n.t as unknown as (key: string) => string)(`help.${section}.${tip}`),
  );
}
