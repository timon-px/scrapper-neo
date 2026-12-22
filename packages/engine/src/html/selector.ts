import { select } from 'cheerio-select';
import { Element } from 'domhandler';

// One detached element: enough for the selector engine to parse and compile every selector.
const PROBE = [new Element('div', {})];

/**
 * FLT-EDIT: true when cheerio accepts the selector. Uses cheerio's own selector engine
 * (cheerio-select) without loading the HTML parser, so the main process can validate cheaply.
 */
export function isValidSelectorText(selector: string): boolean {
  try {
    select(selector, PROBE);
    return true;
  } catch {
    return false;
  }
}
