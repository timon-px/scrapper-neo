import { sql } from 'drizzle-orm';
import {
  type AnySQLiteColumn,
  check,
  index,
  integer,
  sqliteTable,
  text,
  unique,
} from 'drizzle-orm/sqlite-core';

/** PART 8 §1.1 (normative DDL), expressed in Drizzle. */
export const presets = sqliteTable(
  'presets',
  {
    id: text('id').primaryKey(),
    type: text('type', { enum: ['scrape', 'uniqueize'] }).notNull(),
    name: text('name').notNull(),
    optionsJson: text('options_json').notNull(),
    isDefault: integer('is_default').notNull().default(0),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    unique().on(t.type, t.name),
    check('presets_type', sql`${t.type} IN ('scrape','uniqueize')`),
    check('presets_name', sql`length(${t.name}) BETWEEN 1 AND 60`),
    check('presets_default', sql`${t.isDefault} IN (0,1)`),
  ],
);

export const jobs = sqliteTable(
  'jobs',
  {
    id: text('id').primaryKey(),
    type: text('type', { enum: ['scrape', 'uniqueize'] }).notNull(),
    mode: text('mode', { enum: ['static', 'interactive'] }),
    status: text('status', {
      enum: [
        'queued',
        'awaiting_capture',
        'running',
        'succeeded',
        'partial',
        'failed',
        'cancelled',
      ],
    }).notNull(),
    title: text('title').notNull(),
    inputJson: text('input_json').notNull(),
    optionsJson: text('options_json').notNull(),
    outputDir: text('output_dir'),
    summaryJson: text('summary_json'),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    /** The translation of error_message (docs/I18N.md): its catalog key and values (JSON). */
    errorKey: text('error_key'),
    errorParamsJson: text('error_params_json'),
    parentJobId: text('parent_job_id').references((): AnySQLiteColumn => jobs.id, {
      onDelete: 'set null',
    }),
    presetId: text('preset_id').references(() => presets.id, { onDelete: 'set null' }),
    createdAt: integer('created_at').notNull(),
    startedAt: integer('started_at'),
    finishedAt: integer('finished_at'),
  },
  (t) => [
    index('idx_jobs_created').on(sql`${t.createdAt} DESC`),
    index('idx_jobs_type_stat').on(t.type, t.status),
    check('jobs_type', sql`${t.type} IN ('scrape','uniqueize')`),
    check('jobs_mode', sql`${t.mode} IN ('static','interactive')`),
    check(
      'jobs_status',
      sql`${t.status} IN ('queued','awaiting_capture','running','succeeded','partial','failed','cancelled')`,
    ),
  ],
);

export const jobOutputs = sqliteTable(
  'job_outputs',
  {
    id: text('id').primaryKey(),
    jobId: text('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['page', 'uniqueized'] }).notNull(),
    ordinal: integer('ordinal').notNull(),
    path: text('path').notNull(),
    source: text('source').notNull(),
    status: text('status', { enum: ['ok', 'failed', 'skipped'] }).notNull(),
    bytes: integer('bytes'),
    httpStatus: integer('http_status'),
    error: text('error'),
  },
  (t) => [
    unique().on(t.jobId, t.kind, t.ordinal),
    check('job_outputs_kind', sql`${t.kind} IN ('page','uniqueized')`),
    check('job_outputs_status', sql`${t.status} IN ('ok','failed','skipped')`),
  ],
);

export const jobAssets = sqliteTable(
  'job_assets',
  {
    id: text('id').primaryKey(),
    jobId: text('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    type: text('type', {
      enum: ['stylesheet', 'script', 'image', 'font', 'video', 'audio', 'asset'],
    }).notNull(),
    localPath: text('local_path'),
    status: text('status', { enum: ['pending', 'downloaded', 'failed', 'skipped'] }).notNull(),
    httpStatus: integer('http_status'),
    bytes: integer('bytes'),
    contentType: text('content_type'),
    error: text('error'),
    attempts: integer('attempts').notNull().default(0),
    referencedBy: text('referenced_by').notNull(),
  },
  (t) => [
    unique().on(t.jobId, t.url),
    index('idx_assets_job_status').on(t.jobId, t.status),
    check(
      'job_assets_type',
      sql`${t.type} IN ('stylesheet','script','image','font','video','audio','asset')`,
    ),
    check('job_assets_status', sql`${t.status} IN ('pending','downloaded','failed','skipped')`),
  ],
);

export const jobLogs = sqliteTable(
  'job_logs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    jobId: text('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    ts: integer('ts').notNull(),
    level: text('level', { enum: ['debug', 'info', 'warn', 'error'] }).notNull(),
    message: text('message').notNull(),
  },
  (t) => [
    index('idx_logs_job').on(t.jobId, t.id),
    check('job_logs_level', sql`${t.level} IN ('debug','info','warn','error')`),
  ],
);

export const filterRules = sqliteTable(
  'filter_rules',
  {
    id: text('id').primaryKey(),
    list: text('list', {
      enum: ['element_selector', 'src_keyword', 'inline_keyword'],
    }).notNull(),
    value: text('value').notNull(),
    enabled: integer('enabled').notNull().default(1),
    builtin: integer('builtin').notNull().default(0),
    note: text('note'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    unique().on(t.list, t.value),
    check(
      'filter_rules_list',
      sql`${t.list} IN ('element_selector','src_keyword','inline_keyword')`,
    ),
    check('filter_rules_value', sql`length(${t.value}) BETWEEN 1 AND 500`),
  ],
);

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  valueJson: text('value_json').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export type JobRow = typeof jobs.$inferSelect;
export type JobInsert = typeof jobs.$inferInsert;
export type PresetRow = typeof presets.$inferSelect;
export type FilterRuleRow = typeof filterRules.$inferSelect;
export type JobOutputRow = typeof jobOutputs.$inferSelect;
export type JobAssetRow = typeof jobAssets.$inferSelect;
export type JobLogRow = typeof jobLogs.$inferSelect;
