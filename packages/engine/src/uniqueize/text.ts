import { load, type CheerioAPI } from 'cheerio';
import { decodeHtml } from '../html/charset';
import { parseHtml } from '../html/parse';
import { normalizeCharsetMeta } from '../html/post';
import { serializeHtml } from '../html/serialize';
import { protectPhp, restorePhp } from './php';

/** A parsed HTML file and what it takes to write it back. */
export interface HtmlDoc {
  $: CheerioAPI;
  encoding: string;
  /** PHP blocks replaced by tokens before parsing. */
  blocks: string[];
}

/** Decodes (BOM, meta charset, else UTF-8) and parses, keeping PHP blocks out of the parser's way. */
export function openHtml(bytes: Uint8Array, warn: (message: string) => void): HtmlDoc {
  const decoded = decodeHtml(bytes);
  if (decoded.warning) warn(decoded.warning);
  const prot = decoded.text.includes('<?')
    ? protectPhp(decoded.text)
    : { text: decoded.text, blocks: [] };
  return { $: parseHtml(prot.text), encoding: decoded.encoding, blocks: prot.blocks };
}

/** A deep copy of a parsed page (about half the cost of parsing it again). */
export function cloneHtml(doc: HtmlDoc): HtmlDoc {
  const root = doc.$.root()[0]!.cloneNode(true);
  return { $: load(root, { xml: false }, false), encoding: doc.encoding, blocks: doc.blocks };
}

/** Writes UTF-8 without pretty-printing; a page that wasn't UTF-8 gets its charset updated. */
export function saveHtml(doc: HtmlDoc, warn: (message: string) => void): Uint8Array {
  if (doc.encoding !== 'utf-8') normalizeCharsetMeta(doc.$);
  let html = serializeHtml(doc.$);
  if (doc.blocks.length) {
    const restored = restorePhp(html, doc.blocks);
    html = restored.text;
    if (restored.missing > 0) warn(`${restored.missing} PHP blocks were lost`);
  }
  return Buffer.from(html, 'utf8');
}

/** Lets `edit` change a parsed copy; returns null when it reports no change (bytes stay). */
export function editHtml(
  bytes: Uint8Array,
  edit: ($: CheerioAPI) => boolean,
  warn: (message: string) => void,
): Uint8Array | null {
  const doc = openHtml(bytes, warn);
  return edit(doc.$) ? saveHtml(doc, warn) : null;
}

const utf8 = new TextDecoder('utf-8', { fatal: true });

/**
 * CSS is rewritten byte for byte: UTF-8 when it decodes as UTF-8, otherwise latin1, which maps
 * every byte to one character and back, so other encodings survive untouched.
 */
export function editCss(bytes: Uint8Array, edit: (css: string) => string): Uint8Array | null {
  let text: string;
  let encoding: 'utf8' | 'latin1' = 'utf8';
  try {
    text = utf8.decode(bytes);
  } catch {
    encoding = 'latin1';
    text = Buffer.from(bytes).toString('latin1');
  }
  const next = edit(text);
  if (next === text) return null;
  // A UTF-8 BOM decodes to U+FEFF and is written back with the text.
  return Buffer.from(next, encoding);
}
