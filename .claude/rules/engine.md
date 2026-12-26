---
paths:
  - 'packages/engine/**'
---

# Engine

- The engine takes everything as arguments: no settings lookup, no Electron, no globals. ESLint and `test/unit/architecture.test.ts` stop the imports, not the habit.
- Pages, stylesheets and archives are hostile input. Build paths only with `safeJoin` (URL-derived names) or `entryPath` (archive and folder entries), keep the size limits, and refuse links rather than follow them.
- Uniqueize never modifies a source. Results are written under a temporary name and moved into place. Default names add `-unique` and never strip one: stripping overwrote other results.
- Allocate file names in discovery order, never in completion order, or output changes from run to run.
- Warnings are stored as English sentences and translated by matching their text. A new or reworded warning needs a pattern in `WARNINGS` (`apps/desktop/src/renderer/lib/i18n.ts`) and a `warnings.*` key; the "couldn't be downloaded" one is also matched by `FAILED_WARNING` in `apps/desktop/src/main/jobs/service.ts`. No test catches a miss.
- User-facing errors are `EngineError` with a `message()` key. They reach the database unredacted, so never put credentials or a proxy URL with a login in one.
- Golden files change only through `pnpm test:update-golden`, which rewrites all of them. Explain each changed file; an unexplained diff is a bug.
