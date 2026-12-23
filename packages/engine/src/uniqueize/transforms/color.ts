import { colorsNamed, parse as parseColor, rgb as toRgb } from 'culori';
import valueParser, { type Node } from 'postcss-value-parser';
import { parseStyleAttr, stringifyStyleAttr } from '../../css/parse';
import { COLOR_FUNCTIONS, NON_COLOR_KEYWORDS } from '../constants';
import type { Rng } from '../rng';

/** Hex colours, colour functions and the CSS colour names, as whole words. */
const COLORISH_RE = new RegExp(
  `#|\\b(?:${[...COLOR_FUNCTIONS, ...Object.keys(colorsNamed)].join('|')})\\b`,
  'i',
);

/** A cheap test before parsing: a style without any colour-like word can't change. */
export const mayHoldColor = (style: string): boolean => COLORISH_RE.test(style);

const hex2 = (n: number) => n.toString(16).padStart(2, '0');

/** Shifts r, g and b by `d` (clamped) and formats lowercase `#rrggbb` or `#rrggbbaa`. */
export function shiftColor(css: string, d: number): string | null {
  const parsed = parseColor(css);
  if (!parsed) return null;
  const c = toRgb(parsed);
  if (!c) return null;
  const channel = (v: number | undefined) => {
    const base = Math.round(Math.min(1, Math.max(0, v ?? 0)) * 255);
    return Math.min(255, Math.max(0, base + d));
  };
  const alpha = c.alpha ?? 1;
  let out = `#${hex2(channel(c.r))}${hex2(channel(c.g))}${hex2(channel(c.b))}`;
  if (alpha < 1) out += hex2(Math.round(Math.min(1, Math.max(0, alpha)) * 255));
  return out;
}

function isColorWord(value: string): boolean {
  if (NON_COLOR_KEYWORDS.has(value.toLowerCase())) return false;
  return parseColor(value) !== undefined;
}

/** Applies the jitter to one declaration value; returns null when no colour changed. */
export function jitterValue(value: string, rng: Rng): string | null {
  const parsed = valueParser(value);
  let changed = false;
  const replace = (node: Node, text: string) => {
    const hex = shiftColor(text, rng.int(1, 3));
    if (hex === null) return;
    const mutable = node as unknown as { type: string; value: string; nodes?: unknown };
    mutable.type = 'word';
    mutable.value = hex;
    delete mutable.nodes;
    changed = true;
  };
  parsed.walk((node) => {
    if (node.type === 'function') {
      const name = node.value.toLowerCase();
      if (COLOR_FUNCTIONS.has(name)) {
        replace(node, valueParser.stringify(node));
        return false;
      }
      if (name === 'url') return false;
      return undefined;
    }
    if (node.type === 'word' && isColorWord(node.value)) replace(node, node.value);
    return undefined;
  });
  return changed ? parsed.toString() : null;
}

/**
 * T5 on a style attribute. Declaration order, `!important` and untouched formatting are kept.
 * Returns null when no colour changed (the attribute stays byte-identical).
 */
export function jitterStyle(style: string, rng: Rng): string | null {
  if (!mayHoldColor(style)) return null;
  const root = parseStyleAttr(style);
  let changed = false;
  root.walkDecls((decl) => {
    const next = jitterValue(decl.value, rng);
    if (next !== null) {
      decl.value = next;
      changed = true;
    }
  });
  return changed ? stringifyStyleAttr(root) : null;
}
