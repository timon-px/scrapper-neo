# 06 — Architecture Specification (new product)

All content here is **[PROPOSED]**. Rationale references audit findings in `04`.

---

## 1. Platform decision

**Decision: cross-platform desktop application built with Electron + TypeScript + React. All processing is local, and there is no backend server.**

| Option considered | Verdict | Reason |
|---|---|---|
| Keep JavaFX, refactor | ✗ | Interactive capture would still need Selenium and an external Chrome (C1). UI quality and iteration speed stay limited. |
| Web SaaS (server + browser UI) | ✗ for v1 | The core workflows are local: the user's own folders, files and an interactive browsing session. A server would add hosting cost, auth and data custody for no user value. The engine is still built UI-free so a server or CLI can reuse it later. |
| Tauri (Rust shell + web UI) | ✗ | Smaller binaries, but interactive capture needs a fully controllable Chromium with JS injection, per-session proxy and screenshots. System webviews (WebView2, WKWebView, WebKitGTK) differ per OS, and the HTML/CSS tooling would need a Node sidecar anyway. |
| **Electron** | ✓ | Bundled Chromium gives an embedded, scriptable capture browser (`WebContentsView`) with per-session proxy, partitioned in-memory profiles, `executeJavaScript` and `capturePage()`. That removes Selenium, ChromeDriver, the CRX and the Chrome install requirement (C1). The Node ecosystem has mature HTML, CSS and HTTP libraries. electron-builder gives signed installers and auto-update. |

## 2. Technology stack

Use the **latest stable release** of each package at project start, with at least the major version listed. Pin exact versions in the lockfile.

| Concern | Choice | Why |
|---|---|---|
| Runtime | Node.js ≥ 22 LTS (as bundled by Electron); Electron (current stable, ≥ 38) | LTS, security updates |
| Language | TypeScript ≥ 5.6, `strict: true`, `noUncheckedIndexedAccess: true` | Safety across processes |
| Monorepo | pnpm workspaces | Fast, strict dependency isolation; fixes undeclared-dependency issues (B6) |
| Build | electron-vite (Vite-based, main/preload/renderer configs) | One toolchain, fast HMR |
| UI framework | React ≥ 19 | Ecosystem, hiring |
| Styling | Tailwind CSS ≥ 4 with CSS-variable design tokens | Token-driven theming, light/dark |
| Component primitives | Radix UI primitives, composed shadcn/ui-style into the app's own `components/ui` (code owned in repo) | Accessible behaviour (focus, ARIA) without a visual lock-in |
| Icons | lucide-react | Consistent stroke icons |
| Animation | Motion (`motion/react`) for presence and layout; CSS transitions for simple states | Small, spring physics, respects reduced motion |
| Routing | TanStack Router (memory/hash history) | Type-safe routes |
| Server-state / IPC data | TanStack Query (query functions call the typed IPC bridge) | Caching, invalidation, loading and error states |
| Local UI state | Zustand (small stores: UI prefs, active job events buffer) | Minimal |
| Forms | React Hook Form + `@hookform/resolvers/zod` | Performance, schema reuse |
| Validation | Zod (shared `packages/contracts`) | One schema for renderer, preload, main and engine |
| Tables | TanStack Table (+ TanStack Virtual for large asset lists) | Headless, virtualised |
| Toasts | Sonner | Accessible, stackable, supports actions |
| Command palette | cmdk | Keyboard-first |
| Database | SQLite via better-sqlite3 + Drizzle ORM (+ drizzle-kit migrations bundled) | Embedded, synchronous, fast; typed schema; history and search queries |
| HTML processing | parse5 (spec-compliant parser and serialiser) through cheerio for DOM-style manipulation | HTML5-correct, no truncation |
| CSS processing | postcss + postcss-safe-parser + postcss-value-parser | AST-level rewriting of `@import` and `url()`; tolerant of broken CSS (A5, A13) |
| Colours | culori | Parses all CSS colour syntaxes; precise formatting |
| HTTP | undici (`fetch`/`request`) with `ProxyAgent`; SOCKS5 via `fetch-socks` | Streaming, HTTP/1.1 and keep-alive, proxy support |
| Concurrency | p-limit (global plus per-host limiters) | Bounded parallelism (B5) |
| Encoding | `html-encoding-sniffer` + `whatwg-encoding` (or `iconv-lite`) | Correct decoding (A6) |
| MIME | `mime-types` (extension ↔ type) + `file-type` (magic bytes) | Replaces Tika (B4/A11) |
| IDs | `ulid` | Sortable IDs |
| Logging | electron-log (main + utility process) with rotation | Per-user log folder (C3) |
| Packaging | electron-builder (NSIS for Windows, dmg and zip for macOS, deb and AppImage for Linux) | Code signing, notarisation, auto-update |
| Auto-update | electron-updater with GitHub Releases (or a generic HTTPS feed) | REL-4 |
| Unit and integration tests | Vitest | Fast, TypeScript-native |
| E2E tests | Playwright (`_electron` launcher) + `@axe-core/playwright` | Real app automation and accessibility checks |
| Lint and format | ESLint (typescript-eslint, react-hooks, jsx-a11y) + Prettier | Consistency |
| Crash reporting | Optional Sentry Electron SDK, **disabled by default** (opt-in setting) | Privacy |

