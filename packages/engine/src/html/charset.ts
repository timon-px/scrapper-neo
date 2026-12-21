export interface DecodeResult {
  text: string;
  /** WHATWG encoding name actually used, lower-case (e.g. `utf-8`, `windows-1251`). */
  encoding: string;
  /** Where the encoding came from. */
  source: 'bom' | 'header' | 'meta' | 'css-charset' | 'default';
  warning?: string;
}

/** Returns the canonical WHATWG encoding for a label, or null when unknown. */
export function canonicalEncoding(label: string): string | null {
  try {
    return new TextDecoder(label.trim()).encoding;
  } catch {
    return null;
  }
}

function bomEncoding(bytes: Uint8Array): { encoding: string; length: number } | null {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf)
    return { encoding: 'utf-8', length: 3 };
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return { encoding: 'utf-16be', length: 2 };
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return { encoding: 'utf-16le', length: 2 };
  return null;
}

/** Extracts the `charset` parameter of a Content-Type header value. */
export function charsetFromContentType(contentType: string | undefined | null): string | undefined {
  if (!contentType) return undefined;
  const m = /;\s*charset\s*=\s*("?)([^";\s]+)\1/i.exec(contentType);
  return m?.[2];
}

/** A simplified HTML prescan of the first 1024 bytes for `<meta charset>` / `http-equiv`. */
export function prescanMetaCharset(bytes: Uint8Array): string | undefined {
  const head = Buffer.from(bytes.subarray(0, 1024)).toString('latin1');
  const metaRe = /<meta\b[^>]*>/gi;
  for (let m = metaRe.exec(head); m; m = metaRe.exec(head)) {
    const tag = m[0];
    const direct = /\bcharset\s*=\s*["']?\s*([^"'\s/>;]+)/i.exec(tag);
    if (direct && !/http-equiv/i.test(tag)) return direct[1];
    if (/http-equiv\s*=\s*["']?\s*content-type/i.test(tag)) {
      const content = /\bcontent\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
      const value = content?.[2] ?? content?.[3] ?? content?.[4];
      const cs = charsetFromContentType(value);
      if (cs) return cs;
    }
  }
  return undefined;
}

function decodeWith(bytes: Uint8Array, encoding: string, offset = 0): string {
  return new TextDecoder(encoding).decode(bytes.subarray(offset));
}

function fromLabel(bytes: Uint8Array, label: string, source: DecodeResult['source']): DecodeResult {
  let encoding = canonicalEncoding(label);
  if (!encoding) {
    return {
      text: decodeWith(bytes, 'utf-8'),
      encoding: 'utf-8',
      source: 'default',
      warning: `Unknown encoding ${label}; decoded as UTF-8`,
    };
  }
  // A meta declaring UTF-16 in an ASCII-compatible stream means UTF-8 (HTML spec).
  if (source === 'meta' && encoding.startsWith('utf-16')) encoding = 'utf-8';
  if (encoding === 'x-user-defined' && source === 'meta') encoding = 'windows-1252';
  return { text: decodeWith(bytes, encoding), encoding, source };
}

/** SCR-FETCH step 5 / UNQ-IO-2: BOM → Content-Type charset → meta prescan → UTF-8. */
export function decodeHtml(bytes: Uint8Array, contentType?: string | null): DecodeResult {
  const bom = bomEncoding(bytes);
  if (bom)
    return {
      text: decodeWith(bytes, bom.encoding, bom.length),
      encoding: bom.encoding,
      source: 'bom',
    };
  const header = charsetFromContentType(contentType);
  if (header) return fromLabel(bytes, header, 'header');
  const meta = prescanMetaCharset(bytes);
  if (meta) return fromLabel(bytes, meta, 'meta');
  return { text: decodeWith(bytes, 'utf-8'), encoding: 'utf-8', source: 'default' };
}

/** CSS decoding: BOM → Content-Type charset → `@charset` → UTF-8. */
export function decodeCss(bytes: Uint8Array, contentType?: string | null): DecodeResult {
  const bom = bomEncoding(bytes);
  if (bom)
    return {
      text: decodeWith(bytes, bom.encoding, bom.length),
      encoding: bom.encoding,
      source: 'bom',
    };
  const header = charsetFromContentType(contentType);
  if (header) return fromLabel(bytes, header, 'header');
  const head = Buffer.from(bytes.subarray(0, 1024)).toString('latin1');
  const at = /^@charset "([^"]+)";/.exec(head);
  if (at?.[1]) return fromLabel(bytes, at[1], 'css-charset');
  return { text: decodeWith(bytes, 'utf-8'), encoding: 'utf-8', source: 'default' };
}
