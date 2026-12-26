import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  MIGRATIONS,
  MigrationError,
  migrate,
  openDatabase,
  type DbHandle,
} from '../../src/main/db';
import type { jobs } from '../../src/main/db/schema';
import { presets } from '../../src/main/db/schema';
import { JobRepository, MAX_LOG_LINES } from '../../src/main/jobs/repository';
import { tempDir } from './helpers';

const baseJob = (id: string, over: Partial<typeof jobs.$inferInsert> = {}) => ({
  id,
  type: 'uniqueize' as const,
  status: 'succeeded' as const,
  title: id,
  inputJson: '{}',
  optionsJson: '{}',
  createdAt: 1000,
  ...over,
});

describe('migrations', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await tempDir();
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('bundles the drizzle-kit migrations in order', () => {
    expect(MIGRATIONS.map((m) => m.id)).toEqual(['0000_init', '0001_job_error_key']);
    expect(MIGRATIONS[0]!.sql).toContain('CREATE TABLE `jobs`');
  });

  it('upgrades a 2.1.5 database and keeps every job, output, asset, log and setting', () => {
    const file = join(dir, 'upgrade.db');
    const old = openDatabase(file, MIGRATIONS.slice(0, 1));
    old.sqlite.exec(`
      INSERT INTO jobs (id, type, mode, status, title, input_json, options_json, error_code, error_message, created_at)
        VALUES ('J', 'scrape', 'static', 'failed', 'x.test', '{}', '{}', 'FS_ERROR', 'disk full', 1);
      INSERT INTO job_outputs (id, job_id, kind, ordinal, path, source, status)
        VALUES ('O', 'J', 'page', 0, '/x', 'https://x.test/', 'ok');
      INSERT INTO job_assets (id, job_id, url, type, status, referenced_by)
        VALUES ('A', 'J', 'https://x.test/a', 'image', 'failed', '[0]');
      INSERT INTO job_logs (job_id, ts, level, message) VALUES ('J', 1, 'info', 'hello');
      INSERT INTO settings (key, value_json, updated_at) VALUES ('general', '{"theme":"dark"}', 1);
    `);
    old.close();

    const h = openDatabase(file);
    const count = (table: string) =>
      (h.sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;
    for (const table of ['jobs', 'job_outputs', 'job_assets', 'job_logs', 'settings']) {
      expect([table, count(table)]).toEqual([table, 1]);
    }
    // An error stored before it had a translation key keeps its English text.
    const repo = new JobRepository(h.db);
    expect(repo.toDTO(repo.getRow('J')!)).toMatchObject({
      status: 'failed',
      error: { code: 'FS_ERROR', message: 'disk full' },
    });
    h.close();
  });

  it('migrates an empty file database up, sets pragmas, and is idempotent', () => {
    const file = join(dir, 'scrapper.db');
    const h = openDatabase(file);
    const tables = (
      h.sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
        .all() as Array<{ name: string }>
    ).map((t) => t.name);
    expect(tables).toEqual(
      expect.arrayContaining([
        'jobs',
        'job_outputs',
        'job_assets',
        'job_logs',
        'presets',
        'filter_rules',
        'settings',
        '__migrations',
      ]),
    );
    expect(h.sqlite.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(h.sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(h.sqlite.pragma('busy_timeout', { simple: true })).toBe(5000);
    h.close();
    const again = openDatabase(file);
    expect(migrate(again.sqlite)).toEqual([]);
    again.close();
  });

  it('rolls back every pending migration when one fails', () => {
    const sqlite = new Database(':memory:');
    const bad = [
      { id: '0001_ok', sql: 'CREATE TABLE a (x INTEGER);' },
      {
        id: '0002_bad',
        sql: 'CREATE TABLE b (x INTEGER);--> statement-breakpoint\nNOT VALID SQL;',
      },
    ];
    expect(() => migrate(sqlite, bad)).toThrow(MigrationError);
    expect(() => migrate(sqlite, bad)).toThrow(/0002_bad/);
    const names = (
      sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{
        name: string;
      }>
    ).map((r) => r.name);
    expect(names).toEqual(['__migrations']);
    sqlite.close();
  });
});

describe('constraints and cascades', () => {
  let h: DbHandle;
  let repo: JobRepository;
  beforeEach(() => {
    h = openDatabase(':memory:');
    repo = new JobRepository(h.db);
  });
  afterEach(() => h.close());

  it('enforces CHECK constraints', () => {
    const insert = (sql: string) => () => h.sqlite.exec(sql);
    expect(
      insert(
        "INSERT INTO jobs (id,type,status,title,input_json,options_json,created_at) VALUES ('a','crawl','queued','t','{}','{}',1)",
      ),
    ).toThrow(/CHECK/);
    expect(
      insert(
        "INSERT INTO jobs (id,type,status,title,input_json,options_json,created_at) VALUES ('a','scrape','done','t','{}','{}',1)",
      ),
    ).toThrow(/CHECK/);
    expect(
      insert(
        "INSERT INTO presets (id,type,name,options_json,created_at,updated_at) VALUES ('p','scrape','','{}',1,1)",
      ),
    ).toThrow(/CHECK/);
    expect(
      insert(
        "INSERT INTO presets (id,type,name,options_json,is_default,created_at,updated_at) VALUES ('p','scrape','x','{}',2,1,1)",
      ),
    ).toThrow(/CHECK/);
    expect(
      insert("INSERT INTO filter_rules (id,list,value,created_at) VALUES ('f','other','x',1)"),
    ).toThrow(/CHECK/);
    expect(
      insert(
        `INSERT INTO filter_rules (id,list,value,created_at) VALUES ('f','src_keyword','${'x'.repeat(501)}',1)`,
      ),
    ).toThrow(/CHECK/);
    expect(
      insert("INSERT INTO job_logs (job_id,ts,level,message) VALUES ('nope',1,'info','x')"),
    ).toThrow(/FOREIGN KEY/);
  });

  it('enforces uniqueness', () => {
    h.sqlite.exec(
      "INSERT INTO filter_rules (id,list,value,created_at) VALUES ('f1','src_keyword','gtm',1)",
    );
    expect(() =>
      h.sqlite.exec(
        "INSERT INTO filter_rules (id,list,value,created_at) VALUES ('f2','src_keyword','gtm',1)",
      ),
    ).toThrow(/UNIQUE/);
    repo.insert(baseJob('j1'));
    repo.upsertOutput(
      'j1',
      { kind: 'page', ordinal: 0, path: '/a', source: 'u', status: 'ok' },
      () => 'o1',
    );
    repo.upsertOutput(
      'j1',
      { kind: 'page', ordinal: 0, path: '/b', source: 'u', status: 'failed', error: 'x' },
      () => 'o2',
    );
    expect(repo.outputs('j1')).toEqual([
      {
        id: 'o1',
        jobId: 'j1',
        kind: 'page',
        ordinal: 0,
        path: '/b',
        source: 'u',
        status: 'failed',
        error: 'x',
      },
    ]);
  });

  it('cascades deletes to outputs, assets and logs, and nulls lineage', () => {
    h.db
      .insert(presets)
      .values({
        id: 'p1',
        type: 'uniqueize',
        name: 'P',
        optionsJson: '{}',
        createdAt: 1,
        updatedAt: 1,
      })
      .run();
    repo.insert(baseJob('j1', { presetId: 'p1' }));
    repo.insert(baseJob('j2', { parentJobId: 'j1' }));
    repo.upsertOutput(
      'j1',
      { kind: 'uniqueized', ordinal: 0, path: '/x', source: '/y', status: 'ok' },
      () => 'o1',
    );
    repo.upsertAssets(
      'j1',
      [
        {
          url: 'https://a/x.png',
          type: 'image',
          status: 'downloaded',
          attempts: 1,
          referencedBy: [0],
        },
      ],
      () => 'a1',
    );
    repo.appendLogs('j1', [{ ts: 1, level: 'info', message: 'hi' }]);
    h.sqlite.exec("DELETE FROM presets WHERE id = 'p1'");
    expect(repo.getRow('j1')!.presetId).toBeNull();
    expect(repo.delete(['j1'])).toBe(1);
    const count = (t: string) =>
      (h.sqlite.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n;
    expect([count('job_outputs'), count('job_assets'), count('job_logs')]).toEqual([0, 0, 0]);
    expect(repo.getRow('j2')!.parentJobId).toBeNull();
  });

  it('upserts assets by (job, url) and counts them by status', () => {
    repo.insert(baseJob('j1', { type: 'scrape' }));
    let n = 0;
    const id = () => `a${++n}`;
    repo.upsertAssets(
      'j1',
      [
        {
          url: 'https://a/1.png',
          type: 'image',
          status: 'pending',
          attempts: 0,
          referencedBy: [0],
        },
        {
          url: 'https://a/2.css',
          type: 'stylesheet',
          status: 'failed',
          attempts: 3,
          referencedBy: [0],
          error: 'HTTP 404',
          httpStatus: 404,
        },
        {
          url: 'https://a/3.js',
          type: 'script',
          status: 'skipped',
          attempts: 0,
          referencedBy: ['https://a/2.css'],
        },
      ],
      id,
    );
    repo.upsertAssets(
      'j1',
      [
        {
          url: 'https://a/1.png',
          type: 'image',
          status: 'downloaded',
          attempts: 1,
          referencedBy: [0],
          localPath: 'images/1.png',
          bytes: 10,
        },
      ],
      id,
    );
    const all = repo.assets('j1');
    expect(all.items.map((a) => [a.url, a.status])).toEqual([
      ['https://a/1.png', 'downloaded'],
      ['https://a/2.css', 'failed'],
      ['https://a/3.js', 'skipped'],
    ]);
    expect(all.counts).toEqual({ total: 3, downloaded: 1, failed: 1, skipped: 1, pending: 0 });
    expect(repo.assets('j1', { status: ['failed'] }).items[0]).toMatchObject({
      httpStatus: 404,
      error: 'HTTP 404',
      referencedBy: [0],
    });
    expect(repo.assets('j1', { q: '3.JS' }).items).toHaveLength(1);
    const page1 = repo.assets('j1', { limit: 2 });
    expect(page1.items).toHaveLength(2);
    const page2 = repo.assets('j1', { limit: 2, cursor: page1.nextCursor! });
    expect(page2.items.map((a) => a.url)).toEqual(['https://a/3.js']);
    expect(page2.nextCursor).toBeUndefined();
  });

  it(`caps logs at ${MAX_LOG_LINES} lines per job, dropping the oldest`, () => {
    repo.insert(baseJob('j1'));
    const lines = Array.from({ length: MAX_LOG_LINES + 25 }, (_, i) => ({
      ts: i,
      level: 'info' as const,
      message: `line ${i}`,
    }));
    repo.appendLogs('j1', lines.slice(0, 1000));
    repo.appendLogs('j1', lines.slice(1000));
    const tail = repo.logs('j1', undefined, 1000);
    expect(tail.at(-1)!.message).toBe(`line ${MAX_LOG_LINES + 24}`);
    const count = (h.sqlite.prepare('SELECT COUNT(*) n FROM job_logs').get() as { n: number }).n;
    expect(count).toBe(MAX_LOG_LINES);
    const first = repo.logs('j1', 0, 1)[0]!;
    expect(first.message).toBe('line 25');
    expect(repo.logs('j1', tail.at(-2)!.id).map((l) => l.message)).toEqual([
      `line ${MAX_LOG_LINES + 24}`,
    ]);
  });

  it('prunes finished jobs beyond the history limit, keeping active ones', () => {
    for (let i = 0; i < 6; i++) repo.insert(baseJob(`j${i}`, { createdAt: 1000 + i }));
    repo.insert(baseJob('run', { status: 'running', createdAt: 1 }));
    expect(repo.prune(3)).toBe(3);
    expect(repo.list().items.map((j) => j.id)).toEqual(['j5', 'j4', 'j3', 'run']);
  });

  it('lists newest first with search, filters and cursor pagination', () => {
    repo.insert(
      baseJob('a', {
        type: 'scrape',
        title: 'example.com',
        inputJson: JSON.stringify({ url: 'https://example.com/x' }),
        createdAt: 3,
      }),
    );
    repo.insert(
      baseJob('b', {
        title: '2 files',
        inputJson: JSON.stringify({ files: ['/p/Landing.html', '/p/b.html'] }),
        createdAt: 2,
      }),
    );
    repo.insert(
      baseJob('c', {
        type: 'scrape',
        title: 'shop.test',
        status: 'failed',
        inputJson: JSON.stringify({ url: 'https://shop.test/sale_100%' }),
        createdAt: 2,
      }),
    );
    expect(repo.list({ q: 'EXAMPLE' }).items.map((j) => j.id)).toEqual(['a']);
    expect(repo.list({ q: 'landing' }).items.map((j) => j.id)).toEqual(['b']);
    expect(repo.list({ q: '_100%' }).items.map((j) => j.id)).toEqual(['c']);
    expect(repo.list({ q: '%' }).items.map((j) => j.id)).toEqual(['c']);
    expect(repo.list({ type: 'scrape', status: ['failed'] }).items.map((j) => j.id)).toEqual(['c']);
    expect(repo.list({ from: 3 }).items.map((j) => j.id)).toEqual(['a']);
    const p1 = repo.list({ limit: 2 });
    expect(p1.items.map((j) => j.id)).toEqual(['a', 'c']);
    expect(p1.total).toBe(3);
    const p2 = repo.list({ limit: 2, cursor: p1.nextCursor! });
    expect(p2.items.map((j) => j.id)).toEqual(['b']);
    expect(p2.nextCursor).toBeUndefined();
  });

  it('replaces invalid stored JSON with defaults when reading', () => {
    const warnings: string[] = [];
    const r = new JobRepository(h.db, (m) => warnings.push(m));
    r.insert(baseJob('j1', { inputJson: '{broken', summaryJson: '{"durationMs":"x"}' }));
    const dto = r.toDTO(r.getRow('j1')!);
    expect(dto.input).toEqual({});
    expect(dto.summary).toBeUndefined();
    expect(warnings).toHaveLength(1);
  });
});
