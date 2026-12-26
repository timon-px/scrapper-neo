# Architecture

Scrapper 2.0 is an Electron app in a pnpm monorepo. This page describes the process model, the
modules and how data flows through a job. It describes the current code. The original design is
PART 6 of the specification, which later work has changed in places
([what still applies](../project-analysis/README.md)); the reasons are in
[`DECISIONS.md`](DECISIONS.md).

## Packages

| Package              | Role                                                                                                                                                                                                                                                              |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/contracts` | Zod schemas shared by every process: settings, jobs, presets, filters, error codes, events and the IPC map (`ipc.ts`: channel → input and output schema).                                                                                                         |
| `packages/engine`    | UI-free capture and uniqueize engine. It imports neither `electron` nor `react`; the ESLint `no-restricted-imports` rule and `test/unit/architecture.test.ts` enforce this. It runs in Node (the engine host, Vitest) and takes everything it needs as arguments. |
| `packages/i18n`      | The language list, the JSON catalogs and the i18next setup shared by main and every window; `english.ts` gives English text without i18next. See [`I18N.md`](I18N.md).                                                                                            |
| `apps/desktop`       | The Electron app: main process, engine host, preloads and React renderers.                                                                                                                                                                                        |
| `e2e`                | Playwright `_electron` journeys, axe sweeps, screenshot baselines, the security probe and the app performance spec.                                                                                                                                               |

Dependencies go one way: `i18n` ← `contracts` ← `engine` ← `apps/desktop`.

## Process model

```
                         ┌───────────────────────────── main process ─────────────────────────────┐
 launch ──► index.ts ──► │ CSP · navigation guards · IpcGate · main window (shown on ready-to-show) │
                         │        │                                                                │
                         │        └─ import('./bootstrap')  (lazy chunk)                          │
                         │              DB (SQLite + Drizzle) · settings/filters/presets services   │
                         │              JobService (queue, state machine) · IPC router · updater    │
                         │              capture + preview controllers · after-job · logger          │
                         └───────┬──────────────────────┬─────────────────────┬────────────────────┘
                     IPC (invoke + events)       utilityProcess          BaseWindow + views
                                 │                      │                     │
              ┌──────────────────┴──┐       ┌───────────┴─────────┐   ┌───────┴──────────────────────┐
              │ main window renderer │       │ engine host          │   │ capture window / preview     │
              │ React, sandboxed,    │       │ @scrapper/engine:    │   │ toolbar view (sandboxed,     │
              │ window.api only      │       │ scrape, uniqueize,   │   │ captureApi / previewApi) +   │
              └──────────────────────┘       │ network, file writes │   │ page view: in-memory         │
                                             └──────────────────────┘   │ partition, no preload        │
                                                                        └──────────────────────────────┘
