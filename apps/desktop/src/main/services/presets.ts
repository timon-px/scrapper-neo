import {
  BUILTIN_PRESET_NAME,
  builtinPresetId,
  defaultPresetOptions,
  sameOptions,
  ScrapeOptions,
  UniqueizeOptions,
  type JobType,
  type Preset,
} from '@scrapper/contracts';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { presets, settings as settingsTable, type PresetRow } from '../db/schema';
import { fail, zodIssues } from '../errors';

export interface PresetDeps {
  now: () => number;
  newId: () => string;
  warn?: (message: string) => void;
}

export const DUPLICATE_PRESET = 'A preset with this name already exists';
export const BUILTIN_LOCKED = "The Default preset can't be changed. Duplicate it to make your own.";

const JOB_TYPES = ['scrape', 'uniqueize'] as const;
const optionsSchema = (type: JobType) => (type === 'scrape' ? ScrapeOptions : UniqueizeOptions);
const builtinType = (id: string): JobType | undefined =>
  JOB_TYPES.find((t) => builtinPresetId(t) === id);
const isReserved = (name: string) => name.toLowerCase() === BUILTIN_PRESET_NAME.toLowerCase();

/**
 * PRE: per type, the fixed built-in "Default" preset (the factory options, never stored) and the
 * user's own presets with unique names (case-insensitive). One preset per type is where new jobs
 * start: the built-in one unless a custom preset is marked (`is_default` in the database).
 */
export class PresetService {
  constructor(
    private readonly db: Db,
    private readonly deps: PresetDeps,
  ) {
    this.renameReserved();
  }

  /** Custom presets named "Default" (allowed before 2.0.5) are renamed once. */
  private renameReserved(): void {
    const clashes = this.db
      .select()
      .from(presets)
      .where(sql`lower(${presets.name}) = lower(${BUILTIN_PRESET_NAME})`)
      .all();
    for (const r of clashes) {
      const name = this.freeName(r.type, `${BUILTIN_PRESET_NAME} (custom)`);
      this.db.update(presets).set({ name }).where(eq(presets.id, r.id)).run();
      this.deps.warn?.(`Preset "${r.name}" renamed to "${name}"`);
    }
  }

  /** `base`, or `base 2`, `base 3`… whichever is not taken. */
  private freeName(type: JobType, base: string): string {
    const taken = new Set(this.rows(type).map((r) => r.name.toLowerCase()));
    if (!taken.has(base.toLowerCase())) return base;
    for (let i = 2; ; i++) {
      const name = `${base} ${i}`;
      if (!taken.has(name.toLowerCase())) return name;
    }
  }

  private rows(type: JobType): PresetRow[] {
    return this.db
      .select()
      .from(presets)
      .where(eq(presets.type, type))
      .orderBy(asc(sql`lower(${presets.name})`))
      .all();
  }

  private builtin(type: JobType, startsHere: boolean): Preset {
    return {
      id: builtinPresetId(type),
      type,
      name: BUILTIN_PRESET_NAME,
      options: defaultPresetOptions(type),
      builtIn: true,
      isStart: startsHere,
      createdAt: 0,
      updatedAt: 0,
    };
  }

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
      options: parsed.success ? parsed.data : defaultPresetOptions(r.type),
      builtIn: false,
      isStart: r.isDefault === 1,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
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
    const clash =
      isReserved(name) ||
      this.db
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

  /** The built-in preset first, then the custom ones by name. */
  list(type: JobType): Preset[] {
    const custom = this.listCustom(type);
    return [this.builtin(type, !custom.some((p) => p.isStart)), ...custom];
  }

  /** Only the user's own presets (export). */
  listCustom(type: JobType): Preset[] {
    return this.rows(type).map((r) => this.toPreset(r));
  }

  get(id: string): Preset {
    const type = builtinType(id);
    if (type) return this.list(type)[0]!;
    return this.toPreset(this.row(id));
  }

  create(input: { type: JobType; name: string; options: unknown; isStart?: boolean }): Preset {
    const name = input.name.trim();
    const options = this.validOptions(input.type, input.options);
    this.assertUniqueName(input.type, name);
    const now = this.deps.now();
    const id = this.deps.newId();
    this.db.transaction((tx) => {
      if (input.isStart) {
        tx.update(presets).set({ isDefault: 0 }).where(eq(presets.type, input.type)).run();
      }
      tx.insert(presets)
        .values({
          id,
          type: input.type,
          name,
          optionsJson: JSON.stringify(options),
          isDefault: input.isStart ? 1 : 0,
          createdAt: now,
          updatedAt: now,
        })
        .run();
    });
    return this.get(id);
  }

