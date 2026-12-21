/** T10 homoglyph pairs: Cyrillic → Latin (parity table). */
export const HOMOGLYPH_PAIRS: ReadonlyArray<readonly [cyrillic: string, latin: string]> = [
  ['а', 'a'],
  ['е', 'e'],
  ['о', 'o'],
  ['с', 'c'],
  ['х', 'x'],
  ['і', 'i'],
  ['А', 'A'],
  ['В', 'B'],
  ['Е', 'E'],
  ['М', 'M'],
  ['Н', 'H'],
  ['О', 'O'],
  ['Р', 'P'],
  ['С', 'C'],
  ['Т', 'T'],
  ['Х', 'X'],
];

const SWAP = new Map<string, string>();
for (const [cyr, lat] of HOMOGLYPH_PAIRS) {
  SWAP.set(cyr, lat);
  SWAP.set(lat, cyr);
}

/** Swaps mapped characters in both directions; applying it twice restores the input. */
export function swapHomoglyphs(text: string): string {
  let out = '';
  for (const ch of text) out += SWAP.get(ch) ?? ch;
  return out;
}