```

- **Main process** (`apps/desktop/src/main`). `index.ts` is kept small: it only imports what the
  first window needs (Electron, `security.ts`, `windows.ts`, `ipc/gate.ts`). When Electron is
  ready it installs the CSP, creates an `IpcGate` and opens the main window. The rest of the core
  (`bootstrap.ts`: database, services, jobs, router, updater) is a separate chunk loaded with
  `import()` at the same time. The gate registers a handler for every invoke channel at once and
  holds calls until the router is attached, so the renderer can start before the core is ready.
  The window opens at its saved bounds as soon as the settings are read. If the database cannot
  be opened, the router serves only the start-up error screen.
- **Engine host** (`src/engine-host/index.ts`). A `utilityProcess` running the engine. Jobs
  are sent to it as messages; it streams progress, logs and asset events back (batched, at most 200
  per message) and finishes with a result. It is started 3 s after launch, or earlier when the
  first job is queued. If it crashes, running jobs fail with `ENGINE_CRASHED` and it is restarted
  at once, at most 5 times a minute; after that, the next job starts it.
- **Main window renderer** (`src/renderer/app`). React 19 with TanStack Query and Zustand. It is
  sandboxed, with context isolation and no Node. The preload (`src/preload/app.ts`) exposes only
  `window.api` (`invoke`, `on`, `pathForFile`, `platform`).
- **Capture window** (`src/main/capture`). A `BaseWindow` with two views: a
  toolbar (renderer `src/renderer/capture`, bridge `captureApi`) and the page view, which loads
  the site in an in-memory partition `capture:<jobId>` with the settings' user agent and the
  proxy chosen for the capture.
  Permissions are denied and downloads cancelled. Snapshots are taken by a script injected from
  main (`capture/script.ts`), not by a preload.
- **Preview window** (`src/main/preview`). Also a toolbar view (`previewApi`) and a
  page view. Its partition serves only files inside the job folder and blocks and counts every
  remote request.

### Security boundaries

Every window has `sandbox`, `contextIsolation`, no `nodeIntegration` and `webSecurity`. The
production CSP (`security.ts`) is `script-src 'self'` with no `unsafe-eval` or `unsafe-inline`.
App windows deny navigation away from the bundle and new windows (external links go through
`app.openExternal`). The IPC router validates every input with the contract's Zod schema and
checks the sender: app channels accept only the main window's renderer, capture and preview
channels only their own toolbar (by `webContents` id). `app.openPath` accepts only folders and
files that a job recorded or that were picked in this session. Secrets (saved proxies' passwords) are encrypted with
`safeStorage`, replaced by flags in `settings.get`, redacted from logs and left out of exports.
Packaged builds set the Electron fuses (`electronFuses` in `electron-builder.config.cjs`; read back
by `pnpm verify:fuses`).

## Modules

### Engine (`packages/engine/src`)

| Folder          | Contents                                                                                                                                                                                            |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `url/`          | URL normalisation (SCR-IN-1), reference resolution, asset keys.                                                                                                                                     |
| `net/`          | `NetClient` (undici): user agent, HTTP/HTTPS/SOCKS5 proxies, timeouts, retries with back-off and `Retry-After`, global and per-host limits, size caps, streaming to `.part` files.                  |
| `html/`         | Charset detection, parse and serialise (parse5 via cheerio), filters, discovery, srcset, rewrite, post-processing, selector validation.                                                             |
| `css/`          | postcss-based discovery and rewrite of `url()`, `image-set()` and `@import`, the recursive stylesheet loader.                                                                                       |
| `assets/`       | Job-wide asset registry, classification, download and naming after the Content-Type is known.                                                                                                       |
| `fs/`           | File names (sanitising, `_n` suffixes, reserved names), `safeJoin`, atomic writes, directory checks.                                                                                                |
| `scrape/`       | The capture pipeline: stages, progress ranges, save, summary.                                                                                                                                       |
| `uniqueize/`    | Seeded RNG, the site steps (index.html markup rules, folder and media renames with link rewriting in HTML and CSS), safe zip and folder reading and writing, PHP protection, the per-site pipeline. |
| `filters/`      | The default filter lists.                                                                                                                                                                           |
| `integrations/` | Proxy diagnostics (connection test, exit region).                                                                                                                                                   |

### Main (`apps/desktop/src/main`)

| Module                                         | Contents                                                                                                               |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `index.ts`, `windows.ts`, `paths.ts`           | Start-up, the main window and its bounds, paths to the built files.                                                    |
| `security.ts`                                  | CSP, app-URL checks, navigation and new-window guards.                                                                 |
| `ipc/`                                         | Channel lists, the start-up gate, the router (validation, sender checks, error mapping) and the handlers.              |
| `db/`                                          | Drizzle schema and bundled migrations (SQLite via better-sqlite3).                                                     |
| `services/`                                    | Settings (with encrypted secrets), filters, presets, export and import.                                                |
| `jobs/`                                        | `JobService` (queue, state machine, persistence, throttled events, recovery), the repository and the engine host link. |
| `capture/`, `preview/`                         | Capture and preview windows and their controllers.                                                                     |
| `after-job.ts`, `updates.ts`                   | After-job behaviour and notifications; electron-updater.                                                               |
| `logger.ts`, `redaction.ts`, `log-rotation.ts` | electron-log with secret redaction and 5 rotated files.                                                                |

### Renderer (`apps/desktop/src/renderer`)

`app/` (routes, actions, IPC events), `features/` (one folder per screen: capture, job, uniqueize,
history, settings, presets, shell, and the capture and preview toolbars), `components/ui/` (the
design system on Radix and Tailwind 4), `lib/` (queries, store, shortcuts, theme) and `styles/`
(design tokens, checked for WCAG contrast by `test/renderer/tokens.test.ts`).

### Database migrations

`pnpm --filter @scrapper/desktop db:generate` writes a SQL migration from `db/schema.ts` into
`db/migrations/`. The files are bundled into main and applied at start-up in file-name order, all
pending ones in one transaction; `__migrations` records the names already applied. Contents are not
compared, so a released migration must never change: installed apps would not run it again. Foreign
keys are on while migrations run, and SQLite ignores `PRAGMA foreign_keys` inside a transaction, so
a migration that rebuilds `jobs` (any change to a `CHECK` or an enum) would cascade-delete its
outputs, assets and logs unless the migrator is changed first.

## Data flow of a job

1. **Create.** The renderer calls `jobs.createScrape` or `jobs.createUniqueize`. The router
   validates the input; `JobService` normalises it (URL, title, a snapshot of the enabled
   filters, the proxy's name and address without credentials), stores the job as `queued` and emits
   `job.updated`. The network settings are read when the job starts; if its proxy was deleted by
   then, the job fails rather than connect directly.
2. **Queue.** At most `maxConcurrentJobs` jobs run at once. Interactive captures wait in
   `awaiting_capture` without taking a slot: the capture window collects snapshots, and Finish
   submits them as documents.
3. **Run.** The job is sent to the engine host. A capture creates its job folder in the output
   directory once the first page is fetched and downloads into `.scrapper-tmp` inside it. Uniqueize
   writes each copy under a temporary name next to its target. Every path comes from `safeJoin` or
   `entryPath`, so names from URLs and archives cannot escape the target.
4. **Events.** Progress (monotonic, at most 10 per second), logs and asset rows flow back to main,
   which persists logs (capped per job) and assets. The renderer gets `job.updated`, `job.progress`
   and `job.log`: jobs and logs update the TanStack Query cache, progress goes to the Zustand store.
   Assets have no event; an open Assets tab polls every second while the job runs.
5. **Finish.** The result (status, summary, outputs) is stored. Cancelling a capture removes its job
   folder; a failed one keeps it if at least one page was saved. A uniqueized copy is moved into
   place when complete; when it replaces a folder, the old one is set aside first and put back if
   the move fails. After the job, a toast, an OS notification or opening the folder follows the
   after-job setting.
6. **Recover.** At start-up, jobs a crash left unfinished (queued, awaiting capture or running) are
   marked failed with code `INTERRUPTED`, and their temporary folders in the app's data folder are
   removed. A partly written job folder in the output directory stays.
