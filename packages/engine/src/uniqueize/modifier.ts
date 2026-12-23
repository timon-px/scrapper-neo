import type { CheerioAPI } from 'cheerio';
import type { Element } from 'domhandler';
import { SKIPPED_TAGS } from './constants';
import {
  DOCUMENT_RULES,
  ELEMENT_RULES,
  type DocumentRule,
  type ElementRule,
  type RuleContext,
} from './rules';

/**
 * HtmlModifier (§4.1): every element of `<body>` in document order, nested ones included,
 * goes through the element rules (html, head, body, script, style and noscript themselves are
 * skipped); then the document rules run.
 */
export function modifyDocument(
  $: CheerioAPI,
  ctx: RuleContext,
  rules: { element?: readonly ElementRule[]; document?: readonly DocumentRule[] } = {},
): void {
  const elementRules = rules.element ?? ELEMENT_RULES;
  const documentRules = rules.document ?? DOCUMENT_RULES;
  const elements = $('body').first().find('*').toArray() as Element[];
  for (const el of elements) {
    if (SKIPPED_TAGS.has(el.name)) continue;
    for (const rule of elementRules) rule.apply(el, ctx);
  }
  for (const rule of documentRules) rule.apply($, ctx);
}
