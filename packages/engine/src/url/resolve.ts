import { stripFragment } from './normalize';

const SKIP_SCHEMES = /^\s*(data|blob|javascript|about|mailto|tel|sms|chrome):/i;

/**
 * Resolves a raw reference against a base URL (SCR-DISC skip rules).
 * Returns the absolute http(s) URL, or null when the reference must be skipped.
 */
export function resolveReference(raw: string | undefined | null, base: string): string | null {
  if (raw == null) return null;
  const value = raw.trim();
  if (!value || value.startsWith('#') || SKIP_SCHEMES.test(value)) return null;
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  return url.href;
}

/** Registry key: absolute URL without fragment (SCR-ASSET-1). */
export function assetKey(absUrl: string): string {
  return stripFragment(absUrl);
}
