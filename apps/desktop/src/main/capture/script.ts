/** What the CAP-3 snapshot script returns from the page's main world. */
export interface RawSnapshot {
  html: string;
  url: string;
  title: string;
  styles: string | null;
  unreadable: string[];
}

/**
 * CAP-3: the snapshot script, run in the page's main world with `executeJavaScript`.
 * `__WANT_STYLES__` is substituted with the job's `computedStyles` value.
 */
const TEMPLATE = `(() => {
  const dt = document.doctype;
  const doctype = dt ? \`<!DOCTYPE \${dt.name}\${dt.publicId ? \` PUBLIC "\${dt.publicId}"\` : ''}\${!dt.publicId && dt.systemId ? ' SYSTEM' : ''}\${dt.systemId ? \` "\${dt.systemId}"\` : ''}>\\n\` : '';
  const html = doctype + document.documentElement.outerHTML;
  let styles = null; const unreadable = [];
  if (__WANT_STYLES__) {
    styles = '';
    const sheets = [...document.styleSheets, ...(document.adoptedStyleSheets || [])];
    for (const sheet of sheets) {
      try { for (const rule of sheet.cssRules) styles += rule.cssText + '\\n'; }
      catch { if (sheet.href) unreadable.push(sheet.href); }
    }
  }
  return { html, url: location.href, title: document.title, styles, unreadable };
})()`;

export function snapshotScript(wantStyles: boolean): string {
  return TEMPLATE.replace('__WANT_STYLES__', wantStyles ? 'true' : 'false');
}

/** Validates what came back from the page; anything unexpected is a capture failure. */
export function parseSnapshot(value: unknown): RawSnapshot {
  if (typeof value !== 'object' || value === null) {
    throw new Error('the page returned no document');
  }
  const v = value as Record<string, unknown>;
  if (typeof v.html !== 'string' || v.html.length === 0) {
    throw new Error('the page returned no document');
  }
  if (typeof v.url !== 'string') throw new Error('the page address is unknown');
  const unreadable = Array.isArray(v.unreadable)
    ? v.unreadable.filter((u): u is string => typeof u === 'string')
    : [];
  return {
    html: v.html,
    url: v.url,
    title: typeof v.title === 'string' ? v.title : '',
    styles: typeof v.styles === 'string' ? v.styles : null,
    unreadable,
  };
}
