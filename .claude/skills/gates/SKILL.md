---
name: gates
description: Run Scrapper's checks. Use to pick the narrowest test command while working on an area, and to run and report the full set before a commit, a pull request or a release.
argument-hint: '[area, or nothing for the full set]'
---

# Gates

## While working: the narrowest command

| Change in                                                                | Command                                                                                                      |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `packages/contracts`                                                     | `pnpm vitest run --project contracts`                                                                        |
| `packages/i18n`, catalogs                                                | `pnpm i18n:check`, `pnpm vitest run --project i18n`                                                          |
| engine: CSS / network / URL, HTML, names                                 | `pnpm vitest run --project engine unit/css` / `unit/net` / `test/unit`                                       |
| engine: capture pipeline, goldens                                        | `pnpm vitest run --project engine integration/scrape`                                                        |
| engine: uniqueize                                                        | `pnpm vitest run --project engine uniqueize`                                                                 |
| main: database / IPC / settings, proxies, presets / jobs / preview / CSP | `pnpm vitest run --project desktop-main db` / `ipc` / `services` / `jobs` / `preview` / `security`           |
| renderer: one screen                                                     | `pnpm vitest run --project desktop-renderer history` (or `capture`, `job`, `settings`, `uniqueize`, `shell`) |
| design tokens                                                            | `pnpm vitest run --project desktop-renderer tokens`                                                          |
| windows, preload, partitions, CSP                                        | `pnpm build`, then `pnpm --filter @scrapper/e2e test security.spec.ts`                                       |
| anything visual                                                          | `pnpm build`, then `pnpm --filter @scrapper/e2e test screens.spec.ts shell.spec.ts theme.spec.ts`            |

Most take 2 to 10 s. All renderer or all Vitest tests take about 35 s; Settings alone about 30 s.

## Before a commit: the full set

Run in this order. Continue after a failure so that one run shows everything.

1. `pnpm lint`
2. `pnpm typecheck`
3. `pnpm test:coverage`
4. `pnpm i18n:check`
5. `pnpm exec prettier --check .`
6. `pnpm build`
7. `pnpm e2e` (background). It tests `out/`, so never run it on a build older than the last source change.

Add `pnpm perf` when an engine hot path changed, and `pnpm build` plus `pnpm perf:e2e` when start-up did. A change to Markdown files only needs step 5.

A hook runs Prettier, ESLint, `i18n:check` and `typecheck` when you commit. It does not run tests: that is still your job.

## Judge the result

- Look at `git status` afterwards. A new or changed file under `e2e/tests/__screenshots__` or `packages/engine/test/golden` needs a stated reason each; open changed images. A missing baseline is written and passes.
- `i18n:check` accepts English text copied into another catalog. It proves completeness, not translation.
- A flaky test is a finding. Report the first failure even when the rerun passes.

## Report

One line per gate: **passed**, **failed** (with the relevant output) or **not run** (with the reason). Never let "not run" read as passed. Windows results say nothing about macOS and Linux; CI does, after a push.
