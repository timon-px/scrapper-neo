# Database schema

1. `apps/desktop/src/main/db/schema.ts`.
2. `pnpm --filter @scrapper/desktop db:generate`: a new SQL file, a snapshot and a journal entry in `db/migrations/`. Never edit a released one; a hook refuses it.
3. Read the generated SQL. If it recreates a table (`__new_…`, `DROP TABLE`), **stop**: foreign keys stay on inside the migration transaction, so dropping `jobs` deletes all outputs, assets and logs. Change the migrator first, with a test that migrates a populated database. **Silent:** tests on empty databases pass.
4. A new `NOT NULL` column needs a default that is right for existing rows.
5. `apps/desktop/src/main/jobs/repository.ts` (`toDTO` and the upserts) or the owning service. **Silent:** a forgotten `toDTO` mapping loses the field.
6. The DTO in `packages/contracts`.
7. If a TypeScript enum grew, its SQL `CHECK` must grow too, which means a table rebuild (step 3). **Silent** until the first insert.
8. `apps/desktop/test/main/db.test.ts`: the pinned migration list, and a test that upgrades the previous schema with rows in it.

Migrations are bundled automatically and run in file-name order. There is no automatic backup before a migration.
