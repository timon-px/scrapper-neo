/** UNQ-IO-3: PHP blocks, including an unterminated block at the end of the file. */
export const PHP_BLOCK_RE = /<\?(?!xml)(?:php\b|=)?[\s\S]*?(?:\?>|$)/gi;

const INLINE_OPEN = '';
const INLINE_CLOSE = '';
const INLINE_TOKEN_RE = /(\d+)/g;
const COMMENT_TOKEN_RE = /<!--scrapper-php:(\d+)-->/g;

export interface ProtectedSource {
  text: string;
  blocks: string[];
}

/** True when the block stands between tags, where a text token would be moved by the parser. */
function standsBetweenTags(source: string, start: number, end: number): boolean {
  const before = source.slice(0, start).replace(/\s+$/, '');
  const after = source.slice(end).replace(/^\s+/, '');
  if (!(before === '' || before.endsWith('>')) || !(after === '' || after.startsWith('<'))) {
    return false;
  }
  // Inside <title>/<textarea> a comment would be escaped, so use the inline token there.
  return !/<(title|textarea)\b[^>]*>$/i.test(before);
}

/**
 * Replaces PHP blocks with tokens before HTML parsing. Blocks standing between tags become an
 * HTML comment (keeps them in place, e.g. in `<head>`); all others become a private-use
 * character token that survives text, attribute values and raw-text elements unchanged.
 */
export function protectPhp(source: string): ProtectedSource {
  const blocks: string[] = [];
  const text = source.replace(PHP_BLOCK_RE, (match, offset: number) => {
    if (match === '') return match;
    const i = blocks.push(match) - 1;
    return standsBetweenTags(source, offset, offset + match.length)
      ? `<!--scrapper-php:${i}-->`
      : `${INLINE_OPEN}${i}${INLINE_CLOSE}`;
  });
  return { text, blocks };
}

/** Restores PHP blocks; `missing` counts blocks whose token was removed by a transform. */
export function restorePhp(
  html: string,
  blocks: readonly string[],
): { text: string; missing: number } {
  const found = new Set<number>();
  const put = (_m: string, idx: string) => {
    const i = Number(idx);
    const block = blocks[i];
    if (block === undefined) return _m;
    found.add(i);
    return block;
  };
  const text = html.replace(COMMENT_TOKEN_RE, put).replace(INLINE_TOKEN_RE, put);
  return { text, missing: blocks.length - found.size };
}