## 3. Process architecture

```
┌────────────────────────────── Electron app ───────────────────────────────┐
│                                                                            │
│  Renderer: Main Window (React)          Capture Window (BaseWindow)        │
│  ┌──────────────────────────┐           ┌──────────────────────────────┐   │
│  │ routes, design system    │           │ Toolbar view (React, preload)│   │
│  │ TanStack Query / Zustand │           ├──────────────────────────────┤   │
│  │ window.api (preload)     │           │ Page view (remote site,      │   │
│  └────────────┬─────────────┘           │ no preload, in-memory        │   │
│               │ typed IPC (invoke/on)   │ partition, own proxy)        │   │
│               ▼                         └───────────────┬──────────────┘   │
│  ┌──────────────────────── Main process ────────────────┴──────────────┐   │
│  │ IpcRouter (zod-validated, sender-checked)                           │   │
│  │ SettingsService · FilterService · PresetService                     │   │
│  │ JobService (queue, persistence, events) · CaptureController         │   │
│  │ PreviewController · ShellService (open folder) · Updater · Logger   │   │
│  │ Db (better-sqlite3 + Drizzle, migrations)                           │   │
│  └───────────────┬─────────────────────────────────────────────────────┘   │
│                  │ MessagePort (structured messages)                        │
│  ┌───────────────▼─────────────── Utility process: Engine host ────────┐   │
│  │ @scrapper/engine (pure TS, no Electron imports)                     │   │
│  │ ScrapePipeline · UniqueizePipeline · NetClient · AssetRegistry      │   │
│  │ HtmlProcessor · CssProcessor · Filters · Fs (atomic writes)         │   │
│  └─────────────────────────────────────────────────────────────────────┘   │
└────────────────────────────────────────────────────────────────────────────┘
```

**ARCH-1 Main process**: owns the windows, IPC, the database, settings and the job queue. It performs no heavy CPU work.

**ARCH-2 Engine**: lives in `packages/engine` and has no Electron or React imports. It runs inside an Electron `utilityProcess` so the UI never blocks. It is the only code that fetches target sites or transforms HTML. It reports progress through an event callback (replaces B2).

**ARCH-3 Renderer**: sandboxed, `contextIsolation: true`, `nodeIntegration: false`. It talks to main only through `window.api` exposed by the preload.

**ARCH-4 Capture window**: a `BaseWindow` with two `WebContentsView`s.
- The **toolbar** view loads the local bundle `capture-toolbar.html` with its own preload.
- The **page** view loads the target site with **no preload**, in session partition `capture:<jobId>`. The partition has no `persist:` prefix, so it is in-memory and discarded on close, like the original temp profile.
- Main injects the capture script with `webContents.executeJavaScript` in the page's main world.

