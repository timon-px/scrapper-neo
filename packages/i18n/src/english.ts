// Messages that cross process boundaries (errors from the engine and the main process) travel as
// a key with its values, plus the English text for logs and as the fallback. No i18next here:
// the engine and the settings schemas use this file.
import en from '../locales/en.json';

type Catalog = typeof en;
type Leaves<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Leaves<T[K], `${P}${K}.`>;
}[keyof T & string];
type PluralSuffix = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';
type StripPlural<S> = S extends `${infer B}_${PluralSuffix}` ? B : S;

/** Every key of the English catalog (plural keys without their `_one`/`_other` suffix). */
export type MessageKey = StripPlural<Leaves<Catalog>>;
export type MessageParams = Record<string, string | number>;

/** A translatable message: shown with `t(key, params)`, logged with `englishText`. */
export interface Message {
  key: MessageKey;
  params?: MessageParams;
}

export function message(key: MessageKey, params?: MessageParams): Message {
  return params ? { key, params } : { key };
}

export function isMessage(value: unknown): value is Message {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { key?: unknown }).key === 'string'
  );
}

const plural = new Intl.PluralRules('en');

function lookup(path: string): unknown {
  let node: unknown = en;
  for (const part of path.split('.')) {
    if (typeof node !== 'object' || node === null) return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return node;
}

/** The English text of a key, with the same `{{name}}` and plural rules as i18next. */
export function englishText(key: string, params?: MessageParams): string {
  const count = params?.count;
  let text = typeof count === 'number' ? lookup(`${key}_${plural.select(count)}`) : undefined;
  if (typeof text !== 'string') text = lookup(key);
  if (typeof text !== 'string') text = lookup(`${key}_other`);
  if (typeof text !== 'string') return key;
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (all, name: string) =>
    params && name in params ? String(params[name]) : all,
  );
}
