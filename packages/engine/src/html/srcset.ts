export interface SrcsetCandidate {
  url: string;
  /** Descriptors as written (e.g. `2x`, `640w`), whitespace-normalised; empty when none. */
  descriptor: string;
}

const WS = /[\t\n\f\r ]/;

/**
 * Parses a srcset attribute following the HTML "parse a srcset attribute" algorithm
 * (URL collection and descriptor tokenisation). Descriptors are kept verbatim.
 */
export function parseSrcset(input: string): SrcsetCandidate[] {
  const out: SrcsetCandidate[] = [];
  let pos = 0;
  const len = input.length;

  while (pos < len) {
    // Skip whitespace and commas.
    while (pos < len && (WS.test(input[pos]!) || input[pos] === ',')) pos++;
    if (pos >= len) break;

    // Collect the URL: a run of non-whitespace characters.
    const start = pos;
    while (pos < len && !WS.test(input[pos]!)) pos++;
    let url = input.slice(start, pos);

    if (url.endsWith(',')) {
      url = url.replace(/,+$/, '');
      if (url) out.push({ url, descriptor: '' });
      continue;
    }

    // Tokenise descriptors until a comma outside parentheses.
    const tokens: string[] = [];
    let current = '';
    let inParens = false;
    while (pos < len) {
      const c = input[pos]!;
      if (inParens) {
        current += c;
        if (c === ')') inParens = false;
        pos++;
        continue;
      }
      if (c === ',') {
        pos++;
        break;
      }
      if (WS.test(c)) {
        if (current) tokens.push(current);
        current = '';
        pos++;
        continue;
      }
      if (c === '(') inParens = true;
      current += c;
      pos++;
    }
    if (current) tokens.push(current);
    if (url) out.push({ url, descriptor: tokens.join(' ') });
  }
  return out;
}

export function serializeSrcset(candidates: SrcsetCandidate[]): string {
  return candidates.map((c) => (c.descriptor ? `${c.url} ${c.descriptor}` : c.url)).join(', ');
}
