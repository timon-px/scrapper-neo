import type { FilterSnapshot } from '@scrapper/contracts';
import type { CheerioAPI } from 'cheerio';
import { resolveReference } from '../url/resolve';

export interface FilterOutcome {
  removed: number;
  /** One line per removed element: "Removed tracker: <selector|keyword>". */
  logs: string[];
  warnings: string[];
}

/** FLT-1…3, run in order before discovery. Matching of keywords is case-insensitive. */
export function applyFilters(
  $: CheerioAPI,
  filters: FilterSnapshot,
  baseUrl: string,
): FilterOutcome {
  const out: FilterOutcome = { removed: 0, logs: [], warnings: [] };

  // FLT-1 element selectors
  for (const selector of filters.elementSelectors) {
    let matches;
    try {
      matches = $(selector);
    } catch {
      out.warnings.push(`Invalid filter selector: ${selector}`);
      continue;
    }
    matches.each((_, el) => {
      $(el).remove();
      out.removed++;
      out.logs.push(`Removed tracker: ${selector}`);
    });
  }

  // FLT-2 source keywords
  const srcKeywords = filters.srcKeywords.map((k) => k.toLowerCase()).filter(Boolean);
  if (srcKeywords.length) {
    $('script[src], iframe[src]').each((_, el) => {
      const raw = ($(el).attr('src') ?? '').toLowerCase();
      const abs = (resolveReference(raw, baseUrl) ?? '').toLowerCase();
      const hit = srcKeywords.find((k) => raw.includes(k) || abs.includes(k));
      if (hit) {
        $(el).remove();
        out.removed++;
        out.logs.push(`Removed tracker: ${hit}`);
      }
    });
  }

  // FLT-3 inline keywords (changed: case-insensitive)
  const inlineKeywords = filters.inlineKeywords.map((k) => k.toLowerCase()).filter(Boolean);
  if (inlineKeywords.length) {
    $('script:not([src])').each((_, el) => {
      const text = $(el).text().toLowerCase();
      const hit = inlineKeywords.find((k) => text.includes(k));
      if (hit) {
        $(el).remove();
        out.removed++;
        out.logs.push(`Removed tracker: ${hit}`);
      }
    });
  }

  if (out.removed > 0) {
    out.warnings.push(`Removed ${out.removed} tracker element${out.removed === 1 ? '' : 's'}`);
  }
  return out;
}

/** Validates a selector with the engine's selector engine (FLT-EDIT). */
export function isValidSelector($: CheerioAPI, selector: string): boolean {
  try {
    $(selector);
    return true;
  } catch {
    return false;
  }
}
