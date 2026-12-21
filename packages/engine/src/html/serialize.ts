import type { CheerioAPI } from 'cheerio';

/** Serialises with parse5; the original doctype is kept, and none is added when absent. */
export function serializeHtml($: CheerioAPI): string {
  return $.html();
}
