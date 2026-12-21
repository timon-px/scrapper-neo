# Scrapper 2.0

Cross-platform desktop app (Electron + TypeScript + React) with two tools:

- **Capture** — save a web page (static or interactive) as a self-contained offline folder.
- **Uniqueize** — write distinct copies of `.html` / `.htm` / `.php` files.

Everything runs locally. The full specification is in [`project-analysis/MASTER_DEVELOPMENT_PROMPT.md`](project-analysis/MASTER_DEVELOPMENT_PROMPT.md); gap-filling choices are in [`docs/DECISIONS.md`](docs/DECISIONS.md).

## Requirements

- Node.js ≥ 22 (24 recommended)
- pnpm (version pinned in `package.json#packageManager`)

## Setup

```sh
pnpm install
pnpm dev          # start the desktop app with HMR
```

## Scripts

| Script                                        | What it does                                                                     |
| --------------------------------------------- | -------------------------------------------------------------------------------- |
| `pnpm dev`                                    | Run the desktop app in development mode                                          |
| `pnpm build`                                  | Build main, preload and renderer bundles (`apps/desktop/out`)                    |
| `pnpm lint`                                   | ESLint over the whole repo (zero warnings allowed)                               |
| `pnpm typecheck`                              | `tsc` in every workspace package                                                 |
| `pnpm test`                                   | Vitest unit and integration tests (all projects)                                 |
| `pnpm test:coverage`                          | Tests with V8 coverage                                                           |
| `pnpm e2e`                                    | Playwright tests against the built app (run `pnpm build` first)                  |
| `pnpm --filter @scrapper/desktop db:generate` | Generate a new SQL migration after changing `apps/desktop/src/main/db/schema.ts` |

## Layout

```
packages/contracts   Zod schemas, IPC map, events, error codes (shared)
packages/engine      UI-free capture and uniqueize engine (no electron/react imports)
apps/desktop         Electron app: main, engine host, preloads, React renderer
                     (renderer entries: app = main window, capture = capture-window toolbar)
e2e                  Playwright (_electron) tests
```

## Editions

`APP_EDITION=full` (default) or `APP_EDITION=uniqueizer` at build time.

## Status

Implementation follows the phases of PART 11 of the specification.

- [x] Phase 0 — Scaffold
- [x] Phase 1 — Contracts and engine foundations (URL, names, atomic writes, NET client, fixture server, HTTP/SOCKS5 proxy fixtures)
- [x] Phase 2 — Capture engine (charset, parse/serialise, filters, HTML+CSS discovery with recursive stylesheets, asset registry, downloads, rewrite, post-processing, save, progress, interactive documents with computed styles); integration scenarios I-1…I-14 green
- [x] Phase 3 — Uniqueize engine (injectable RNG, transforms T1–T11, PHP protection, collision policy, per-file results, text-rewrite client); I-15…I-17 green, homoglyph involution property test
- [x] Phase 4 — Desktop core (SQLite + Drizzle schema and bundled migrations; settings, filters (seeded) and presets services; JobService with queue, state machine, persistence, throttled events and crash recovery; engine host in a utilityProcess; typed IPC router with sender checks; electron-log with redaction)
- [x] Phase 5 — Design system and app shell (light/dark tokens with a WCAG contrast test, Inter and JetBrains Mono, `components/ui` on Radix + Tailwind 4, sidebar with rail and activity indicator, hash-history routing with per-route error boundaries, toasts, command palette, keyboard shortcuts and sheet, first-run notice, blocking start-up error screen, remembered window bounds); axe-clean shell in both themes; screenshot baselines
- [x] Phase 6 — Capture UI (Capture screen with URL normalisation hint, inline validation, presets and global paste; recent captures; job detail with live stage progress, result summary, failure help, Pages/Files, Assets and Log tabs, cancel, re-run, delete, copy summary, open folder and reveal; after-job toasts and OS notifications); E2E journeys 1–3 and 5
- [x] Phase 7 — Interactive capture (capture window: a `BaseWindow` with a toolbar view and a page view in an in-memory `capture:<jobId>` partition with the settings' user agent and proxy, denied permissions and downloads; back/forward/reload/stop and an editable address bar; snapshots with Ctrl/Cmd+B in either view, thumbnails, duplicate detection, the 50-snapshot and document-size limits, computed styles; Finish & process, Discard and the close dialogs; built-in error page; snapshots mirrored live on the job detail with Focus capture window); E2E journey 4, I-11/I-12 through the real window, proxy and discard
- [x] Phase 8 — Uniqueize UI (Uniqueize screen: drop zone that accepts files dropped anywhere on the screen, browse, file table with live validation and status pills, Duplicate rows that leave after 3 s, Remove invalid and Clear all; Save to that follows the first file's folder until changed; Overwrite / Add number; naming preview; transforms grouped as Structure, Assets, Style, Content, Links and Experimental (only when text rewrite is enabled); presets with Save as preset; Ctrl/Cmd+Enter); "Uniqueize output" on finished captures pre-fills the pages and job folder with a "Files from capture" banner and links the jobs; E2E journey 6
- [x] Phase 9 — History, settings, presets, filters, preview (History: debounced search, Type/Status/Date filters, shift-click and Space selection, row actions, re-run, delete with the files to the trash, Load more; Retry failed assets on partial captures, which recomputes the summary and status; re-run with a missing folder opens the form pre-filled; Settings: General, Network with proxy Test connection, Filters editor with live selector validation and Reset to defaults per list, Capture and Uniqueize defaults, Presets with rename, edit drawer and default, Experimental with Send test request, About with update check, logs, licences and settings export plus an import that is previewed before it is applied; all edits auto-save after 400 ms and never save invalid values; offline preview window with blocked-request counter, page picker, open in browser and reveal); E2E journeys 7–10, retry through the app; I-18 green

## Screenshot baselines

Shell baselines live in `e2e/tests/__screenshots__/<platform>/`. Missing baselines are written on the first `pnpm e2e` run and compared on every run after that. After an intended visual change, delete the affected PNGs (or run `pnpm e2e -- --update-snapshots`) and review the new images before committing.

## Golden files

Engine golden files live in `packages/engine/test/golden/**`. After an intended output change, run
`pnpm test:update-golden` and review the diff before committing.
