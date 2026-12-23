import type { CheerioAPI } from 'cheerio';
import type { AnyNode, Element, Text } from 'domhandler';
import { CONTAINER_TAGS, SCRIPT_POOL } from './constants';
import { swapHomoglyphs } from './homoglyphs';
import type { Rng } from './rng';
import {
  chance,
  hasOurDataAttr,
  randomDataAttrName,
  randomDigits,
  replaceOrAddClass,
  replaceOrAddDataAttr,
} from './tokens';
import { jitterStyle } from './transforms/color';

/** What the markup rules may use: the random source and the job's options. */
export interface RuleContext {
  rng: Rng;
  randomAttrProbability: number;
  colorJitter: boolean;
  homoglyphs: boolean;
}

/** A change to one element of `<body>` (§4.1). */
export interface ElementRule {
  name: string;
  apply(el: Element, ctx: RuleContext): void;
}

/** A change to the whole document, after the element rules. */
export interface DocumentRule {
  name: string;
  apply($: CheerioAPI, ctx: RuleContext): void;
}

const isElement = (n: AnyNode): n is Element =>
  n.type === 'tag' || n.type === 'script' || n.type === 'style';

/** 1. An element without child elements (text inside is fine) gets one of our data attributes. */
export const emptyElementDataAttr: ElementRule = {
  name: 'empty-element-data-attr',
  apply(el, ctx) {
    if (!el.children.some(isElement)) replaceOrAddDataAttr(el, ctx.rng);
  },
};

/** 2. Any element except `div`, with the configured chance. */
export const randomDataAttr: ElementRule = {
  name: 'random-data-attr',
  apply(el, ctx) {
    if (el.name !== 'div' && chance(ctx.rng, ctx.randomAttrProbability)) {
      replaceOrAddDataAttr(el, ctx.rng);
    }
  },
};

/** 3. Containers that already have a class get one of ours; class-less ones are left alone. */
export const containerClass: ElementRule = {
  name: 'container-class',
  apply(el, ctx) {
    if (CONTAINER_TAGS.has(el.name) && (el.attribs.class ?? '').trim() !== '') {
      replaceOrAddClass(el, ctx.rng);
    }
  },
};

/** Kept from the earlier uniqueizer: shifts colours in the style attribute by 1–2 per channel. */
export const colorShift: ElementRule = {
  name: 'color-shift',
  apply(el, ctx) {
    if (!ctx.colorJitter || el.attribs.style === undefined) return;
    const next = jitterStyle(el.attribs.style, ctx.rng);
    if (next !== null) el.attribs.style = next;
  },
};

/** Kept from the earlier uniqueizer: swaps Latin and Cyrillic look-alikes in visible text. */
export const lookAlikeCharacters: DocumentRule = {
  name: 'look-alike-characters',
  apply($, ctx) {
    if (!ctx.homoglyphs) return;
    const walk = (node: AnyNode, raw: boolean) => {
      if (node.type === 'text' && !raw) {
        const t = node as Text;
        t.data = swapHomoglyphs(t.data);
        return;
      }
      const children = (node as { children?: AnyNode[] }).children;
      if (!children) return;
      const inRaw =
        raw || (isElement(node) && ['script', 'style', 'noscript', 'textarea'].includes(node.name));
      for (const c of children) walk(c, inRaw);
    };
    walk($.root()[0]!, false);
  },
};

/** 4. Drops the scripts of earlier runs and appends 1–3 fresh ones at the end of `<body>`. */
export const scriptInjection: DocumentRule = {
  name: 'script-injection',
  apply($, ctx) {
    $('script').each((_, el) => {
      if (hasOurDataAttr(el)) $(el).remove();
    });
    const body = $('body').first();
    const count = ctx.rng.int(1, 4);
    for (let i = 0; i < count; i++) {
      const script = $('<script></script>');
      script.attr(randomDataAttrName(ctx.rng), randomDigits(ctx.rng));
      script.text(ctx.rng.pick(SCRIPT_POOL));
      body.append(script);
    }
  },
};

/** Element rules in their fixed order; a new rule is added here, not in the modifier. */
export const ELEMENT_RULES: readonly ElementRule[] = [
  emptyElementDataAttr,
  randomDataAttr,
  containerClass,
  colorShift,
];

/** Document rules in their fixed order. */
export const DOCUMENT_RULES: readonly DocumentRule[] = [lookAlikeCharacters, scriptInjection];
