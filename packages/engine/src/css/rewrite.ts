import type { FunctionNode, StringNode } from 'postcss-value-parser';
import type { CssImportRef, CssRef, CssUrlRef } from './discover';

/** Escapes a URL for a single-quoted CSS string. */
export function cssQuote(url: string): string {
  return `'${url.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\a ')}'`;
}

function setUrl(ref: CssUrlRef, value: string): void {
  const node = ref.node;
  if (node.type === 'function') {
    const fn = node as FunctionNode;
    fn.before = '';
    fn.after = '';
    fn.nodes = [{ type: 'word', value: cssQuote(value), sourceIndex: 0, sourceEndIndex: 0 }];
  } else {
    const str = node as StringNode;
    str.quote = "'";
    str.value = value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  }
  ref.group.changed = true;
}

function setImport(ref: CssImportRef, value: string): void {
  ref.atRule.params = `url(${cssQuote(value)})${ref.rest ? ` ${ref.rest}` : ''}`;
  if (!ref.atRule.raws.afterName) ref.atRule.raws.afterName = ' ';
}

/**
 * Rewrites CSS references. `target(ref)` returns the new value, or null to leave the
 * reference untouched. Only changed declarations are re-stringified (raws preserved).
 * Returns true when anything changed.
 */
export function rewriteCssRefs(refs: CssRef[], target: (ref: CssRef) => string | null): boolean {
  let changed = false;
  for (const ref of refs) {
    const value = target(ref);
    if (value === null || value === ref.raw) continue;
    changed = true;
    if (ref.kind === 'css-import') setImport(ref, value);
    else setUrl(ref, value);
  }
  const groups = new Set(
    refs.filter((r): r is CssUrlRef => r.kind === 'css-url').map((r) => r.group),
  );
  for (const g of groups) {
    if (g.changed) {
      g.decl.value = g.parsed.toString();
      g.changed = false;
    }
  }
  return changed;
}
