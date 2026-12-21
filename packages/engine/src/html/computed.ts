import type { CheerioAPI } from 'cheerio';
import type { Element } from 'domhandler';
import { resolveReference } from '../url/resolve';
import { stripFragment } from '../url/normalize';
import { isStylesheetLink } from './discover';

/**
 * CAP-6: replaces the page's stylesheets with the rules the browser applied.
 * Stylesheet links the browser could not read (cross-origin) are kept.
 */
export function applyComputedStyles(
  $: CheerioAPI,
  styles: string,
  unreadable: readonly string[],
  baseUrl: string,
): void {
  const keep = new Set(unreadable.map((u) => stripFragment(u)));
  $('link[href]').each((_, node) => {
    const el = node as Element;
    if (!isStylesheetLink(el)) return;
    const abs = resolveReference(el.attribs.href, baseUrl);
    if (!abs || !keep.has(stripFragment(abs))) $(el).remove();
  });
  $('style').remove();
  $('.hide-when-no-script').remove();
  let head = $('head').first();
  if (!head.length) {
    $('html').first().prepend('<head></head>');
    head = $('head').first();
  }
  const style = $('<style></style>');
  style.text(styles);
  head.append(style);
}
