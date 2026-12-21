import type { CheerioAPI } from 'cheerio';
import type { Element } from 'domhandler';
import type { Root } from 'postcss';
import { isMediaExtension, typeFromExtension, type TypeHint } from '../assets/classify';
import { discoverCss, type CssRef } from '../css/discover';
import { parseCss, parseStyleAttr } from '../css/parse';
import { resolveReference } from '../url/resolve';
import { parseSrcset, type SrcsetCandidate } from './srcset';

export interface HtmlAttrRef {
  kind: 'html-attr';
  el: Element;
  attr: string;
  raw: string;
  absUrl: string;
  typeHint: TypeHint;
}

export interface SrcsetRef {
  kind: 'srcset';
  el: Element;
  attr: string;
  candidates: Array<{ candidate: SrcsetCandidate; absUrl: string | null }>;
}

export interface InlineCssRef {
  kind: 'inline-css';
  el: Element;
  /** `style` for attributes; null for `<style>` element text. */
  attr: 'style' | null;
  root: Root;
  refs: CssRef[];
}

export type HtmlRef = HtmlAttrRef | SrcsetRef | InlineCssRef;

/** Effective base URL: the first `base[href]` resolved against the page URL, else the page URL. */
export function effectiveBaseUrl($: CheerioAPI, pageUrl: string): string {
  const href = $('base[href]').first().attr('href');
  if (href !== undefined) {
    try {
      return new URL(href.trim(), pageUrl).href;
    } catch {
      /* invalid base: ignore */
    }
  }
  return pageUrl;
}

function relTokens(el: Element): string[] {
  return (el.attribs.rel ?? '')
    .toLowerCase()
    .split(/[\t\n\f\r ]+/)
    .filter(Boolean);
}

export function isStylesheetLink(el: Element): boolean {
  return el.name === 'link' && relTokens(el).includes('stylesheet');
}

function srcTypeHint(el: Element): TypeHint {
  switch (el.name) {
    case 'img':
      return 'image';
    case 'input':
      return (el.attribs.type ?? '').toLowerCase() === 'image' ? 'image' : undefined;
    case 'video':
      return 'video';
    case 'audio':
      return 'audio';
    case 'source': {
      const parent = el.parent as Element | null;
      if (parent?.name === 'video') return 'video';
      if (parent?.name === 'audio') return 'audio';
      return 'image';
    }
    default:
      return undefined;
  }
}

function hintFromExtension(url: string): TypeHint {
  const t = typeFromExtension(url);
  return t === 'image' || t === 'font' || t === 'audio' || t === 'video' ? t : undefined;
}

const URLISH = /^(https?:)?\/\/|^\//i;
const PATH_WITH_EXT = /^[^\s?#]+\.[A-Za-z0-9]{1,10}(?:[?#]\S*)?$/;

/** SCR-DISC H1–H8. References are collected in table order, each in document order. */
export function discoverHtml($: CheerioAPI, baseUrl: string): HtmlRef[] {
  const refs: HtmlRef[] = [];
  const seen = new Set<string>();
  const ids = new WeakMap<Element, number>();
  let nextId = 0;
  const keyOf = (el: Element, attr: string) => {
    let id = ids.get(el);
    if (id === undefined) {
      id = nextId++;
      ids.set(el, id);
    }
    return `${id}:${attr}`;
  };

  const addAttr = (el: Element, attr: string, typeHint: TypeHint) => {
    const key = keyOf(el, attr);
    if (seen.has(key)) return;
    seen.add(key);
    const raw = el.attribs[attr];
    const absUrl = resolveReference(raw, baseUrl);
    if (raw === undefined || !absUrl) return;
    refs.push({ kind: 'html-attr', el, attr, raw, absUrl, typeHint });
  };

  const each = (selector: string, fn: (el: Element) => void) => {
    $(selector).each((_, el) => fn(el as Element));
  };

  // H1 stylesheets
  each('link[href]', (el) => {
    if (isStylesheetLink(el)) addAttr(el, 'href', 'stylesheet');
  });
  // H2 scripts
  each('script[src]', (el) => addAttr(el, 'src', 'script'));
  each('script[data-rocket-src]', (el) => addAttr(el, 'data-rocket-src', 'script'));
  // H3 [src] except script, iframe, frame
  each('[src]', (el) => {
    if (el.name === 'script' || el.name === 'iframe' || el.name === 'frame') return;
    addAttr(el, 'src', srcTypeHint(el));
  });
  // H4 lazy sources
  for (const attr of ['data-lazy-src', 'data-src']) {
    each(`[${attr}]`, (el) => {
      if (el.name === 'script' || el.name === 'iframe') return;
      addAttr(el, attr, 'image');
    });
  }
  // H5 srcset
  for (const attr of ['srcset', 'data-lazy-srcset', 'data-srcset']) {
    each(`[${attr}]`, (el) => {
      const key = keyOf(el, attr);
      if (seen.has(key)) return;
      seen.add(key);
      const candidates = parseSrcset(el.attribs[attr] ?? '').map((candidate) => ({
        candidate,
        absUrl: resolveReference(candidate.url, baseUrl),
      }));
      if (candidates.some((c) => c.absUrl)) refs.push({ kind: 'srcset', el, attr, candidates });
    });
  }
  // H6 poster
  each('[poster]', (el) => addAttr(el, 'poster', 'image'));
  // H7 other links and meta content, media extensions only
  each('link[href]', (el) => {
    if (isStylesheetLink(el)) return;
    const abs = resolveReference(el.attribs.href, baseUrl);
    if (abs && isMediaExtension(abs)) addAttr(el, 'href', hintFromExtension(abs));
  });
  each('meta[content]', (el) => {
    const value = (el.attribs.content ?? '').trim();
    if (!URLISH.test(value) && !PATH_WITH_EXT.test(value)) return;
    const abs = resolveReference(value, baseUrl);
    if (abs && isMediaExtension(abs)) addAttr(el, 'content', hintFromExtension(abs));
  });
  // H8 inline CSS: <style> text and [style] attributes
  each('style', (el) => {
    const root = parseCss($(el).text());
    const cssRefs = discoverCss(root, baseUrl);
    if (cssRefs.length) refs.push({ kind: 'inline-css', el, attr: null, root, refs: cssRefs });
  });
  each('[style]', (el) => {
    const value = el.attribs.style ?? '';
    if (!/url\(|image-set\(|@import/i.test(value)) return;
    const root = parseStyleAttr(value);
    const cssRefs = discoverCss(root, baseUrl);
    if (cssRefs.length) refs.push({ kind: 'inline-css', el, attr: 'style', root, refs: cssRefs });
  });

  return refs;
}
