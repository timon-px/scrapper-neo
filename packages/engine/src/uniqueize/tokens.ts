import type { Element } from 'domhandler';
import { OUR_CLASS_RE, OUR_DATA_ATTRS, PREFIXES } from './constants';
import type { Rng } from './rng';

/** Random tokens shared by every step (§3). */
export const randomPrefix = (rng: Rng): string => rng.pick(PREFIXES);
/** 0..999 as three digits: `007`, `123`. */
export const randomDigits = (rng: Rng): string => String(rng.int(0, 1000)).padStart(3, '0');
export const randomDataAttrName = (rng: Rng): string => `data-${randomPrefix(rng)}`;
export const randomClass = (rng: Rng): string => `${randomPrefix(rng)}-${randomDigits(rng)}`;
/** `-coz-123`: the suffix added to renamed folders and files. */
export const randomSuffix = (rng: Rng): string => `-${randomPrefix(rng)}-${randomDigits(rng)}`;
/** True with probability `p` (0..1). */
export const chance = (rng: Rng, p: number): boolean => rng.int(0, 1_000_000) < p * 1_000_000;

export function hasOurDataAttr(el: Element): boolean {
  return Object.keys(el.attribs).some((a) => OUR_DATA_ATTRS.has(a));
}

/** Removes our earlier data attributes, then adds a fresh one. */
export function replaceOrAddDataAttr(el: Element, rng: Rng): void {
  for (const a of Object.keys(el.attribs)) if (OUR_DATA_ATTRS.has(a)) delete el.attribs[a];
  el.attribs[randomDataAttrName(rng)] = randomDigits(rng);
}

/** Removes our earlier classes, then inserts a fresh one at a random position (0..count). */
export function replaceOrAddClass(el: Element, rng: Rng): void {
  const kept = (el.attribs.class ?? '').split(/\s+/).filter((c) => c && !OUR_CLASS_RE.test(c));
  kept.splice(rng.int(0, kept.length + 1), 0, randomClass(rng));
  el.attribs.class = kept.join(' ');
}