**ARCH-5 Preview window**: a `BrowserWindow` that opens the output `index.html` from disk in session partition `preview`.
- `webRequest.onBeforeRequest` cancels every `http:`/`https:`/`ws:` request and records each one, which gives the "remote references" count.
- The window is sandboxed, has no preload, and denies new windows.

## 4. Module responsibilities and communication

| Module | Responsibility | Talks to |
|---|---|---|
| `contracts` | Zod schemas, IPC channel map, event types, error codes, shared enums | imported by all |
| `engine/net` | `NetClient`: fetch with UA, proxy, timeouts, retries, per-host and global limits, redirects, size caps, streaming to file, abort | engine pipelines |
| `engine/url` | URL normalisation, resolution, scheme filtering | all engine modules |
| `engine/assets` | `AssetRegistry` (dedupe by URL, type classification, unique names per folder), downloader | net, fs |
| `engine/html` | Parse and serialise (parse5/cheerio), charset handling, filters, attribute discovery, rewrite, post-processing | assets, css |
| `engine/css` | postcss-based discovery and rewriting of `@import`/`url()`, recursive stylesheet loading with cycle guard | net, assets |
| `engine/scrape` | `ScrapePipeline` orchestration, progress model, result | html, css, assets |
| `engine/uniqueize` | `UniqueizePipeline`, transforms T1–T10, injected RNG, PHP protection, collision policy | html, css (value parsing) |
| `engine/integrations/textRewrite` | Optional remote text rewrite client | net |
| `engine/fs` | Atomic write (temp + rename), safe names, directory creation | — |
| `desktop/main/jobs` | Queue (max concurrent jobs), state machine, persistence, event throttling, recovery after crash | engine host, db, renderer |
| `desktop/main/capture` | Capture window lifecycle, snapshots, toolbar IPC | jobs |
| `desktop/main/db` | Drizzle schema, migrations, repositories | services |
| `desktop/renderer` | Screens, design system, data hooks | preload API |

**Communication rules**
1. Renderer → Main: `ipcRenderer.invoke(channel, input)` only, through `window.api.invoke`. Main validates `input` with the contract schema and verifies that `event.senderFrame` belongs to an app-owned `webContents`.
2. Main → Renderer: `webContents.send('event', {type, payload})` for job events, capture state and update state. Progress events are throttled to ≤ 10 per second per job.
3. Main ↔ Engine host: `MessagePort` messages `{kind:'run'|'cancel'|'retry', jobId, payload}`, answered by `{kind:'event'|'result', jobId, …}`.
4. The engine never touches the database. Main persists what the engine reports.

## 5. Data flow (static scrape)

```
UI submit → jobs.createScrape(input)                         [renderer]
  → validate, normalise URL, create job(status=queued)       [main]
  → JobService.enqueue → slot free → status=running
  → host.run({jobId, input, settingsSnapshot, filtersSnapshot})
      engine: fetch page → filter → discover refs (HTML+CSS, recursive CSS fetch)
              → download assets (bounded) → finalise names → rewrite HTML/CSS
              → write files atomically → result
      emits: progress{stage, ratio, counters}, log{level,msg}, asset{url,status,...}
  → main: persist assets (batched every 250 ms), logs, progress; forward to renderer
  → result → job(status=succeeded|partial|failed|cancelled, summary)
  → renderer: invalidate queries, toast with actions; OS notification if window unfocused
```

The interactive flow adds a stage before `running`:
1. `status=awaiting_capture`: the capture window is open and snapshots accumulate in memory and in `<userData>/tmp/<jobId>/snapshot-N.html`.
2. Finish: snapshots are sent to the engine as the document inputs, and the job continues as `running`.

## 6. Job state machine

```
queued ──► running ──► succeeded
   │          │   └──► partial   (≥1 page saved, ≥1 asset failed or page HTTP status ≥ 400)
   │          ├──────► failed    (no page saved / fatal error)
   │          └──────► cancelled
   └─(interactive)──► awaiting_capture ──finish──► running
                             └──discard/close-without-capture──► cancelled
on app start: any queued|running|awaiting_capture → failed (code INTERRUPTED)
```

- `maxConcurrentJobs` (setting, default 2) bounds the jobs in `running`.
- A capture window does not take a slot until the user chooses Finish.

