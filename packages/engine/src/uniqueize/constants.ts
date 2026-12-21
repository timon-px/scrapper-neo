/** Uniqueizer constants (parity). */
export const PREFIXES = ['coz-', 'moz-', 'loz-', 'taz-', 'kaz-'] as const;
export const ALPHABET = 'abcdefghijklmnopqrstuvwxyzABCDEFGJKLMNPRSTUVWXYZ0123456789';
export const DATA_ATTRS = ['data-changed', 'data-modified', 'data-updated'] as const;
export const OG_PROPERTIES = [
  'og:title',
  'og:description',
  'og:type',
  'og:url',
  'og:image',
] as const;
export const EXCLUDED_TAGS = [
  'html',
  'head',
  'body',
  'script',
  'style',
  'link',
  'meta',
  'img',
] as const;
export const R_LENGTH = 10;
export const SALT_LENGTH = 12;
export const FILLER_LENGTH = 10;

/** T6: classes added by earlier runs. */
export const SALT_CLASS_RE = /^(coz-|moz-|loz-|taz-|kaz-)\S*$/;

/** T5: words culori accepts but that are not concrete colours. */
export const NON_COLOR_KEYWORDS = new Set([
  'transparent',
  'currentcolor',
  'inherit',
  'initial',
  'unset',
  'revert',
  'revert-layer',
  'none',
]);

/** T5: colour functions. */
export const COLOR_FUNCTIONS = new Set([
  'rgb',
  'rgba',
  'hsl',
  'hsla',
  'hwb',
  'lab',
  'lch',
  'oklab',
  'oklch',
  'color',
]);