  update(input: { id: string; name?: string; options?: unknown; isStart?: boolean }): Preset {
    const type = builtinType(input.id);
    if (type) {
      if (input.name !== undefined || input.options !== undefined) fail('CONFLICT', BUILTIN_LOCKED);
      // Starting with the built-in preset means no custom one is marked.
      if (input.isStart) {
        this.db.update(presets).set({ isDefault: 0 }).where(eq(presets.type, type)).run();
      }
      return this.get(input.id);
    }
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
    if (input.isStart !== undefined) set.isDefault = input.isStart ? 1 : 0;
    this.db.transaction((tx) => {
      if (input.isStart) {
        tx.update(presets)
          .set({ isDefault: 0 })
          .where(and(eq(presets.type, current.type), ne(presets.id, current.id)))
          .run();
      }
      tx.update(presets).set(set).where(eq(presets.id, current.id)).run();
    });
    return this.get(current.id);
  }

  /** Deleting the starting preset makes new jobs start with the built-in one again. */
  delete(id: string): void {
    if (builtinType(id)) fail('CONFLICT', "The Default preset can't be deleted.");
    this.row(id);
    this.db.delete(presets).where(eq(presets.id, id)).run();
  }

  /**
   * Import merge: same-name presets (per type, case-insensitive) are replaced. A preset named
   * "Default" (exports from before 2.0.5) gets a free name instead. In the export file
   * `isDefault` (its name since 2.0.0) marks the starting preset.
   */
  importPresets(
    items: ReadonlyArray<{ type: JobType; name: string; options: unknown; isDefault?: boolean }>,
  ): number {
    let count = 0;
    for (const item of items) {
      const parsed = optionsSchema(item.type).safeParse(item.options);
      const trimmed = item.name.trim();
      if (!parsed.success || trimmed.length < 1 || trimmed.length > 60) continue;
      const name = isReserved(trimmed)
        ? this.freeName(item.type, `${BUILTIN_PRESET_NAME} (custom)`)
        : trimmed;
      const existing = this.db
        .select()
        .from(presets)
        .where(and(eq(presets.type, item.type), sql`lower(${presets.name}) = lower(${name})`))
        .get();
      const fields = { name, options: parsed.data, isStart: Boolean(item.isDefault) };
      if (existing) this.update({ id: existing.id, ...fields });
      else this.create({ type: item.type, ...fields });
      count++;
    }
    return count;
  }

  /**
   * Before 2.0.5 the capture and uniqueize options also lived in Settings ("Capture defaults",
   * "Uniqueize defaults"). Values that differ from the factory defaults become a "My defaults"
   * preset that new jobs start with (unless a preset already was), so nothing changes for the
   * user; then the old keys are removed. Runs once: later starts find no old keys.
   */
  adoptLegacyDefaults(): void {
    const legacy: Record<JobType, readonly string[]> = {
      scrape: ['stripTrackers', 'replaceLinks', 'linkPlaceholder', 'computedStyles'],
      // onCollision stays: since 2.0.6 it is a uniqueize setting again (Settings → Uniqueize).
      uniqueize: ['transforms', 'linkPlaceholder'],
    };
    for (const type of JOB_TYPES) {
      const row = this.db.select().from(settingsTable).where(eq(settingsTable.key, type)).get();
      if (!row) continue;
      let stored: unknown;
      try {
        stored = JSON.parse(row.valueJson);
      } catch {
        continue;
      }
      if (!stored || typeof stored !== 'object') continue;
      const old = stored as Record<string, unknown>;
      const keys = legacy[type].filter((k) => k in old);
      if (!keys.length) continue;
      const options = optionsSchema(type).safeParse({
        ...defaultPresetOptions(type),
        ...Object.fromEntries(keys.map((k) => [k, old[k]])),
      });
      const hasStart = this.rows(type).some((r) => r.isDefault === 1);
      if (options.success && !sameOptions(options.data, defaultPresetOptions(type)) && !hasStart) {
        this.create({
          type,
          name: this.freeName(type, 'My defaults'),
          options: options.data,
          isStart: true,
        });
      }
      const rest = Object.fromEntries(Object.entries(old).filter(([k]) => !keys.includes(k)));
      this.db
        .update(settingsTable)
        .set({ valueJson: JSON.stringify(rest), updatedAt: this.deps.now() })
        .where(eq(settingsTable.key, type))
        .run();
    }
  }
}