## 7. Error-handling strategy
- Every IPC call returns `Result<T> = {ok:true, data:T} | {ok:false, error:AppError}`. Handlers never throw across the IPC boundary.
- `AppError = {code, message, details?}` where `code` is one of:
  - `VALIDATION_ERROR`
  - `NOT_FOUND`
  - `CONFLICT`
  - `NETWORK_ERROR`
  - `HTTP_ERROR`
  - `LIMIT_EXCEEDED`
  - `FS_ERROR`
  - `PERMISSION_DENIED`
  - `CANCELLED`
  - `INTERRUPTED`
  - `ENGINE_CRASHED`
  - `UNSUPPORTED`
  - `INTERNAL`
- `message` is user-facing, plain English and actionable. Technical details go to `details` and to the log.
- Engine errors fall into two classes:
  - **Fatal** errors fail the job: page fetch failed, output folder not writable, nothing captured.
  - **Recoverable** errors are recorded and the job continues: a single asset or stylesheet failed.
- Utility-process crash: main marks affected jobs `failed/ENGINE_CRASHED`, restarts the host, and shows a toast.
- Renderer: an error boundary per route shows a recoverable error panel with *Reload view* and *Copy details*.
- Logging: `electron-log` writes to `<userData>/logs/main.log` and `engine.log`, rotating at 5 MB with 5 files kept. Each line carries the `jobId` when applicable. Job logs are also stored in the database, capped at 2,000 lines per job.

## 8. Security model
1. `BrowserWindow` defaults for app windows: `sandbox:true`, `contextIsolation:true`, `nodeIntegration:false`, `webSecurity:true`, and no `remote` module.
2. Renderer CSP: `default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self'`.
3. Navigation guards on app windows:
   - `will-navigate` is blocked unless the target is the app's own URL;
   - `setWindowOpenHandler` returns `deny`;
   - external links open through `shell.openExternal` after an http(s) check.
4. Capture page view:
   - no preload, in-memory partition;
   - `setPermissionRequestHandler` denies everything (notifications, geolocation, media and so on);
   - `will-download` is cancelled;
   - `window.open` from the page navigates the same view instead.
5. IPC: an allow-list of channels and a Zod validation on every input. `shell.openPath` and `showItemInFolder` accept only paths that are a stored job output, or inside one, or a folder the user picked in this session.
6. Secrets (proxy password, text-rewrite auth token) are encrypted with `safeStorage.encryptString` and stored as base64. They are never sent to the renderer: the renderer only receives `hasPassword: true`.
7. Electron fuses: `RunAsNode=false`, `EnableNodeOptionsEnvironmentVariable=false`, `EnableNodeCliInspectArguments=false`, `EnableEmbeddedAsarIntegrityValidation=true`, `OnlyLoadAppFromAsar=true`.
8. File-system writes are confined to the job's output folder, the user's chosen output files, and `userData`. All names derived from URLs are sanitised (see SCR-ASSET-4).
9. Dependencies are audited in CI (`pnpm audit --prod`), and Electron is kept on a supported major.

## 9. Configuration strategy

| Layer | Mechanism | Examples |
|---|---|---|
| Build-time | Vite `define` from env at build | `APP_EDITION` (`full`/`uniqueizer`), `UPDATE_FEED_URL`, `SENTRY_DSN` (optional) |
| User settings | SQLite `settings` table (JSON per key) validated by a Zod schema with defaults; migrations upgrade the shape | output folder, network, placeholder, uniqueizer defaults |
| Seed data | `packages/engine/src/filters/defaults.ts` | default filter lists (original YAML contents) |
| Secrets | `safeStorage` encrypted fields | proxy password, API token |
| Runtime env vars | **none required** | — |

A settings **export and import** (JSON, secrets excluded) supports team sharing.

## 10. Editions (ED-1)
- `APP_EDITION=full` builds everything.
- `APP_EDITION=uniqueizer`:
  - the Capture route, the scrape IPC handlers, the capture window code and the preview "remote references" check are excluded at build time through `import.meta.env` guards with dead-code elimination;
  - the product name becomes "Uniqueizer", with a different app ID and icon;
  - a separate installer is produced.
