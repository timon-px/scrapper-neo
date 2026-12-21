import {
  ScrapeOptions,
  TransformFlags,
  UniqueizeOptions,
  type JobType,
  type Preset,
} from '@scrapper/contracts';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { presets, type PresetRow } from '../db/schema';
import { fail, zodIssues } from '../errors';

export interface PresetDeps {
  now: () => number;
  newId: () => string;
  warn?: (message: string) => void;
}

export const DUPLICATE_PRESET = 'A preset with this name already exists';

const optionsSchema = (type: JobType) => (type === 'scrape' ? ScrapeOptions : UniqueizeOptions);

/** PRE: named option sets per type, one default per type, unique names (case-insensitive). */
export class PresetService {
  constructor(
    private readonly db: Db,
    private readonly deps: PresetDeps,
  ) {}

  private toPreset(r: PresetRow): Preset {
    let options: unknown = {};
    try {
      options = JSON.parse(r.optionsJson);
    } catch {
      /* handled below */
    }
    const parsed = optionsSchema(r.type).safeParse(options);
    if (!parsed.success) {
      this.deps.warn?.(`Preset "${r.name}" has invalid stored options; using defaults`);
    }
    return {
      id: r.id,
      type: r.type,
      name: r.name,
      options: parsed.success ? parsed.data : this.defaultOptions(r.type),
      isDefault: r.isDefault === 1,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    };
  }

  private defaultOptions(type: JobType): Preset['options'] {
    return type === 'scrape'
      ? {
          stripTrackers: true,
          replaceLinks: false,
          linkPlaceholder: '{offer}',
          computedStyles: false,
        }
      : {
          transforms: TransformFlags.parse({}),
          linkPlaceholder: '{offer}',
          onCollision: 'overwrite',
        };
  }

  private validOptions(type: JobType, options: unknown): Preset['options'] {
    const parsed = optionsSchema(type).safeParse(options);
    if (!parsed.success) {
      fail('VALIDATION_ERROR', 'These options are not valid for this preset type.', {
        issues: zodIssues(parsed.error.issues).map((i) => ({ ...i, path: ['options', ...i.path] })),
      });
    }
    return parsed.data;
  }

  private row(id: string): PresetRow {
    const r = this.db.select().from(presets).where(eq(presets.id, id)).get();
    if (!r) fail('NOT_FOUND', 'This preset no longer exists.');
    return r;
  }

  private assertUniqueName(type: JobType, name: string, exceptId?: string): void {
    const clash = this.db
      .select({ id: presets.id })
      .from(presets)
      .where(
        and(
          eq(presets.type, type),
          sql`lower(${presets.name}) = lower(${name})`,
          exceptId ? ne(presets.id, exceptId) : undefined,
        ),
      )
      .get();
    if (clash) {
      fail('CONFLICT', DUPLICATE_PRESET, {
        issues: [{ path: ['name'], message: DUPLICATE_PRESET }],
      });
    }
  }

  list(type: JobType): Preset[] {
    return this.db
      .select()
      .from(presets)
      .where(eq(presets.type, type))
      .orderBy(asc(sql`lower(${presets.name})`))
      .all()
      .map((r) => this.toPreset(r));
  }

  get(id: string): Preset {
    return this.toPreset(this.row(id));
  }

  getDefault(type: JobType): Preset | undefined {
    const r = this.db
      .select()
      .from(presets)
      .where(and(eq(presets.type, type), eq(presets.isDefault, 1)))
      .get();
    return r ? this.toPreset(r) : undefined;
  }

  create(input: { type: JobType; name: string; options: unknown; isDefault?: boolean }): Preset {
    const name = input.name.trim();
    const options = this.validOptions(input.type, input.options);
    this.assertUniqueName(input.type, name);
    const now = this.deps.now();
    const id = this.deps.newId();
    this.db.transaction((tx) => {
      if (input.isDefault) {
        tx.update(presets).set({ isDefault: 0 }).where(eq(presets.type, input.type)).run();
      }
      tx.insert(presets)
        .values({
          id,
          type: input.type,
          name,
          optionsJson: JSON.stringify(options),
          isDefault: input.isDefault ? 1 : 0,
          createdAt: now,
          updatedAt: now,
        })
        .run();
    });
    return this.get(id);
  }

  update(input: { id: string; name?: string; options?: unknown; isDefault?: boolean }): Preset {
    const current = this.row(input.id);
    const set: Partial<PresetRow> = { updatedAt: this.deps.now() };
    if (input.name !== undefined) {
      const name = input.name.trim();
      this.assertUniqueName(current.type, name, current.id);
      set.name = name;
    }
    if (input.options !== undefined) {
      set.optionsJson = JSON.stringify(this.validOptions(current.type, input.options));
    }
    if (input.isDefault !== undefined) set.isDefault = input.isDefault ? 1 : 0;
    this.db.transaction((tx) => {
      if (input.isDefault) {
        tx.update(presets)
          .set({ isDefault: 0 })
          .where(and(eq(presets.type, current.type), ne(presets.id, current.id)))
          .run();
      }
      tx.update(presets).set(set).where(eq(presets.id, current.id)).run();
    });
    return this.get(current.id);
  }

  delete(id: string): void {
    this.row(id);
    this.db.delete(presets).where(eq(presets.id, id)).run();
  }

  /** Import merge: same-name presets (per type, case-insensitive) are replaced. */
  importPresets(
    items: ReadonlyArray<{ type: JobType; name: string; options: unknown; isDefault?: boolean }>,
  ): number {
    let count = 0;
    for (const item of items) {
      const parsed = optionsSchema(item.type).safeParse(item.options);
      const name = item.name.trim();
      if (!parsed.success || name.length < 1 || name.length > 60) continue;
      const existing = this.db
        .select()
        .from(presets)
        .where(and(eq(presets.type, item.type), sql`lower(${presets.name}) = lower(${name})`))
        .get();
      if (existing) {
        this.update({
          id: existing.id,
          name,
          options: parsed.data,
          isDefault: Boolean(item.isDefault),
        });
      } else {
        this.create({
          type: item.type,
          name,
          options: parsed.data,
          isDefault: Boolean(item.isDefault),
        });
      }
      count++;
    }
    return count;
  }
}
