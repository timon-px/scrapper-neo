import type { CheerioAPI } from 'cheerio';
import { AssetRegistry } from '../assets/registry';
import type { CssRef } from '../css/discover';
import { stringifyStyleAttr } from '../css/parse';
import { rewriteCssRefs } from '../css/rewrite';
import type { HtmlRef } from './discover';
import { serializeSrcset } from './srcset';

/** Where a reference lives, which decides the relative prefix (SCR-REWRITE). */
export type RefContext = 'html' | 'inline-css' | 'sheet';

function fragmentOf(url: string): string {
  const i = url.indexOf('#');
  return i === -1 ? '' : url.slice(i);
}

/**
 * The rewritten value for an absolute reference: a relative local path when the asset is
 * local, otherwise the absolute URL (failed and skipped assets stay remote).
 */
export function rewriteTarget(
  registry: AssetRegistry,
  absUrl: string,
  context: RefContext,
  isImport = false,
): { value: string; local: boolean } {
  const entry = registry.get(absUrl);
  const local = entry ? AssetRegistry.localPath(entry) : undefined;
  if (!entry || !local) return { value: absUrl, local: false };
  const frag = fragmentOf(absUrl);
  if (context === 'sheet') {
    return { value: isImport ? `./${entry.name}${frag}` : `../${local}${frag}`, local: true };
  }
  return { value: `./${local}${frag}`, local: true };
}

export function cssTargetFn(registry: AssetRegistry, context: RefContext) {
  return (ref: CssRef) =>
    rewriteTarget(registry, ref.absUrl, context, ref.kind === 'css-import').value;
}

export interface HtmlRewriteOutcome {
  localised: number;
  remote: number;
  moduleScripts: number;
}

/** Applies SCR-REWRITE to one page and strips SRI on localised links and scripts (SCR-POST-3). */
export function rewriteHtml(
  $: CheerioAPI,
  refs: HtmlRef[],
  registry: AssetRegistry,
): HtmlRewriteOutcome {
  const out: HtmlRewriteOutcome = { localised: 0, remote: 0, moduleScripts: 0 };

  for (const ref of refs) {
    if (ref.kind === 'html-attr') {
      const t = rewriteTarget(registry, ref.absUrl, 'html');
      if (t.value !== ref.raw) ref.el.attribs[ref.attr] = t.value;
      if (t.local) {
        out.localised++;
        const isSriTarget =
          ref.typeHint === 'stylesheet' || (ref.el.name === 'script' && ref.typeHint === 'script');
        if (isSriTarget) {
          delete ref.el.attribs.integrity;
          delete ref.el.attribs.crossorigin;
        }
        if (
          ref.el.name === 'script' &&
          (ref.el.attribs.type ?? '').trim().toLowerCase() === 'module'
        ) {
          out.moduleScripts++;
        }
      } else {
        out.remote++;
      }
      continue;
    }

    if (ref.kind === 'srcset') {
      let changed = false;
      const candidates = ref.candidates.map(({ candidate, absUrl }) => {
        if (!absUrl) return candidate;
        const t = rewriteTarget(registry, absUrl, 'html');
        if (t.local) out.localised++;
        else out.remote++;
        if (t.value === candidate.url) return candidate;
        changed = true;
        return { ...candidate, url: t.value };
      });
      if (changed) ref.el.attribs[ref.attr] = serializeSrcset(candidates);
      continue;
    }

    const changed = rewriteCssRefs(ref.refs, cssTargetFn(registry, 'inline-css'));
    for (const r of ref.refs) {
      if (rewriteTarget(registry, r.absUrl, 'inline-css').local) out.localised++;
      else out.remote++;
    }
    if (!changed) continue;
    if (ref.attr === 'style') ref.el.attribs.style = stringifyStyleAttr(ref.root);
    else $(ref.el).text(ref.root.toString());
  }
  return out;
}