- Both editions are built from the same branch (fixes F4).

## 11. Repository layout

```
/
├─ package.json                 # root scripts: dev, build, lint, typecheck, test, e2e, release
├─ pnpm-workspace.yaml
├─ tsconfig.base.json
├─ .github/workflows/{ci.yml, release.yml}
├─ packages/
│  ├─ contracts/                # zod schemas, IPC map, events, errors, enums
│  │  └─ src/{ipc.ts, events.ts, errors.ts, settings.ts, jobs.ts, filters.ts, presets.ts}
│  └─ engine/
│     ├─ src/
│     │  ├─ net/{client.ts, proxy.ts, retry.ts, limits.ts}
│     │  ├─ url/{normalize.ts, resolve.ts}
│     │  ├─ fs/{atomic.ts, names.ts}
│     │  ├─ assets/{registry.ts, classify.ts, download.ts}
│     │  ├─ html/{parse.ts, serialize.ts, charset.ts, filters.ts, discover.ts, rewrite.ts, post.ts}
│     │  ├─ css/{discover.ts, rewrite.ts, loader.ts}
│     │  ├─ scrape/{pipeline.ts, progress.ts, types.ts}
│     │  ├─ uniqueize/{pipeline.ts, transforms/*.ts, homoglyphs.ts, php.ts, rng.ts, constants.ts}
│     │  ├─ filters/defaults.ts
│     │  ├─ integrations/textRewrite.ts
│     │  └─ index.ts
│     └─ test/{unit/**, integration/**, fixtures/sites/**, golden/**}
├─ apps/
│  └─ desktop/
│     ├─ electron.vite.config.ts
│     ├─ electron-builder.yml
│     ├─ resources/ (icons, entitlements.mac.plist)
│     └─ src/
│        ├─ main/{index.ts, windows/, ipc/, services/, jobs/, capture/, preview/, db/{schema.ts, migrations/}, updater.ts, logger.ts, security.ts}
│        ├─ engine-host/index.ts          # utilityProcess entry; wires MessagePort ↔ engine
│        ├─ preload/{app.ts, capture-toolbar.ts}
│        └─ renderer/
│           ├─ app/ (index.html, main.tsx, router.tsx, providers.tsx)
│           ├─ capture-toolbar/ (index.html, main.tsx)
│           ├─ components/ui/ (button, input, select, switch, checkbox, dialog, drawer, tooltip, table, badge, progress, toast, tabs, dropdown, command, empty-state, skeleton, kbd)
│           ├─ features/{capture, uniqueize, history, job, settings, presets}/
│           ├─ lib/{api.ts, queries.ts, format.ts, shortcuts.ts}
│           └─ styles/{tokens.css, globals.css}
└─ e2e/{playwright.config.ts, tests/**, fixtures/}
```

## 12. Non-functional requirements

| Area | Requirement |
|---|---|
| Start-up | Main window interactive in ≤ 2.0 s cold and ≤ 1.0 s warm on a mid-range laptop. Show the window on `ready-to-show` with the theme background colour, so there is no white flash. |
| UI responsiveness | No main-thread task over 50 ms during jobs; animations at 60 fps; asset tables virtualised beyond 200 rows |
| Scrape throughput | A typical landing page (≤ 200 assets, ≤ 25 MB total) completes in ≤ 20 s on a 50 Mbit/s link with default limits |
| Uniqueize throughput | A 1 MB HTML file in ≤ 1 s; 100 files of 200 KB each in ≤ 15 s |
| Memory | ≤ 600 MB resident during a large job; HTML bodies streamed and capped (default cap 50 MB per HTML or CSS document, 200 MB per asset) |
| Reliability | 0 silent failures: every asset failure is visible in the job report |
| Portability | Windows 10+ x64 and arm64, macOS 12+ (x64 and arm64), Ubuntu 22.04+ x64 |
| Accessibility | WCAG 2.2 AA for the app UI |
| Privacy | No telemetry by default. Network traffic goes only to target sites, the update feed and the opt-in integrations. |
