import type { CheerioAPI } from 'cheerio';

/** SCR-POST-1: remove every `base` element (after it was used for resolution). */
export function removeBase($: CheerioAPI): void {
  $('base').remove();
}

/** SCR-POST-2 / T9: every `a[href]` gets the placeholder; `target` is removed. Returns the count. */
export function replaceLinks($: CheerioAPI, placeholder: string): number {
  let n = 0;
  $('a[href]').each((_, el) => {
    $(el).attr('href', placeholder).removeAttr('target');
    n++;
  });
  return n;
}

/** SCR-SAVE-2: drop charset metas and insert `<meta charset="utf-8">` as the first child of head. */
export function normalizeCharsetMeta($: CheerioAPI): void {
  $('meta[charset]').remove();
  $('meta[http-equiv]').each((_, el) => {
    if (($(el).attr('http-equiv') ?? '').trim().toLowerCase() === 'content-type') $(el).remove();
  });
  let head = $('head').first();
  if (!head.length) {
    $('html').first().prepend('<head></head>');
    head = $('head').first();
  }
  head.prepend('<meta charset="utf-8">');
}
