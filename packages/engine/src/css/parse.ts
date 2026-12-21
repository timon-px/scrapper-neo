import type { Root } from 'postcss';
import safeParse from 'postcss-safe-parser';

const STYLE_ATTR_PREFIX = 'x{';

/** Tolerant CSS parse (broken CSS never throws). */
export function parseCss(text: string): Root {
  return safeParse(text);
}

/** Parses a `style` attribute as the body of a dummy rule `x{…}`. */
export function parseStyleAttr(value: string): Root {
  return safeParse(`${STYLE_ATTR_PREFIX}${value}}`);
}

/** Serialises a root built by `parseStyleAttr` back to attribute text. */
export function stringifyStyleAttr(root: Root): string {
  const text = root.toString();
  if (text.startsWith(STYLE_ATTR_PREFIX) && text.endsWith('}')) {
    return text.slice(STYLE_ATTR_PREFIX.length, -1);
  }
  // safe-parser may have closed the rule differently; fall back to the declarations.
  const first = root.first;
  return first && first.type === 'rule' ? first.nodes.map((n) => n.toString()).join(';') : text;
}
