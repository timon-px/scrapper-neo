import type { AssetType } from '@scrapper/contracts';
import mime from 'mime-types';

export type TypeHint = 'stylesheet' | 'script' | 'font' | 'image' | 'video' | 'audio' | undefined;

/** Maps a MIME type to an asset type with the SCR-ASSET-2 rules; undefined when no rule matches. */
export function typeFromMime(mimeType: string | undefined | null): AssetType | undefined {
  if (!mimeType) return undefined;
  const t = mimeType.split(';')[0]!.trim().toLowerCase();
  if (!t) return undefined;
  if (t === 'text/css') return 'stylesheet';
  if (t.includes('javascript') || t.includes('ecmascript')) return 'script';
  if (
    t.startsWith('font/') ||
    t.startsWith('application/font-') ||
    t.startsWith('application/x-font-') ||
    t === 'application/vnd.ms-fontobject'
  ) {
    return 'font';
  }
  if (t.startsWith('image/')) return 'image';
  if (t.startsWith('video/')) return 'video';
  if (t.startsWith('audio/')) return 'audio';
  return undefined;
}

function pathnameOf(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url.split(/[?#]/)[0] ?? url;
  }
}

/** Asset type from the URL's file extension (via mime-types). */
export function typeFromExtension(url: string): AssetType | undefined {
  const pathname = pathnameOf(url);
  const last = pathname.slice(pathname.lastIndexOf('/') + 1);
  if (!last.includes('.')) return undefined;
  const looked = mime.lookup(last);
  return looked ? typeFromMime(looked) : undefined;
}

export interface ClassifyInput {
  typeHint?: TypeHint;
  contentType?: string | undefined;
  url: string;
  /** MIME type detected from magic bytes, when available. */
  magicMime?: string | undefined;
}

/** SCR-ASSET-2: first match wins. */
export function classifyAsset(input: ClassifyInput): AssetType {
  const { typeHint } = input;
  if (typeHint === 'stylesheet' || typeHint === 'script' || typeHint === 'font') return typeHint;
  return (
    typeFromMime(input.contentType) ??
    typeFromExtension(input.url) ??
    typeFromMime(input.magicMime) ??
    (typeHint === 'image' || typeHint === 'video' || typeHint === 'audio' ? typeHint : undefined) ??
    'asset'
  );
}

/** H7: link/meta URLs are registered only when their extension is media (image, font, audio, video). */
export function isMediaExtension(url: string): boolean {
  const t = typeFromExtension(url);
  return t === 'image' || t === 'font' || t === 'audio' || t === 'video';
}
