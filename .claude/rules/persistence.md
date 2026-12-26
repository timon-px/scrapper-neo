---
paths:
  - 'apps/desktop/src/main/db/**'
  - 'apps/desktop/src/main/services/**'
  - 'apps/desktop/src/main/jobs/repository.ts'
  - 'packages/contracts/src/settings.ts'
  - 'packages/contracts/src/presets.ts'
  - 'packages/contracts/src/jobs.ts'
---

# Stored data

Installed apps update themselves, so every shape ever released is still on someone's disk.

- **Migrations are append-only.** A released file is never edited, renamed or deleted: the migrator compares names, not contents. Change `schema.ts`, run `pnpm --filter @scrapper/desktop db:generate`, review the SQL, and extend the pinned list in `test/main/db.test.ts`.
- **Rebuilding `jobs` deletes its children.** Foreign keys are on during migrations and cannot be turned off inside the transaction. A changed `CHECK` or enum needs a migrator change and a test on a populated database first.
- **Tightening a settings schema can erase settings.** A stored section that fails validation is replaced whole by its defaults, and the next save makes that permanent. `network` holds the saved proxies. Give new fields a `.default()`; when narrowing, convert the old value in `load()`, as `migrateLegacyProxy` does.
- **Preset options have the same trap.** A preset that no longer parses silently becomes the factory options, and an import skips it. `ScrapeOptions` has no defaults, so a new field there needs one.
- Old jobs must still open: read old shapes in `jobs/repository.ts` instead of rewriting rows.
- `toPublicSettings` and `exportable` remove known secrets only, so a new secret leaks until you add it. Update both, plus `stripSecrets`, `importSections` and `secretValues`, call `onSecretsChanged`, and test all of it.
- Proxies change only through the `proxies.*` methods, never through `settings.update`.
- The database and logs hold English text; windows translate when they display it.
