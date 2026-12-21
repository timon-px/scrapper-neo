import type { Element } from 'domhandler';
import {
  DATA_ATTRS,
  EXCLUDED_TAGS,
  OG_PROPERTIES,
  PREFIXES,
  ALPHABET,
  SALT_CLASS_RE,
  SALT_LENGTH,
} from '../constants';
import { jitterStyle } from './color';
import type { TransformContext } from './types';

const OG = new Set<string>(OG_PROPERTIES);
const EXCLUDED = new Set<string>(EXCLUDED_TAGS);

/** T1: OpenGraph meta content = R. */
export function ogMeta(el: Element, ctx: TransformContext): void {
  if (el.name !== 'meta') return;
  const property = el.attribs.property;
  if (property !== undefined && OG.has(property) && el.attribs.content !== undefined) {
    el.attribs.content = ctx.R;
  }
}

/** T2: one random data attribute = R (older ones removed first). */
export function dataAttr(el: Element, ctx: TransformContext): void {
  if (EXCLUDED.has(el.name)) return;
  for (const a of DATA_ATTRS) delete el.attribs[a];
  el.attribs[ctx.rng.pick(DATA_ATTRS)] = ctx.R;
}

/** T3: img alt = R. */
export function imgAlt(el: Element, ctx: TransformContext): void {
  if (el.name === 'img') el.attribs.alt = ctx.R;
}

/**
 * Sets query parameter `v` on a URL string without normalising anything else: an existing `v`
 * is replaced in place, otherwise `v` is appended; other parameters, the hash and the
 * relative or absolute form are kept.
 */
export function setVersionParam(url: string, value: string): string {
  const hashIdx = url.indexOf('#');
  const hash = hashIdx === -1 ? '' : url.slice(hashIdx);
  const beforeHash = hashIdx === -1 ? url : url.slice(0, hashIdx);
  const qIdx = beforeHash.indexOf('?');
  if (qIdx === -1) return `${beforeHash}?v=${value}${hash}`;
  const path = beforeHash.slice(0, qIdx);
  const query = beforeHash.slice(qIdx + 1);
  if (query === '') return `${path}?v=${value}${hash}`;
  const params = query.split('&');
  const i = params.findIndex((p) => p.split('=')[0] === 'v');
  if (i === -1) params.push(`v=${value}`);
  else params[i] = `v=${value}`;
  return `${path}?${params.join('&')}${hash}`;
}

function lastPathSegment(url: string): string {
  const path = url.split(/[?#]/)[0] ?? '';
  return path.slice(path.lastIndexOf('/') + 1);
}

/** T4: cache-busting `v=R` on stylesheet links and scripts. */
export function cacheBust(el: Element, ctx: TransformContext): void {
  if (el.name === 'link') {
    const href = el.attribs.href;
    const rel = (el.attribs.rel ?? '').toLowerCase();
    if (
      href !== undefined &&
      rel.includes('stylesheet') &&
      lastPathSegment(href).includes('.css')
    ) {
      el.attribs.href = setVersionParam(href, ctx.R);
    }
    return;
  }
  if (el.name === 'script') {
    for (const attr of ['src', 'data-rocket-src']) {
      const value = el.attribs[attr];
      if (value !== undefined) el.attribs[attr] = setVersionParam(value, ctx.R);
    }
  }
}

/** T5: colour micro-shift inside the style attribute. */
export function colorJitter(el: Element, ctx: TransformContext): void {
  const style = el.attribs.style;
  if (style === undefined) return;
  const next = jitterStyle(style, ctx.rng);
  if (next !== null) el.attribs.style = next;
}

/** T9: link placeholder; `target` removed. */
export function linkReplace(el: Element, ctx: TransformContext): void {
  if (el.name !== 'a' || el.attribs.href === undefined) return;
  el.attribs.href = ctx.linkPlaceholder;
  delete el.attribs.target;
}

/** T6: salted class name (earlier salts removed). */
export function classSalt(el: Element, ctx: TransformContext): void {
  const cls = el.attribs.class;
  if (cls === undefined) return;
  const kept = cls.split(/\s+/).filter((c) => c && !SALT_CLASS_RE.test(c));
  kept.push(`${ctx.rng.pick(PREFIXES)}${ctx.rng.chars(SALT_LENGTH, ALPHABET)}`);
  el.attribs.class = kept.join(' ');
}

/** Element transforms in the normative order: T1, T2, T3, T4, T5, T9, T6. */
export function applyElementTransforms(el: Element, ctx: TransformContext): void {
  const f = ctx.flags;
  if (f.ogMeta) ogMeta(el, ctx);
  if (f.dataAttr) dataAttr(el, ctx);
  if (f.imgAlt) imgAlt(el, ctx);
  if (f.cacheBust) cacheBust(el, ctx);
  if (f.colorJitter) colorJitter(el, ctx);
  if (f.replaceLinks) linkReplace(el, ctx);
  if (f.classSalt) classSalt(el, ctx);
}
