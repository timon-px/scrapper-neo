import { load, type CheerioAPI } from 'cheerio';

/** Parses a full HTML document with parse5 (through cheerio, `xml: false`). */
export function parseHtml(html: string): CheerioAPI {
  return load(html, { xml: false }, true);
}
