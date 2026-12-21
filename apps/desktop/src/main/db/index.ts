import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema';

export type Db = BetterSQLite3Database<typeof schema>;

export interface DbHandle {
  sqlite: Database.Database;
  db: Db;
  close(): void;
}

export interface Migration {
  id: string;
  sql: string;
}

/** drizzle-kit migrations, bundled into the main process at build time (sorted by file name). */
const MIGRATION_FILES = import.meta.glob<string>('./migrations/*.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
});

export const MIGRATIONS: readonly Migration[] = Object.entries(MIGRATION_FILES)
  .map(([path, sql]) => ({ id: path.replace(/^.*\//, '').replace(/\.sql$/, ''), sql }))
  .sort((a, b) => a.id.localeCompare(b.id));

export class MigrationError extends Error {
  constructor(
    readonly migrationId: string,
    cause: unknown,
  ) {
    super(
      `Database migration ${migrationId} failed: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
    this.name = 'MigrationError';
  }
}

/**
 * Applies pending migrations inside one transaction (PART 8 §1). On failure nothing is applied
 * and a MigrationError is thrown, so the app can show its blocking error screen.
 */
export function migrate(
  sqlite: Database.Database,
  migrations: readonly Migration[] = MIGRATIONS,
): string[] {
  sqlite.exec(
    'CREATE TABLE IF NOT EXISTS __migrations (id TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)',
  );
  const applied = new Set(
    (sqlite.prepare('SELECT id FROM __migrations').all() as Array<{ id: string }>).map((r) => r.id),
  );
  const pending = migrations.filter((m) => !applied.has(m.id));
  if (pending.length === 0) return [];
  const insert = sqlite.prepare('INSERT INTO __migrations (id, applied_at) VALUES (?, ?)');
  let current = '';
  try {
    sqlite.transaction(() => {
      for (const m of pending) {
        current = m.id;
        for (const statement of m.sql.split('--> statement-breakpoint')) {
          if (statement.trim()) sqlite.exec(statement);
        }
        insert.run(m.id, Date.now());
      }
    })();
  } catch (e) {
    throw new MigrationError(current, e);
  }
  return pending.map((m) => m.id);
}

/** Opens `<userData>/scrapper.db` (or `:memory:`), sets the pragmas and migrates. */
export function openDatabase(
  file: string,
  migrations: readonly Migration[] = MIGRATIONS,
): DbHandle {
  const sqlite = new Database(file);
  try {
    if (file !== ':memory:') sqlite.pragma('journal_mode = WAL');
    sqlite.pragma('foreign_keys = ON');
    sqlite.pragma('busy_timeout = 5000');
    migrate(sqlite, migrations);
  } catch (e) {
    sqlite.close();
    throw e;
  }
  const db = drizzle(sqlite, { schema });
  return { sqlite, db, close: () => sqlite.close() };
}

export { schema };
