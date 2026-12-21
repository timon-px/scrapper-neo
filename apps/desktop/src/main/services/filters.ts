import type { FilterList, FilterRule, FilterSnapshot } from '@scrapper/contracts';
import { defaultFilterRules } from '@scrapper/engine';
import { and, asc, eq } from 'drizzle-orm';
import type { Db } from '../db';
import { filterRules, type FilterRuleRow } from '../db/schema';
import { fail } from '../errors';

export interface FilterDeps {
  now: () => number;
  newId: () => string;
  /** Engine-side CSS selector check (cheerio's selector engine). */
  isValidSelector: (selector: string) => boolean;
}

const DUPLICATE = 'This rule is already in the list';
const INVALID_SELECTOR = 'Not a valid CSS selector';

function toRule(r: FilterRuleRow): FilterRule {
  return {
    id: r.id,
    list: r.list,
    value: r.value,
    enabled: r.enabled === 1,
    builtin: r.builtin === 1,
    ...(r.note ? { note: r.note } : {}),
    createdAt: r.createdAt,
  };
}

/** FLT-EDIT: three lists; built-ins can be disabled but not edited or deleted. */
export class FilterService {
  constructor(
    private readonly db: Db,
    private readonly deps: FilterDeps,
  ) {}

  /** Inserts the built-in rules that are missing (first run and new defaults). */
  seed(): number {
    let added = 0;
    const now = this.deps.now();
    this.db.transaction((tx) => {
      for (const rule of defaultFilterRules()) {
        const res = tx
          .insert(filterRules)
          .values({
            id: this.deps.newId(),
            list: rule.list,
            value: rule.value,
            enabled: 1,
            builtin: 1,
            note: rule.note ?? null,
            createdAt: now,
          })
          .onConflictDoNothing()
          .run();
        added += res.changes;
      }
    });
    return added;
  }

  list(list?: FilterList): FilterRule[] {
    const q = this.db.select().from(filterRules);
    const rows = (list ? q.where(eq(filterRules.list, list)) : q)
      .orderBy(asc(filterRules.list), asc(filterRules.builtin), asc(filterRules.createdAt))
      .all();
    // Built-ins first, then custom rules in creation order.
    return rows
      .map(toRule)
      .sort((a, b) =>
        a.list === b.list ? Number(b.builtin) - Number(a.builtin) || a.createdAt - b.createdAt : 0,
      );
  }

  private getRow(id: string): FilterRuleRow {
    const row = this.db.select().from(filterRules).where(eq(filterRules.id, id)).get();
    if (!row) fail('NOT_FOUND', 'This rule no longer exists.');
    return row;
  }

  private checkValue(list: FilterList, value: string, exceptId?: string): void {
    if (list === 'element_selector' && !this.deps.isValidSelector(value)) {
      fail('VALIDATION_ERROR', INVALID_SELECTOR, {
        issues: [{ path: ['value'], message: INVALID_SELECTOR }],
      });
    }
    const existing = this.db
      .select({ id: filterRules.id })
      .from(filterRules)
      .where(and(eq(filterRules.list, list), eq(filterRules.value, value)))
      .get();
    if (existing && existing.id !== exceptId) fail('CONFLICT', DUPLICATE);
  }

  create(input: { list: FilterList; value: string; note?: string }): FilterRule {
    this.checkValue(input.list, input.value);
    const row = {
      id: this.deps.newId(),
      list: input.list,
      value: input.value,
      enabled: 1,
      builtin: 0,
      note: input.note ?? null,
      createdAt: this.deps.now(),
    };
    this.db.insert(filterRules).values(row).run();
    return toRule(row);
  }

  update(input: {
    id: string;
    value?: string;
    enabled?: boolean;
    note?: string | null;
  }): FilterRule {
    const row = this.getRow(input.id);
    if (input.value !== undefined && input.value !== row.value) {
      if (row.builtin === 1)
        fail('PERMISSION_DENIED', "Built-in rules can't be edited. Disable it instead.");
      this.checkValue(row.list, input.value, row.id);
    }
    const set: Partial<FilterRuleRow> = {};
    if (input.value !== undefined) set.value = input.value;
    if (input.enabled !== undefined) set.enabled = input.enabled ? 1 : 0;
    if (input.note !== undefined) set.note = input.note;
    if (Object.keys(set).length) {
      this.db.update(filterRules).set(set).where(eq(filterRules.id, row.id)).run();
    }
    return toRule(this.getRow(row.id));
  }

  delete(id: string): void {
    const row = this.getRow(id);
    if (row.builtin === 1)
      fail('PERMISSION_DENIED', "Built-in rules can't be deleted. Disable it instead.");
    this.db.delete(filterRules).where(eq(filterRules.id, id)).run();
  }

  /** Deletes custom rules and re-enables the built-ins (optionally for one list). */
  resetDefaults(list?: FilterList): FilterRule[] {
    this.db.transaction((tx) => {
      const scope = (cond: ReturnType<typeof eq>) =>
        list ? and(cond, eq(filterRules.list, list)) : cond;
      tx.delete(filterRules)
        .where(scope(eq(filterRules.builtin, 0)))
        .run();
      tx.update(filterRules)
        .set({ enabled: 1 })
        .where(scope(eq(filterRules.builtin, 1)))
        .run();
    });
    this.seed();
    return this.list(list);
  }

  /** The enabled rules, snapshotted into a scrape job's options. */
  snapshot(): FilterSnapshot {
    const rules = this.list().filter((r) => r.enabled);
    const of = (l: FilterList) => rules.filter((r) => r.list === l).map((r) => r.value);
    return {
      elementSelectors: of('element_selector'),
      srcKeywords: of('src_keyword'),
      inlineKeywords: of('inline_keyword'),
    };
  }

  /** Export shape: custom rules plus disabled built-ins. */
  exportable(): {
    custom: Array<Pick<FilterRule, 'list' | 'value' | 'enabled' | 'note'>>;
    disabledBuiltins: Array<Pick<FilterRule, 'list' | 'value'>>;
  } {
    const all = this.list();
    return {
      custom: all
        .filter((r) => !r.builtin)
        .map((r) => ({
          list: r.list,
          value: r.value,
          enabled: r.enabled,
          ...(r.note ? { note: r.note } : {}),
        })),
      disabledBuiltins: all
        .filter((r) => r.builtin && !r.enabled)
        .map((r) => ({ list: r.list, value: r.value })),
    };
  }

  /** Import merge: rules deduplicated by (list, value). Returns the number of rules added or changed. */
  importRules(data: ReturnType<FilterService['exportable']>): number {
    let changed = 0;
    this.db.transaction((tx) => {
      for (const rule of data.custom) {
        if (rule.list === 'element_selector' && !this.deps.isValidSelector(rule.value)) continue;
        const res = tx
          .insert(filterRules)
          .values({
            id: this.deps.newId(),
            list: rule.list,
            value: rule.value,
            enabled: rule.enabled ? 1 : 0,
            builtin: 0,
            note: rule.note ?? null,
            createdAt: this.deps.now(),
          })
          .onConflictDoNothing()
          .run();
        changed += res.changes;
      }
      for (const rule of data.disabledBuiltins) {
        const res = tx
          .update(filterRules)
          .set({ enabled: 0 })
          .where(
            and(
              eq(filterRules.list, rule.list),
              eq(filterRules.value, rule.value),
              eq(filterRules.builtin, 1),
            ),
          )
          .run();
        changed += res.changes;
      }
    });
    return changed;
  }
}
