# Scrapper 2.0

Electron + TypeScript + React pnpm monorepo. Overview and scripts: `README.md`; architecture: `docs/ARCHITECTURE.md`; dated decisions: `docs/DECISIONS.md`. The original specification in `project-analysis/` is history: see its `README.md` for what still applies.

`docs/DECISIONS.md` is very large. Search it by topic instead of reading it whole; when rows disagree, the newest wins.

## Localization

Always develop new features in English first. Never hardcode user-facing strings. After functionality is complete, update the translation files for every supported language and run `pnpm i18n:check`.

How it works, plural categories per language and what is never translated: `docs/I18N.md`.

## Before committing

`pnpm lint` (zero warnings), `pnpm typecheck`, `pnpm test:coverage`, `pnpm i18n:check`, `pnpm exec prettier --check .`, then `pnpm build` and `pnpm e2e`.

The `gates` skill has the narrow test command for each area and how to report results. Commit only when asked; use a conventional message.

## Releases

Before starting a release, add its user-facing changes to `CHANGELOG.md` (newest first; pre-releases marked). The Release workflow in `docs/RELEASING.md` bumps the version and tags it.

## Never

- Commit secrets. Signing credentials and tokens come from CI secrets only.
- Send proxy passwords to the renderer.
- Move a published release tag.
- Edit a released database migration. Add a new one.

## Working on a change

- One session owns a feature from contract to tests. A typical one crosses contracts, main, renderer, tests and translations; do not split those layers between agents.
- Delegate broad searches, independent reviews and unrelated investigations, and run those in parallel. Never let two agents edit the same files.
- **Before code:** run the `architect` agent for a new process, window, table, IPC area, job stage or dependency, or when a change may contradict an earlier decision.
- **After code:** run `/code-review` on anything non-trivial. Add the `boundary-reviewer` agent when the diff touches contracts, main's `ipc`, `db`, `services`, `jobs`, `capture` or `preview`, `security.ts`, `redaction.ts`, a preload, or the engine's `net`, `fs` or archive code. Add `/security-review` for new network, file or secret handling.
- Brief an agent with the goal, the paths, what is already known and the output you need. `Explore` and `Plan` do not read this file or the rules, so include the constraints that matter.
- An agent's report is a lead, not a fact: open the cited code before acting on it. Agents never commit, push, tag or release.

## When something fails

- Find the cause before changing code: reproduce it, then write the failing test. After two failed fixes for the same symptom, stop and gather evidence instead of trying a third.
- After a long break or a compaction, re-read the plan, `git status` and the diff before continuing.
- Never discard changes you did not make. A bad release gets a new version.

## Keeping knowledge current

- **`docs/DECISIONS.md`:** add a row for a choice that had a real alternative or that departs from the specification. If it replaces a row, name that row's date and subject. Routine fixes need none.
- **`docs/ARCHITECTURE.md`:** update it in the same commit when a process, package, trust boundary or job stage changes. It describes what exists; label anything planned as planned.
- **`.claude/rules/`:** correct a rule as soon as the code disproves it. Add one only for a mistake that recurred or would be costly, and prefer a test or lint rule when one can catch it.
- **Memory:** personal preferences and work in progress only. Anything the next contributor needs belongs in the repository.
