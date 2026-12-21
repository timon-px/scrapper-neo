import { z } from 'zod';

export const FilterList = z.enum(['element_selector', 'src_keyword', 'inline_keyword']);
export type FilterList = z.infer<typeof FilterList>;

export interface FilterRule {
  id: string;
  list: FilterList;
  value: string;
  enabled: boolean;
  builtin: boolean;
  note?: string;
  createdAt: number;
}

export const FilterValue = z.string().trim().min(1).max(500);

export interface FilterSnapshot {
  elementSelectors: string[];
  srcKeywords: string[];
  inlineKeywords: string[];
}
