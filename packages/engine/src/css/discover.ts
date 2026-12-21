import type { AtRule, Declaration, Root } from 'postcss';
import valueParser, {
  type FunctionNode,
  type Node,
  type ParsedValue,
  type StringNode,
} from 'postcss-value-parser';
import { resolveReference } from '../url/resolve';

export interface DeclGroup {
  decl: Declaration;
  parsed: ParsedValue;
  changed: boolean;
}

export interface CssUrlRef {
  kind: 'css-url';
  group: DeclGroup;
  /** A `url()` function node, or a string node inside `image-set()`. */
  node: FunctionNode | StringNode;
  raw: string;
  absUrl: string;
  typeHint?: 'font';
}

export interface CssImportRef {
  kind: 'css-import';
  atRule: AtRule;
  raw: string;
  absUrl: string;
  /** Media queries, `supports()`, `layer` … preserved verbatim. */
  rest: string;
  typeHint: 'stylesheet';
}

export type CssRef = CssUrlRef | CssImportRef;

const IMAGE_SET = new Set(['image-set', '-webkit-image-set']);

function inFontFace(decl: Declaration): boolean {
  for (let p: { type: string; parent?: unknown } | undefined = decl.parent; p;) {
    if (p.type === 'atrule' && (p as AtRule).name.toLowerCase() === 'font-face') return true;
    p = p.parent as typeof p;
  }
  return false;
}

function urlArgument(fn: FunctionNode): string | undefined {
  const arg = fn.nodes.find((n) => n.type !== 'space' && n.type !== 'comment');
  if (!arg) return undefined;
  return arg.type === 'string' || arg.type === 'word' ? arg.value : valueParser.stringify(arg);
}

/** Parses an `@import` prelude into its URL and the preserved remainder. */
export function parseImportParams(params: string): { raw: string; rest: string } | null {
  const nodes = valueParser(params).nodes;
  const idx = nodes.findIndex((n) => n.type !== 'space' && n.type !== 'comment');
  const first = idx === -1 ? undefined : nodes[idx];
  if (!first) return null;
  let raw: string | undefined;
  if (first.type === 'string') raw = first.value;
  else if (first.type === 'function' && first.value.toLowerCase() === 'url')
    raw = urlArgument(first);
  if (raw === undefined) return null;
  return { raw, rest: valueParser.stringify(nodes.slice(idx + 1)).trim() };
}

/** Finds every `@import` and `url()` / `image-set()` reference in a CSS root. */
export function discoverCss(root: Root, baseUrl: string): CssRef[] {
  const refs: CssRef[] = [];

  root.walk((node) => {
    if (node.type === 'atrule' && node.name.toLowerCase() === 'import') {
      const parsed = parseImportParams(node.params);
      if (!parsed) return;
      const absUrl = resolveReference(parsed.raw, baseUrl);
      if (absUrl) {
        refs.push({
          kind: 'css-import',
          atRule: node,
          raw: parsed.raw,
          absUrl,
          rest: parsed.rest,
          typeHint: 'stylesheet',
        });
      }
      return;
    }
    if (node.type !== 'decl') return;
    const decl = node;
    if (!/url\(|image-set\(/i.test(decl.value)) return;
    const parsed = valueParser(decl.value);
    const group: DeclGroup = { decl, parsed, changed: false };
    const font = inFontFace(decl);

    const push = (target: FunctionNode | StringNode, raw: string | undefined) => {
      if (raw === undefined) return;
      const absUrl = resolveReference(raw, baseUrl);
      if (!absUrl) return;
      refs.push({
        kind: 'css-url',
        group,
        node: target,
        raw,
        absUrl,
        ...(font ? { typeHint: 'font' as const } : {}),
      });
    };

    parsed.walk((n: Node) => {
      if (n.type !== 'function') return;
      const name = n.value.toLowerCase();
      if (name === 'url') {
        push(n, urlArgument(n));
        return false;
      }
      if (IMAGE_SET.has(name)) {
        for (const child of n.nodes) if (child.type === 'string') push(child, child.value);
      }
      return undefined;
    });
  });
  return refs;
}
