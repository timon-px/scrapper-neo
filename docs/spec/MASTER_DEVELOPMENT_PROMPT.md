# MASTER DEVELOPMENT PROMPT — Scrapper 2.0 (desktop web-capture & HTML uniqueizer)

> Paste this whole document into a new Claude Code session opened in an **empty Git repository**. It is self-contained: you do not have, and do not need, access to the previous product's code.

---

## PART 0 — Your role and ground rules

You are a senior product engineering team: architect, full-stack TypeScript/Electron engineer, product designer, QA and security engineer. Build the product specified below **from scratch** in this repository.

**Ground rules**
1. **Follow this specification.** Words like MUST, SHOULD and MAY follow RFC 2119. Where the spec is silent, choose the simplest option consistent with it and record the choice in `docs/DECISIONS.md` (date, decision, reason).
2. **Do not invent features** beyond this document. Do not add anti-detection or fingerprint-evasion techniques beyond the uniqueizer transforms specified here.
3. **Work in the phases of PART 11.** At the end of every phase, `pnpm lint`, `pnpm typecheck` and `pnpm test` MUST be green, and you commit with a conventional-commit message.
4. Use the **latest stable version** of every listed library, at or above the stated minimum major. Pin exact versions in the lockfile.
5. Never commit secrets. Signing credentials and tokens come from CI secrets only.
6. User-facing copy given in quotes in this spec MUST be used verbatim (sentence case).
7. **Behaviour parity markers**:
   - *(parity)* = behaviour of the previous product, reproduce it exactly;
   - *(changed)* = intentionally different from the previous product, implement it as written;
   - *(new)* = did not exist before.
8. Open questions are listed in PART 12 with the **default assumption to implement**. Implement the default; do not block on them.

---

## PART 1 — Product overview

**Scrapper** is a cross-platform desktop application (Windows, macOS, Linux) with two tools.

1. **Capture**: saves a web page as a self-contained offline folder.
   - It downloads the HTML and every stylesheet, script, image, font, video and audio file it references.
   - It rewrites all references to relative local paths.
   - It removes analytics, tracking and SEO-meta elements (configurable lists).
   - It can replace every link with a placeholder (default `{offer}`), which downstream tracking or hosting systems substitute with a real URL.
   - **Static mode** downloads the page as the server returns it.
   - **Interactive mode** opens an embedded browser window. The operator clicks through a single-page app, quiz or multi-step page and presses **Capture** (Ctrl/Cmd+B) at each state. Every captured state becomes its own HTML file in the same folder (`index.html`, `index_1.html`, …), sharing one asset set.
2. **Uniqueize**: takes one or more local `.html` / `.htm` / `.php` files and writes a changed copy of each (`<name>-unique.<ext>`). The copies differ from the original and from each other through:
   - random data attributes;
   - salted class names;
   - cache-busting query strings;
   - colour micro-shifts in inline styles;
   - hidden filler blocks;
   - a console marker script;
   - randomised OpenGraph meta and image `alt` texts;
   - optionally, Latin↔Cyrillic look-alike characters;
   - optionally, link placeholders;
   - optionally, text rewritten by an external service.

Around these tools the product provides:
- a job queue with staged progress, cancellation and failure reporting per asset;
- a searchable **History**, with re-run, retry of failed assets, and "uniqueize this capture";
- presets;
- settings (network and proxy, filter lists, defaults);
- an offline **Preview**;
- auto-update;
- two **editions**: *Full* and *Uniqueizer* (uniqueize only).

Everything runs locally. There is **no server, no account and no login**.

**Context** (inferred): operators in performance-marketing teams prepare landing and pre-landing pages for re-hosting with tracker placeholders and need several distinct copies.

**Responsible use**: the app saves pages the operator is entitled to copy. It does not bypass logins, paywalls, CAPTCHAs or bot protection. A one-time first-run notice states this.

---

## PART 2 — Business objectives

| # | Objective | Measure |
|---|---|---|
| O1 | Captures are complete, or explicitly report what is missing | 100 % of failed assets listed per job; 0 silently broken local references (failed assets keep their absolute URL) |
| O2 | Interactive capture works on a clean machine | No external browser, driver or extension; only the bundled Chromium |
| O3 | Fast operator loop | Capture → verify → uniqueize → open folder in ≤ 4 interactions, with no blocking dialogs |
| O4 | Correct transforms | Uniqueizer never reorders CSS declarations or changes non-colour values; output always decodes correctly (UTF-8) |
| O5 | Maintainable and trustworthy | Engine coverage ≥ 90 % on core modules; CI on every push; signed installers; auto-update |

---

## PART 3 — Target users, roles, permissions

| Persona | Needs |
|---|---|
| Operator (primary) | Capture pages quickly, strip trackers, insert placeholders, batch-uniqueize, upload |
| Team lead / power user | Shared conventions: filter lists, placeholder, proxy, presets (export/import) |
| Uniqueizer-only user | A smaller app with the uniqueizer only |

- **Role model**: one local role, **Operator**, with full access to every feature of the installed edition. There is no authentication, authorisation or multi-user data separation.
- **Edition gating**: a build-time flag (`APP_EDITION`) controls which features exist. It is not a permission.

---

## PART 4 — Complete functional inventory

| ID | Feature | Priority | Edition | Kind |
|---|---|---|---|---|
| NET | Unified network client (UA, proxy HTTP/HTTPS/SOCKS5, timeouts, retries, limits, size caps, streaming) | P0 | both | changed |
| SCR | Static capture: URL normalisation, fetch, charset, base URL, discovery, job-wide asset registry, download, rewrite, post-processing, save | P0 | Full | parity + changed |
| FLT | Tracker / SEO-meta filtering with three editable lists (defaults in PART 7) | P0 | Full | parity + changed (case-insensitive) |
| CAP | Interactive capture window: navigation, snapshots (Ctrl/Cmd+B), thumbnails, duplicate detection, computed-styles option, finish, discard, close fallback | P0 | Full | changed (embedded browser) |
| UNQ | Uniqueizer: batch input, validation, PHP protection, transforms T1–T11, collision policy, per-file results | P0 | both | parity + changed |
| JOB | Queue, state machine, staged progress, cancel, crash recovery, after-job behaviour, notifications | P0 | both | new |
| HIS | History list/search/filter, job detail with assets and log tabs, re-run, retry failed assets, uniqueize output, delete (to trash) | P0 (list, detail) / P1 (rest) | both (scrape parts Full only) | new |
| SET | Settings: general, network, capture defaults, uniqueize defaults, experimental, about; export/import | P0 (general, network) / P1 (rest) | both | new |
| FLT-EDIT | Filter lists editor | P1 | Full | new |
| PRE | Presets | P1 | both | new |
| PRV | Offline sandboxed preview with a blocked-remote-requests counter | P1 | Full | new |
| INT-TR | Optional remote text-rewrite integration (Experimental) | P2 | both | parity (was dormant) |
| ONB | First-run responsible-use notice | P1 | both | new |
| CMD | Command palette and global shortcuts | P1 | both | new |
| OBS | Logging (rotating files, redaction, open logs) | P0 | both | changed |
| REL | CI, release, signing, auto-update | P0 (CI) / P1 (release, update) | both | changed |
| ED | Editions build flag | P1 | — | changed (previously a long-lived branch) |

**Removed (do not build)**:
- a splash screen;
- any dependency on an installed Chrome, ChromeDriver/Selenium or a browser extension;
- hard-coded service URLs;
- a window maximum size.

---

## PART 5 — Core business logic and user journeys

### 5.1 Core processes
```
P1 Static capture   URL → fetch → (computed-style step: interactive only) → filter trackers → discover refs (HTML + CSS, recursive)
                    → download assets (bounded, retried) → finalise names → rewrite refs → post-process (<base> removal,
                    optional link placeholder, charset) → save <host>_<YYYYMMDD-HHmmss>/index.html (+ css/ js/ assets/ fonts/ videos/ audios/)
P2 Interactive      URL → capture window → operator captures N states → same pipeline per state, one shared asset registry
                    → index.html, index_1.html, … index_{N-1}.html
P3 Uniqueize        files → validate → (PHP protection) → transforms → write <name>-unique.<ext> (UTF-8)
Chain               P1/P2 result → "Uniqueize output" → P3 pre-filled
```

### 5.2 Key business rules (summary; the normative details are in PART 7)
- One asset registry **per job**. The same URL is downloaded once. File names are unique per folder, case-insensitively, using `name_1.ext`, `name_2.ext`.
- A failed asset keeps its **absolute** URL in the output. The job becomes `partial` and the asset is listed.
- An HTTP status ≥ 400 on the page is still captured *(parity)*, with a warning, and the job is `partial`.
- `<base>` is always removed after it has been used for URL resolution *(parity)*.
- Link replacement sets every `a[href]` to the placeholder and removes `target` (in both tools).
- Output HTML is always UTF-8 with `<meta charset="utf-8">` (capture), or with the charset meta updated whenever the source was not UTF-8 (uniqueize).
- Uniqueizer randomness goes through an injectable RNG. The per-file token `R` is 10 digits and is reused for T1–T4.
- Re-running the uniqueizer on its own output replaces T2, T4 and T6 values, and adds more T7 and T8 nodes *(parity)*.

### 5.3 Primary user journeys
1. **Static capture**:
   1. Capture screen → paste a URL (the scheme is optional) → Enter.
   2. The job detail shows stages (Fetch · Discover · Download · Rewrite · Save) with counters.
   3. Toast "Captured example.com — 1 page, 142 assets, 2 failed" with **Open folder** · **Preview** · **Details**.
2. **Interactive capture**:
   1. Capture screen → Interactive → **Open capture browser**.
   2. In the capture window, browse and press **Capture** (Ctrl/Cmd+B) at each state; thumbnails accumulate.
   3. **Finish & process**, then the same result flow as journey 1.
   4. Closing the window with 0 snapshots offers "Capture & process" (captures the current state), "Discard" or "Keep browsing".
3. **Batch uniqueize**:
   1. Uniqueize screen → drop files (invalid files are listed with reasons).
   2. Review the output folder (defaults to the first file's folder) and the transforms (preset).
   3. **Uniqueize N files** → the job detail with per-file results → Open folder.
4. **Chain**: a finished capture → **Uniqueize output** → the Uniqueize screen pre-filled.
5. **Recover**: History → open a job → Assets tab (failed first) → **Retry failed assets**, or **Re-run**.
6. **Configure**: Settings → Network (proxy + Test connection), Filters (add a rule), Presets; Export settings for the team.


---

## PART 6 — Technical stack and architecture


---

### 1. Platform decision

**Decision: cross-platform desktop application built with Electron + TypeScript + React. All processing is local, and there is no backend server.**

| Option considered | Verdict | Reason |
|---|---|---|
| Keep JavaFX, refactor | ✗ | Interactive capture would still need Selenium and an external Chrome. UI quality and iteration speed stay limited. |
| Web SaaS (server + browser UI) | ✗ for v1 | The core workflows are local: the user's own folders, files and an interactive browsing session. A server would add hosting cost, auth and data custody for no user value. The engine is still built UI-free so a server or CLI can reuse it later. |
| Tauri (Rust shell + web UI) | ✗ | Smaller binaries, but interactive capture needs a fully controllable Chromium with JS injection, per-session proxy and screenshots. System webviews (WebView2, WKWebView, WebKitGTK) differ per OS, and the HTML/CSS tooling would need a Node sidecar anyway. |
| **Electron** | ✓ | Bundled Chromium gives an embedded, scriptable capture browser (`WebContentsView`) with per-session proxy, partitioned in-memory profiles, `executeJavaScript` and `capturePage()`. That removes Selenium, ChromeDriver, the CRX and the Chrome install requirement. The Node ecosystem has mature HTML, CSS and HTTP libraries. electron-builder gives signed installers and auto-update. |

### 2. Technology stack

Use the **latest stable release** of each package at project start, with at least the major version listed. Pin exact versions in the lockfile.

| Concern | Choice | Why |
|---|---|---|
| Runtime | Node.js ≥ 22 LTS (as bundled by Electron); Electron (current stable, ≥ 38) | LTS, security updates |
| Language | TypeScript ≥ 5.6, `strict: true`, `noUncheckedIndexedAccess: true` | Safety across processes |
| Monorepo | pnpm workspaces | Fast, strict dependency isolation; fixes undeclared-dependency issues |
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
| CSS processing | postcss + postcss-safe-parser + postcss-value-parser | AST-level rewriting of `@import` and `url()`; tolerant of broken CSS |
| Colours | culori | Parses all CSS colour syntaxes; precise formatting |
| HTTP | undici (`fetch`/`request`) with `ProxyAgent`; SOCKS5 via `fetch-socks` | Streaming, HTTP/1.1 and keep-alive, proxy support |
| Concurrency | p-limit (global plus per-host limiters) | Bounded parallelism |
| Encoding | `html-encoding-sniffer` + `whatwg-encoding` (or `iconv-lite`) | Correct decoding |
| MIME | `mime-types` (extension ↔ type) + `file-type` (magic bytes) | Replaces Tika |
| IDs | `ulid` | Sortable IDs |
| Logging | electron-log (main + utility process) with rotation | Per-user log folder |
| Packaging | electron-builder (NSIS for Windows, dmg and zip for macOS, deb and AppImage for Linux) | Code signing, notarisation, auto-update |
| Auto-update | electron-updater with GitHub Releases (or a generic HTTPS feed) | REL-4 |
| Unit and integration tests | Vitest | Fast, TypeScript-native |
| E2E tests | Playwright (`_electron` launcher) + `@axe-core/playwright` | Real app automation and accessibility checks |
| Lint and format | ESLint (typescript-eslint, react-hooks, jsx-a11y) + Prettier | Consistency |
| Crash reporting | Optional Sentry Electron SDK, **disabled by default** (opt-in setting) | Privacy |

### 3. Process architecture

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

**ARCH-2 Engine**: lives in `packages/engine` and has no Electron or React imports. It runs inside an Electron `utilityProcess` so the UI never blocks. It is the only code that fetches target sites or transforms HTML. It reports progress through an event callback.

**ARCH-3 Renderer**: sandboxed, `contextIsolation: true`, `nodeIntegration: false`. It talks to main only through `window.api` exposed by the preload.

**ARCH-4 Capture window**: a `BaseWindow` with two `WebContentsView`s.
- The **toolbar** view loads the local bundle `capture-toolbar.html` with its own preload.
- The **page** view loads the target site with **no preload**, in session partition `capture:<jobId>`. The partition has no `persist:` prefix, so it is in-memory and discarded on close, like the original temp profile.
- Main injects the capture script with `webContents.executeJavaScript` in the page's main world.

**ARCH-5 Preview window**: a `BrowserWindow` that opens the output `index.html` from disk in session partition `preview`.
- `webRequest.onBeforeRequest` cancels every `http:`/`https:`/`ws:` request and records each one, which gives the "remote references" count.
- The window is sandboxed, has no preload, and denies new windows.

### 4. Module responsibilities and communication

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

### 5. Data flow (static scrape)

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

### 6. Job state machine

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

### 7. Error-handling strategy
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

### 8. Security model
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

### 9. Configuration strategy

| Layer | Mechanism | Examples |
|---|---|---|
| Build-time | Vite `define` from env at build | `APP_EDITION` (`full`/`uniqueizer`), `UPDATE_FEED_URL`, `SENTRY_DSN` (optional) |
| User settings | SQLite `settings` table (JSON per key) validated by a Zod schema with defaults; migrations upgrade the shape | output folder, network, placeholder, uniqueizer defaults |
| Seed data | `packages/engine/src/filters/defaults.ts` | default filter lists (original YAML contents) |
| Secrets | `safeStorage` encrypted fields | proxy password, API token |
| Runtime env vars | **none required** | — |

A settings **export and import** (JSON, secrets excluded) supports team sharing.

### 10. Editions (ED-1)
- `APP_EDITION=full` builds everything.
- `APP_EDITION=uniqueizer`:
  - the Capture route, the scrape IPC handlers, the capture window code and the preview "remote references" check are excluded at build time through `import.meta.env` guards with dead-code elimination;
  - the product name becomes "Uniqueizer", with a different app ID and icon;
  - a separate installer is produced.
- Both editions are built from the same branch.

### 11. Repository layout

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

### 12. Non-functional requirements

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

---

## PART 7 — Functional specification (normative)

Normative specification of every feature of the new product.
"MUST" / "SHOULD" follow RFC 2119.
Each feature uses the template: **Purpose · Roles · Entry points · Behaviour · Rules · Data/API · Validation · Errors · Edge cases · Dependencies · Acceptance criteria**.
The single role everywhere is **Operator** (local user, full access). Edition availability is noted where it matters.
Features marked *(parity)* reproduce behaviour of the previous product exactly. Features marked *(changed)* intentionally differ, and the difference is stated.

---

### NET — Network client (engine)

**Purpose**: one HTTP stack for every request the engine makes: pages, stylesheets, assets, the text-rewrite service and the proxy test.

**Behaviour and rules**
- **NET-1 Headers**:
  - `User-Agent` = `settings.network.userAgent` on every request;
  - `Accept`:
    - documents: `text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8`;
    - stylesheets: `text/css,*/*;q=0.1`;
    - other requests: `*/*`;
  - `Accept-Language: en-US,en;q=0.9`;
  - `Accept-Encoding` handled by undici (gzip, deflate, br);
  - `Referer` = the page URL for sub-resources when `sendReferer` is true.
- **NET-2 Redirects**: follow up to 10 (301/302/303/307/308). Record the final URL.
- **NET-3 Timeouts**: connect = `connectTimeoutMs`, whole request = `timeoutMs`. Every request takes an `AbortSignal` linked to the job's cancellation.
- **NET-4 Concurrency**: a global limiter (`maxConcurrentDownloads`) and a per-host limiter (`maxPerHost`). Stylesheet fetches and asset downloads share them.
- **NET-5 Retries**: up to `retries` extra attempts on:
  - network errors (`ECONNRESET`, `ETIMEDOUT`, `EAI_AGAIN`, `ECONNREFUSED`, `UND_ERR_*` timeouts);
  - HTTP 408, 429, 500, 502, 503 and 504.

  Backoff is `500 ms × 2^attempt + random(0–250 ms)`. `Retry-After` is honoured when it is ≤ 10 s; above that, the attempt fails immediately with the status.
- **NET-6 Size caps**: if `Content-Length` exceeds the cap, abort before reading. When streaming, abort as soon as the cap is exceeded. The caps are `maxDocumentBytes` for HTML and CSS and `maxAssetBytes` for assets. Failure code `LIMIT_EXCEEDED`.
- **NET-7 Proxy**: when `proxy.enabled`, **every** engine request goes through it:
  - `http`/`https` proxies through an undici `ProxyAgent` with Basic auth when a username is set;
  - `socks5` through a SOCKS dispatcher (`fetch-socks`) with username and password when set.
- **NET-8 TLS**: certificate verification is always on. A TLS error is reported as `NETWORK_ERROR`, with the message "Secure connection failed: <reason>".
- **NET-9 Streaming**: asset bodies stream to `<target>.part`. On success the file is renamed atomically, and on failure the `.part` file is deleted.

**Errors**: `NETWORK_ERROR`, `HTTP_ERROR` (`details.status`), `LIMIT_EXCEEDED`, `CANCELLED`.

**Acceptance criteria**
1. With the proxy enabled, a fixture server that records client IPs and headers sees **all** page, CSS and asset requests come through the proxy, carrying the configured UA.
2. A 503-then-200 asset succeeds with `attempts=2`.
3. A 3 MB HTML body is read completely (no truncation). A body over `maxDocumentBytes` fails with `LIMIT_EXCEEDED`.
4. Cancelling a job aborts in-flight requests within 1 s.
5. With `maxPerHost=2`, there are never more than 2 concurrent connections to one host (asserted by the fixture server).

---

### SCR — Static capture (Full edition)

**Purpose**: save one URL as an offline folder.
**Entry points**: the Capture screen (Static mode), the command palette "New capture", Re-run from History.

#### SCR-IN — Input
- **SCR-IN-1 URL normalisation** (`validate.url` and `jobs.createScrape`):
  1. Trim whitespace. Fail on an empty value: "Enter a web address".
  2. If the value starts with `//`, prefix `https:`.
  3. Otherwise, if it has no scheme (it does not match `^[a-z][a-z0-9+.-]*:`), prefix `https://`.
  4. Parse with the WHATWG `URL`. Fail with "Enter a valid web address".
  5. If the scheme is not `http:` or `https:`, fail with "Enter a web address that starts with http:// or https://".
  6. The hostname must be non-empty and either contain a dot, be `localhost`, or be an IP literal. Otherwise fail with "Enter a full domain, for example example.com".
  7. The length must be ≤ 2048. Otherwise fail with "Web address is too long".
  8. The fragment is kept, because interactive mode may need hash routes. Static fetching never sends it.
- **SCR-IN-2 Output directory**: must exist, be a directory and be writable. Writability is tested by creating and deleting a temp file. Errors: "This folder doesn't exist" / "Scrapper can't write to this folder".
- **SCR-IN-3 Options**: `stripTrackers` (default true), `replaceLinks` (default false), `linkPlaceholder` (1–200 chars, default `{offer}`), `computedStyles` (must be false for static mode).

#### SCR-OUT-1 — Job folder *(changed)*
- Create `<outputDir>/<hostname>_<YYYYMMDD-HHmmss>` using local time.
  - `hostname` comes from the final URL after redirects in static mode, or from the first snapshot URL in interactive mode.
  - The hostname is ASCII/punycode as given by `URL.hostname`, and contains no port.
- If the folder exists, append `-2`, `-3`, ….
- *The previous product used `<host>_<epochMillis>`; the readable timestamp is intentional.*
- The folder is created only after the page fetch succeeds. A failed static fetch leaves no empty folder.

#### SCR-FETCH — Page fetch (static)
1. GET the normalised URL (without the fragment) through NET as a document.
2. Record `httpStatus` and `finalUrl`.
3. If the status is ≥ 400, continue *(parity)*, but add the warning "The page returned HTTP <code>. The saved copy contains that response." The job ends no better than `partial`.
4. Content type:
   - accepted: `text/html` and `application/xhtml+xml`;
   - a missing or `text/plain` type is accepted if the first 1 KB contains `<html` or `<!doctype html` (case-insensitive);
   - anything else fails with `UNSUPPORTED`: "The address returned <type>, not a web page."
5. Decode in this order:
   - BOM;
   - charset in `Content-Type`;
   - `<meta charset>` / `http-equiv` prescan of the first 1024 bytes;
   - UTF-8 fallback.

   Unknown labels fall back to UTF-8 with the warning "Unknown encoding <label>; decoded as UTF-8".

#### SCR-PARSE — Parsing and base URL
- Parse with parse5, through cheerio with `{ xml: false }`, as a full document.
- **Effective base URL** = the first `base[href]` resolved against the page URL if present; otherwise the page URL (final URL, or snapshot URL in interactive mode).
- Every relative reference is resolved against the effective base, except references inside external stylesheets, which resolve against the stylesheet URL.

#### FLT — Tracker and meta filtering (when `stripTrackers`)
Run in this order, before discovery:
- **FLT-1 Element selectors**: for each enabled `element_selector` rule, remove all matching elements. A selector that throws is skipped with the warning "Invalid filter selector: <value>".
- **FLT-2 Source keywords**: for every `script[src]` and `iframe[src]`, remove the element if the lower-cased raw `src`, or the lower-cased resolved absolute URL, contains any enabled `src_keyword` (lower-cased).
- **FLT-3 Inline keywords** *(changed: case-insensitive)*: for every `script` without `src`, remove the element if its lower-cased text contains any enabled `inline_keyword` (lower-cased).
- Log one line per removed element: "Removed tracker: <selector|keyword>", with a summary count in the job summary warnings ("Removed 7 tracker elements").

#### SCR-DISC — Reference discovery
Build a list of **references**. Each reference is `{owner, kind, rawUrl, absUrl, typeHint}`, where:
- `owner` is an HTML attribute (element + attribute + optional srcset candidate index) or a CSS location (stylesheet id + AST node);
- `kind` is `html-attr` | `srcset` | `css-url` | `css-import`.

Skip any raw value that is:
- empty or whitespace;
- `#…`;
- or whose scheme is `data:`, `blob:`, `javascript:`, `about:`, `mailto:`, `tel:`, `sms:` or `chrome:`;
- or that resolves to a non-`http(s)` URL.

| # | Selector / source | Attribute(s) | typeHint |
|---|---|---|---|
| H1 | `link[href]` whose `rel` tokens (case-insensitive, whitespace-split) include `stylesheet` | `href` | `stylesheet` |
| H2 | `script[src]`, `script[data-rocket-src]` | `src`, `data-rocket-src` | `script` |
| H3 | `[src]` except `script`, `iframe`, `frame` | `src` | by tag: `img`, `input[type=image]` → image; `video` → video; `audio` → audio; `source` → parent `video` → video / parent `audio` → audio / otherwise image; `track`, `embed` → none |
| H4 | `[data-lazy-src]`, `[data-src]` except `script`, `iframe` | same attribute | image *(`data-src` is new)* |
| H5 | `[srcset]`, `[data-lazy-srcset]`, `[data-srcset]` | srcset candidates (parsed with the HTML spec srcset algorithm; descriptors preserved) | image *(`data-srcset` is new)* |
| H6 | `[poster]` | `poster` | image |
| H7 | `link[href]` not matched by H1, and `meta[content]` | `href` / `content` — registered **only if** the URL's extension classifies as image, font, audio or video *(parity)*. For `meta[content]` the value must look like a URL (`http(s)://`, `//`, `/` or a path with a file extension). | from extension |
| H8 | `<style>` element text and every `[style]` attribute | CSS references (below), **inline context** | — |

**CSS references**:
- Parse with `postcss-safe-parser`. Style attributes are parsed as the body of a dummy rule `x{…}`.
- `@import`: the first param node is a string or `url()`, which gives the URL. The remaining params (media queries, `supports()`, `layer`) are preserved. typeHint `stylesheet`.
- Declarations: parse the value with `postcss-value-parser`:
  - every `url()` function (case-insensitive) → its argument;
  - inside `image-set()` / `-webkit-image-set()`, string arguments are URLs too.
- Inside `@font-face` the typeHint is `font`. Elsewhere `url()` has no hint.

**External stylesheets** (H1 and CSS `@import` with a stylesheet hint) are fetched **during discovery**:
- through NET as a stylesheet;
- decoded by BOM → `Content-Type` charset → `@charset` → UTF-8;
- parsed, with their own references discovered recursively.
- A visited set by absolute URL prevents cycles. The maximum import depth is 10; beyond it the import stays remote with a warning.
- A stylesheet whose fetch fails is marked `failed`. Its referencing `<link>` or `@import` keeps the absolute remote URL.
- A response with status 2xx is used even when its `Content-Type` is not `text/css`. Google-Fonts-style URLs without `.css` are handled because selection is by `rel`, not by file name *(changed)*.

#### SCR-ASSET — Asset registry (one per job)
- **SCR-ASSET-1 Key**: the absolute URL without its fragment. Query strings are kept. The same URL referenced from any page or stylesheet of the job maps to one file.
- **SCR-ASSET-2 Type classification**, first match wins:
  1. typeHint `stylesheet`, `script` or `font`;
  2. response `Content-Type`:
     - `text/css` → stylesheet;
     - `*javascript*` / `*ecmascript*` → script;
     - `font/*`, `application/font-*`, `application/x-font-*`, `application/vnd.ms-fontobject` → font;
     - `image/*` → image;
     - `video/*` → video;
     - `audio/*` → audio;
  3. URL extension via `mime-types` (same mapping);
  4. magic bytes via `file-type` (same mapping);
  5. typeHint image, video or audio;
  6. otherwise `asset`.
- **Folders** *(parity)*:

  | Type | Folder |
  |---|---|
  | stylesheet | `css/` |
  | script | `js/` |
  | image | `assets/` |
  | asset | `assets/` |
  | font | `fonts/` |
  | video | `videos/` |
  | audio | `audios/` |

  Folders are created only when they get a file.
- **SCR-ASSET-3 Uniqueness**: names are unique **per folder, case-insensitively, across the whole job**. On a collision, use `base_1.ext`, `base_2.ext`, … *(parity pattern)*.
- **SCR-ASSET-4 File-name algorithm**:
  1. Take the last segment of the URL pathname and percent-decode it (keep the raw segment if decoding fails). An empty segment becomes `file`.
  2. Replace every character outside `[A-Za-z0-9._-]` with `-`. Collapse repeated `-`. Trim `-` and `.` from both ends. An empty result becomes `file`.
  3. Split `base` and `.ext` (the extension is the last `.` segment, 1–10 alphanumerics).
  4. If there is no extension:
     - stylesheet → `.css`;
     - script → `.js`;
     - otherwise the extension from the response `Content-Type` via `mime-types.extension()`;
     - otherwise none.
  5. A stylesheet must end in `.css`: if the extension differs, append `.css` (for example `css2` → `css2.css`).
  6. Truncate `base` so the full name is ≤ 100 characters.
  7. If `base` (case-insensitive) is a Windows reserved name (`CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`, `LPT1`–`LPT9`), prefix `_`.
- **SCR-ASSET-5 Naming happens after download**: names are final only once the Content-Type is known. References are rewritten afterwards (SCR-REWRITE).
- **SCR-ASSET-6 Download**:
  - all non-stylesheet assets download through NET into their final folder (`.part` then rename);
  - status 2xx is success;
  - anything else, or an error, marks the asset `failed` with `httpStatus` / `error`;
  - each attempt increments `attempts`;
  - each finished asset emits an `asset` event.

#### SCR-REWRITE — Reference rewriting
- **Downloaded asset or saved stylesheet**:

  | Location | Rewritten value |
  |---|---|
  | HTML attribute | `./<folder>/<name>` |
  | srcset candidate | `./<folder>/<name>`, descriptor preserved |
  | inline CSS (style attribute or `<style>`): `url()` | `url('./<folder>/<name>')` |
  | inline CSS: `@import` | `@import url('./css/<name>') <preserved params>` *(changed: previously `./<name>`, which was wrong for inline CSS)* |
  | stylesheet file in `css/`: `url()` | `url('../<folder>/<name>')` |
  | stylesheet file in `css/`: `@import` | `@import url('./<name>') <preserved params>` |

- **Failed or skipped asset**: the reference becomes the **absolute URL** (never a broken local path) *(changed)*.
- **SCR-POST-3**: every localised `link[rel~=stylesheet]` and every localised `script` loses its `integrity` and `crossorigin` attributes *(changed)*.
- CSS is regenerated from the postcss AST. Untouched parts keep their original raws.

#### SCR-POST — Post-processing *(parity)*
1. Remove every `base` element.
2. If `replaceLinks`: set `href` of every `a[href]` to `linkPlaceholder` (exact string) and remove `target`.
3. **SCR-SAVE-2 Charset** *(changed)*: remove `meta[charset]` and `meta[http-equiv="content-type" i]`, then insert `<meta charset="utf-8">` as the first child of `head`.

#### SCR-SAVE — Save
- Serialise with parse5, keeping the original doctype; if none existed, emit none.
- Write UTF-8 atomically. Page 0 is `index.html`; page *i* ≥ 1 is `index_<i>.html` *(parity)*.
- Write stylesheet files to `css/<name>`.
- Record `job_outputs` rows (kind `page`).

#### SCR-RESULT
| Status | Condition |
|---|---|
| `succeeded` | all pages saved, 0 failed assets, every page status < 400 |
| `partial` | ≥ 1 page saved and (failed assets > 0, or a page status ≥ 400, or a page failed) |
| `failed` | 0 pages saved |

- The toast copy is `Captured <host> — <n> page(s), <m> assets[, <k> failed]` with the actions *Open folder* · *Preview* · *Details*.
- Behaviour after completion follows `general.afterJob` (JOB-6).

**SCR edge cases**
- A page with 0 assets saves `index.html` only, with no sub-folders.
- An asset URL that is a directory (`/img/`) is named `file` or `file.<ext from type>`.
- Two different URLs with the same file name produce `logo.png` and `logo_1.png`, both referenced correctly.
- The same asset used on pages 0 and 1 is downloaded once.
- An HTML document over the cap fails the job. A CSS file over the cap marks that stylesheet failed (it stays remote).
- `<base href="https://cdn.example.com/">` is honoured for resolution, then removed.
- Scripts with `type="module"` are localised but may not run from `file://` (a browser restriction). The job adds the warning "Module scripts may not run when opened from disk; use a local web server or the in-app preview."

**SCR acceptance criteria** (against local fixture sites; see Testing)
1. The fixture "kitchen-sink" page produces exactly the expected file tree and HTML (golden comparison after normalising the timestamped folder name).
2. All references in the saved HTML and CSS resolve to existing files, except assets the fixture serves with 404, which stay as absolute URLs, and the job is `partial` with those assets listed.
3. A 3 MB page is saved without truncation.
4. A windows-1251 page displays correctly from the saved `index.html` (UTF-8 with meta charset).
5. A stylesheet served at `/css2?family=X` is saved as `css/css2.css` and its font files land in `fonts/`.
6. `integrity` attributes are absent on localised links and scripts.
7. `replaceLinks` with placeholder `{offer}` turns every `<a>` into `href="{offer}"` without `target`.
8. With `stripTrackers` off, no element is removed.

---

### CAP — Interactive capture (Full edition)

**Purpose**: capture pages that need interaction, such as SPAs, quizzes and multi-step forms.
**Entry points**: the Capture screen (Interactive mode) → **Open capture browser**.

**Behaviour and rules**
- **CAP-1 Session**:
  - `jobs.createScrape` with `mode=interactive` creates the job (`awaiting_capture`) and opens the capture window (a `BaseWindow`, default 1280×860).
  - The page view uses the in-memory partition `capture:<jobId>`, with the UA from settings (`session.setUserAgent`) and the proxy from settings (`session.setProxy`; credentials answered through the `login` event for that `webContents`).
  - Every permission request is denied and downloads are cancelled.
  - `window.open` / `target=_blank` load in the same view.
- **CAP-2 Navigation**: the toolbar offers back, forward, reload/stop and an editable address bar (input goes through SCR-IN-1). The initial URL is the job URL, fragment included.
- **CAP-3 Snapshot** (button, Ctrl/Cmd+B in either view, or `capture.snapshot`): main runs this script in the page's main world with `executeJavaScript`:
  ```js
  (() => {
    const dt = document.doctype;
    const doctype = dt ? `<!DOCTYPE ${dt.name}${dt.publicId ? ` PUBLIC "${dt.publicId}"` : ''}${!dt.publicId && dt.systemId ? ' SYSTEM' : ''}${dt.systemId ? ` "${dt.systemId}"` : ''}>\n` : '';
    const html = doctype + document.documentElement.outerHTML;
    let styles = null; const unreadable = [];
    if (__WANT_STYLES__) {
      styles = '';
      const sheets = [...document.styleSheets, ...(document.adoptedStyleSheets || [])];
      for (const sheet of sheets) {
        try { for (const rule of sheet.cssRules) styles += rule.cssText + '\n'; }
        catch { if (sheet.href) unreadable.push(sheet.href); }
      }
    }
    return { html, url: location.href, title: document.title, styles, unreadable };
  })()
  ```
  `__WANT_STYLES__` is substituted with the job's `computedStyles` value.
  - The result is stored as snapshot *n* (in memory plus `<userData>/tmp/<jobId>/snapshot-<n>.json`).
  - A thumbnail comes from `webContents.capturePage()`, resized to 320 px wide JPEG at quality 70.
- **CAP-4 Duplicates**: if the SHA-256 of `html` equals an existing snapshot's hash, the snapshot is not added; the toast says "Identical to snapshot <k>".
- **CAP-5 Base URL per snapshot** *(changed)*: each snapshot is processed with its own `url` as the page URL, not the job's initial URL.
- **CAP-6 Computed styles** (when `computedStyles` and `styles != null`), applied in the engine **before** filtering:
  1. Remove every `link[rel~=stylesheet]` **except** those whose resolved `href` is in `unreadable` *(changed: previously cross-origin rules were lost)*.
  2. Remove all `style` elements.
  3. Remove `.hide-when-no-script` elements *(parity)*.
  4. Append `<style>` + `styles` to `head`.
- **CAP-7 Status chip**:
  - `loading` (between `did-start-loading` and `did-stop-loading`);
  - `ready`;
  - `captured` (right after a snapshot, until the next navigation);
  - `changed` (after `did-navigate` / `did-navigate-in-page` following a capture).
- **CAP-8 Finish and close**:
  - *Finish & process* with n ≥ 1 snapshots: close the window, set the job `running`, and send the snapshots in order (ordinal 0…n−1) to the engine. Processing is identical to SCR from FLT onward, with the computed-style step first.
  - *Discard*: confirm, close, and set the job `cancelled`.
  - OS close: show the dialogs from the UI spec. "Capture & process" with 0 snapshots takes one snapshot of the current page, then finishes. This preserves the previous product's "save last state on close" fallback, made explicit.
  - The temp snapshot directory is deleted when the job finishes or is cancelled.
- **CAP-9 Limits**:
  - at most 50 snapshots per job (the Capture button is disabled with a tooltip at the limit);
  - a snapshot over `maxDocumentBytes` is rejected with a toast.
- **CAP-10 Single window**: one capture window per job. "Focus capture window" in the job detail focuses it. Several capture jobs may be open at once.

**Errors**:
- navigation errors appear in the view;
- script failure gives the toast "Couldn't capture this page: <message>";
- engine processing errors follow SCR.

**Edge cases**
- Pages that block `outerHTML` access do not exist; cross-origin iframes are not captured (their `src` stays remote).
- Form field values typed by the user are not in the DOM attributes and are not captured. This is a known limitation, documented in help text.
- Hash-route SPAs produce distinct snapshot URLs, which is fine.

**Acceptance criteria**
1. On a machine without Google Chrome, an interactive capture of the fixture SPA works end-to-end.
2. Capturing 3 states produces `index.html`, `index_1.html` and `index_2.html` with each state's DOM.
3. Pressing Ctrl/Cmd+B twice without a DOM change adds 1 snapshot and shows the duplicate toast.
4. Closing the window with 0 snapshots and choosing *Capture & process* produces `index.html` of the current state.
5. With computed styles on, CSS-in-JS rules on the fixture appear in the injected `<style>`, and a cross-origin stylesheet `<link>` is kept and localised.
6. The proxy setting is applied: the fixture proxy logs the capture window's requests.
7. Discard leaves no output folder and the job is `cancelled`.

---

### UNQ — Uniqueizer (both editions)

**Purpose**: make distinct copies of HTML or PHP pages in batch.
**Entry points**: the Uniqueize screen (drop or browse), "Uniqueize output" from a scrape job, the palette, Re-run.

#### UNQ-IO — Input and output
- **UNQ-IO-1 File validation** (`validate.htmlFiles`, repeated at job start). Each file must:
  - exist and be a regular file;
  - be readable;
  - have the extension `.html`, `.htm` or `.php` (case-insensitive): "Only .html, .htm and .php files are supported";
  - be ≤ 50 MB: "File is larger than 50 MB";
  - have no NUL byte in its first 8 KB: "This doesn't look like a text HTML file".

  Duplicates (same real path) are dropped. The limit is 1–500 files per job.
- **UNQ-IO-2 Decoding**: BOM → `<meta charset>` prescan → UTF-8.
- **UNQ-IO-3 PHP protection** (`.php` files only) *(changed: previously rejected or broken)*:
  1. Before parsing, replace every match of `/<\?(?!xml)(?:php\b|=)?[\s\S]*?(?:\?>|$)/gi` with the token `<i>`, and keep the originals by index.
  2. After serialising, replace the tokens back.
  3. If tokens are missing (removed by a transform that overwrote an attribute, for example link replacement or alt randomisation) → add the warning "<k> PHP blocks were replaced by transforms" to that file's result.
  4. PHP blocks in tag-name or attribute-name position may still confuse the HTML parser. This is documented as a known limitation.
- **UNQ-IO-4 Writing**:
  - Write UTF-8 atomically.
  - If the source encoding was not UTF-8, set `<meta charset="utf-8">` in the same way as SCR-SAVE-2. Otherwise leave the charset meta untouched.
  - Serialise with parse5 and keep the original doctype.
- **UNQ-IO-5 Output name and collisions**:
  - The name is `<base>-unique.<ext>` (extension case preserved; a file without an extension gets `<name>-unique`) *(parity)*.
  - The folder is `outputDir`, which defaults to the folder of the first input *(parity)*.
  - When two inputs in one job map to the same output path, the second and later get `-unique-2`, `-unique-3`, ….
  - If a file already exists on disk: `onCollision=overwrite` (default, parity) replaces it; `suffix` picks the next free `-unique-<n>`.

#### UNQ-RUN — Execution
- **UNQ-RUN-1**: files are processed sequentially in the engine host, yielding to the event loop between files.
- **UNQ-RUN-2**: progress ratio = `(filesDone + fractionOfCurrent) / filesTotal`. The fraction is 0.8 after the traversal, 0.95 after text rewrite and 1.0 after the save.
- **UNQ-RUN-3**: each file gets its own result (`ok` or `failed` with the error). Status:
  - `succeeded` = all files ok;
  - `partial` = some files ok;
  - `failed` = none.

#### UNQ-RNG — Randomness
- Every random choice goes through an injected `Rng` interface:
  - `int(minInclusive, maxExclusive)`;
  - `pick(array)`;
  - `digits(n)`;
  - `chars(n, alphabet)`.
- Production uses `crypto.randomInt`. Tests use a seeded generator so outputs are deterministic for golden files.

#### UNQ-T — Transforms
Per file, first draw `R = rng.digits(10)`.
Then walk every node in document order (depth-first). **For elements**, apply in this order, each gated by its toggle:

| ID | Toggle (default) | Rule |
|---|---|---|
| T1 | `ogMeta` (on) | `meta` whose `property` ∈ {`og:title`,`og:description`,`og:type`,`og:url`,`og:image`} and that has a `content` attribute → `content = R` |
| T2 | `dataAttr` (on) | Tag not in {`html`,`head`,`body`,`script`,`style`,`link`,`meta`,`img`} → remove `data-changed`, `data-modified` and `data-updated`; then set `rng.pick([data-changed, data-modified, data-updated]) = R` |
| T3 | `imgAlt` (on) | `img` → `alt = R`, added if absent |
| T4 | `cacheBust` (on) | (a) `link` whose `rel` contains the substring `stylesheet` (case-insensitive), with `href`, and whose last path segment (query excluded) contains `.css`; (b) `script` with `src` and/or `data-rocket-src` *(changed: `data-rocket-src` is now also handled)*. For each such URL attribute, set the query parameter `v=R`: replace an existing `v` in place, otherwise append it, and keep every other parameter, the hash and the relative or absolute form *(changed: fixes `?a=1?v=`)* |
| T5 | `colorJitter` (on) | Elements with a `style` attribute: parse the declarations with postcss-safe-parser. For each declaration value, walk the postcss-value-parser nodes and treat as a colour: (i) `function` nodes named `rgb`, `rgba`, `hsl`, `hsla`, `hwb`, `lab`, `lch`, `oklab`, `oklch` or `color`, and (ii) `word` nodes that culori parses as a colour (hex or named), **excluding** `transparent`, `currentcolor`, `inherit`, `initial`, `unset`, `revert`, `revert-layer` and `none`. For each colour: `d = rng.int(1,3)`; convert to sRGB 0–255; add `d` to each of r, g and b; clamp to 0–255; emit lowercase `#rrggbb`, or `#rrggbbaa` when alpha < 1. Keep declaration order, `!important` and the original formatting of untouched parts. If no colour changed, the attribute stays byte-identical *(changed: correct parsing)* |
| T9 | `replaceLinks` (off) | `a[href]` → `href = linkPlaceholder`; remove `target` *(changed: `target` is now also removed, consistent with capture)* |
| T6 | `classSalt` (on) | An element **with a `class` attribute** (even an empty one): remove every class matching `^(coz-|moz-|loz-|taz-|kaz-)\S*$`, then add `rng.pick(PREFIXES) + rng.chars(12, ALPHABET)` |

**For text nodes** (skipping descendants of `script` and `style`):

| ID | Toggle (default) | Rule |
|---|---|---|
| T11 | `textRewrite` (off; requires `experimental.textRewrite.enabled`) | Collect non-blank text nodes in document order; after the traversal, call INT-TR and replace the texts |
| T10 | `homoglyphs` (off) | Swap each character by the homoglyph table in both directions. When T11 is also on, T10 runs on the rewritten text. |

**After the traversal**:

| ID | Toggle (default) | Rule |
|---|---|---|
| T7 | `hiddenDivs` (on) | Append `rng.int(1,5)` elements `<div style="display: none;">{rng.chars(10, ALPHABET)}</div>` to the end of `body` |
| T8 | `consoleMarker` (on) | Append `<script>console.log('msg: {rng.digits(10)}');</script>` to the end of `body` |

**Constants** *(parity)*:
- `PREFIXES = ['coz-','moz-','loz-','taz-','kaz-']`
- `ALPHABET = 'abcdefghijklmnopqrstuvwxyzABCDEFGJKLMNPRSTUVWXYZ0123456789'`
- `DATA_ATTRS = ['data-changed','data-modified','data-updated']`
- `OG_PROPERTIES = ['og:title','og:description','og:type','og:url','og:image']`
- `EXCLUDED_TAGS = ['html','head','body','script','style','link','meta','img']`
- `R` length = 10.

**Homoglyph table** (T10):

| Cyrillic | U+0430 а | U+0435 е | U+043E о | U+0441 с | U+0445 х | U+0456 і | U+0410 А | U+0412 В | U+0415 Е | U+041C М | U+041D Н | U+041E О | U+0420 Р | U+0421 С | U+0422 Т | U+0425 Х |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Latin | a | e | o | c | x | i | A | B | E | M | H | O | P | C | T | X |

Mapped Latin letters become Cyrillic and mapped Cyrillic letters become Latin. All other characters are unchanged. Applying the swap twice restores the input.

**Re-run behaviour** *(parity)*: running the uniqueizer on its own output replaces T2, T4 and T6 values, and adds further T7 and T8 nodes.

**Errors (per file)**: read error, decode error, write error, text-rewrite warnings. A failing file never aborts the other files.

**Acceptance criteria**
1. With a fixed seed, the fixture `landing.html` produces byte-identical output to the golden file for (a) default transforms, (b) all transforms on, and (c) all transforms off. With all off, the output equals the input re-serialised, apart from a charset change when the source was not UTF-8.
2. `style="color: red; background: url(https://x.test/a.png) no-repeat; color: blue"` becomes a value where only `red` and `blue` changed (to `#ff0101`/`#ff0202` or `#0101ff`/`#0202ff` style values), and the order, the URL and the duplicate `color` are preserved.
3. `href="a.css?x=1"` becomes `a.css?x=1&v=R`, and `href="a.css?v=1&x=2"` becomes `a.css?v=R&x=2`.
4. A `.php` file with `<?php echo $title; ?>` in text and `<a href="<?= $u ?>">` keeps both PHP blocks byte-identical when `replaceLinks` is off.
5. Homoglyph on, applied twice in two jobs, returns the original text.
6. Two inputs `a/index.html` and `b/index.html` into one folder produce `index-unique.html` and `index-unique-2.html`.
7. One unreadable file in a batch of 3 gives status `partial` with 2 outputs.
8. Running on an output a second time leaves exactly one `coz-|moz-|loz-|taz-|kaz-` class per element and one `data-changed|modified|updated` attribute per eligible element.

---

### INT-TR — Remote text rewrite (optional integration, both editions)

- **Purpose**: preserve the previous product's dormant AI-rewrite capability as an explicit opt-in.
- **Enablement**: Settings → Experimental → enable, plus an endpoint (`https://…`; `http://localhost…` allowed). This shows the T11 toggle in Uniqueize.
- **Protocol**:
  - `POST endpoint`, JSON `{"html":[{"key":"0","value":"…"},…],"lang":"<lang>"}`, optional auth header;
  - the response is the same shape;
  - requests are batched at ≤ 2,000 entries or ≤ 1 MB.
- **Rules**:
  - entries are matched by `key`;
  - a missing key or non-string value keeps the original;
  - a length mismatch, non-2xx status, timeout or invalid JSON keeps **all** originals for that file and adds the warning "Text rewrite skipped: <reason>". The file still succeeds *(changed: previously the error aborted the file)*.
- **Security**:
  - the token is stored encrypted;
  - the Settings screen warns that page text is sent to the endpoint;
  - no text is ever sent unless both the setting and the per-job toggle are on.
- **Acceptance criteria**:
  1. Against a mock server that upper-cases values, the texts are replaced.
  2. A mock returning fewer entries leaves the texts unchanged and the warning appears.
  3. With the setting disabled, the toggle is not visible and no request is made.

---

### JOB — Jobs, queue and progress

- **JOB-1 Queue**:
  - FIFO;
  - `maxConcurrentJobs` (default 2) jobs in `running`;
  - interactive jobs in `awaiting_capture` do not use a slot;
  - jobs persist in the database at every status change.
- **JOB-2 State machine**:

  | From | Allowed transitions |
  |---|---|
  | `queued` | `running`, `awaiting_capture` (interactive), `cancelled` |
  | `awaiting_capture` | `running`, `cancelled` |
  | `running` | `succeeded`, `partial`, `failed`, `cancelled` |

  Any other transition is a programming error and is logged.
- **JOB-3 Progress**: scrape stage weights:

  | Stage | Range |
  |---|---|
  | fetching | 0–0.10 |
  | discovering | 0.10–0.25 |
  | downloading | 0.25–0.85 (by `assetsDone/assetsTotal`) |
  | rewriting | 0.85–0.95 |
  | saving | 0.95–1.00 |

  With several pages, discovering, rewriting and saving advance by the fraction of pages done. The ratio never decreases. Events are throttled to ≤ 10/s.
- **JOB-4 Cancel**:
  - allowed from `queued`, `awaiting_capture` and `running`;
  - aborts network and processing within 1 s;
  - scrape: delete the partially created job folder;
  - uniqueize: completed files are kept and listed;
  - status `cancelled`.
- **JOB-5 Recovery**:
  - on start-up, jobs in `queued`, `running` or `awaiting_capture` become `failed`, code `INTERRUPTED`, message "The app was closed before this job finished";
  - their temp folders are removed;
  - if the engine host crashes, its running jobs fail with `ENGINE_CRASHED` and the host restarts.
- **JOB-6 After completion** (`general.afterJob`):
  - `notify` (default): a toast, plus an OS notification when the window is unfocused;
  - `openFolder`: open the output folder automatically and also show the toast;
  - `nothing`: no toast; only the history updates.
- **JOB-7 Open folder**: `app.openPath(outputDir)`. If the folder no longer exists: toast "This folder was moved or deleted."
- **Acceptance criteria**:
  1. With 3 jobs submitted and max 2, the third starts when one finishes.
  2. Cancel during the download stage leaves no folder.
  3. Killing the app mid-job and restarting marks the job interrupted.
  4. Progress is monotonic in recorded event streams.

---

### HIS — History and job detail

- **HIS-1 List**: `jobs.list`, newest first, cursor pagination (50 per page). Search matches `title`, the input URL and the input file names (SQL `LIKE`, case-insensitive). Filters: type, status, date range.
- **HIS-2 Detail**: `jobs.get`, `jobs.assets` (filter and search), `jobs.logs` (tail, then live events).
- **HIS-3 Re-run**: a new job with the same input and options and `parentJobId` set. If the output folder no longer exists → `VALIDATION_ERROR` "The original output folder no longer exists — choose a new one", and the form opens pre-filled.
- **HIS-4 Retry failed assets** (scrape, status `partial`):
  1. Re-download the failed assets with the current network settings.
  2. For each newly downloaded asset, re-open the saved pages and CSS files, rewrite the references whose value equals the asset's absolute URL to the local path (SCR-REWRITE rules), and save atomically.
  3. Recompute the job status and summary.
- **HIS-5 Uniqueize output** (scrape `succeeded` or `partial`): navigate to Uniqueize, pre-filled with the job's page files and `outputDir` = the job folder.
- **HIS-6 Delete**:
  - delete the records;
  - when `deleteFiles` is set, move the output folders and files to the OS trash (`shell.trashItem`), never permanently deleting them;
  - running jobs cannot be deleted.
- **Acceptance criteria**:
  1. Search "example" finds scrape jobs of `https://example.com/x`.
  2. Retry on a fixture whose asset recovers turns the job `succeeded` and the HTML points to the local file.
  3. Delete with files moves them to the trash.

---

### PRE — Presets

- CRUD on named option sets per type (`scrape`, `uniqueize`). One default per type, applied when the form opens.
- "Save as preset…" in the form header captures the current options (not the URL, files or output folder).
- A unique name per type (case-insensitive), 1–60 characters.
- **Acceptance criteria**:
  1. A preset set as default pre-selects its options on the next visit.
  2. A duplicate name shows the inline error "A preset with this name already exists".

---

### SET — Settings

- Sections and schema as defined in the data model. Changes auto-save after 400 ms when valid.
- **Proxy test**: GET `https://example.com/` through the configured proxy with a 10 s timeout. Show "Connected · 320 ms" or the error message.
- **Export and import**:
  - export writes JSON `{schemaVersion, settings (without secrets), filters (custom rules + disabled built-ins), presets}`;
  - import validates, previews the counts, and on confirmation merges: same-name presets are replaced, rules deduplicated by `(list, value)`.
- **Theme**: `system` follows `nativeTheme`; the switch is immediate.
- **Acceptance criteria**:
  1. A port outside 1–65535 shows an inline error and is not saved.
  2. The password is never present in the `settings.get` result.
  3. Export followed by import on a clean profile reproduces the presets and filters.

---

### FLT-EDIT — Filter lists editor

- Three lists. Built-in rules can be disabled but not deleted or edited. Custom rules can be added, edited and deleted.
- Element selectors are validated by trying them on an empty document in the renderer (with `document.querySelector`) and again in main through the engine's selector engine. On error: "Not a valid CSS selector".
- *Reset to defaults*, after confirmation, deletes the custom rules and re-enables the built-ins.
- The rules used by a job are snapshotted into the job's `options_json`, so history stays explainable.
- **Acceptance criteria**:
  1. A new custom inline keyword `myTracker(` removes a fixture inline script containing `MYTRACKER(`.
  2. Disabling `meta[name=description]` keeps the description meta in the next capture.

---

### PRV — Preview

- Opens the preview window for a page output with network access blocked: every http(s) and ws(s) request is cancelled and counted.
- Shows the "Remote requests blocked: N" list.
- Also offers "Open in default browser" (`shell.openPath` on the HTML file).
- **Acceptance criteria**:
  1. The fixture with one remote-only asset (failed download) shows N = 1, listing that URL.
  2. The preview cannot navigate away from `file://` pages inside the output folder.

---

### ONB, CMD, OBS, REL, ED

- **ONB-1 First-run notice**: shown once (responsible use, default output folder, theme). It blocks navigation until acknowledged.
- **CMD-1 Command palette** (Ctrl/Cmd+K), with these entries:
  - New capture;
  - New interactive capture;
  - Uniqueize files;
  - History;
  - Settings sections;
  - the last 10 jobs (open);
  - Open last output folder;
  - Toggle theme;
  - Check for updates.

  The palette shows fuzzy matches and each entry's shortcut.
- **OBS-1 Logging**:
  - electron-log files in `<userData>/logs/`, rotating at 5 MB × 5;
  - the "Open logs folder" action;
  - debug logging toggle;
  - the proxy password and auth tokens are redacted in every log line (a redaction filter replaces known secret values with `***`).
- **REL-1 CI**: on push and PR — install, lint, typecheck, unit and integration tests, and a build smoke test on Windows, macOS and Linux.
- **REL-2 Release**: on a `v*` tag, electron-builder publishes:
  - Windows NSIS (per-user, x64 + arm64);
  - macOS dmg + zip (x64 + arm64);
  - Linux deb + AppImage (x64)

  to GitHub Releases, as a draft.
- **REL-3 Signing**:
  - Windows Authenticode (certificate from CI secrets);
  - macOS Developer ID signing, hardened runtime and notarisation (Apple credentials from CI secrets).

  An unsigned build is allowed only for local development.
- **REL-4 Auto-update**:
  - electron-updater checks at start-up and every 6 h;
  - downloads in the background;
  - shows a sidebar dot and the toast "Update ready — Restart to install".
- **ED-1 Editions**: `APP_EDITION=uniqueizer` builds "Uniqueizer":
  - no Capture route, scrape channels, capture window, preview or filters section;
  - its own app ID, product name and icon;
  - the History and Settings sections relevant to uniqueize only.

  The `jobs.createScrape` handler is not registered and returns `UNSUPPORTED` if it is ever called.
- **Acceptance criteria**:
  1. The Uniqueizer edition bundle contains no capture-window code: assert that a marker string is absent from the bundle.
  2. A tagged build produces signed artifacts on each platform (verified in the release checklist).

### Reference data (verbatim seed data and constants)

#### R3. Default filter lists (verbatim seed data)

Seed these with `builtin=1, enabled=1`. Matching is case-insensitive in the new product. Duplicates in the original lists (`_paq.push(`, `bat.bing.com`) are seeded once.

##### R3.1 `element_selector` (remove matching elements)
```
meta[name=robots]
meta[name=author]
meta[name=generator]
meta[name=application-name]
meta[name=keywords]
meta[name=description]
meta[name=url]
meta[http-equiv=refresh]
meta[property=article:publisher]
meta[property^=og:]
meta[name^=twitter:]
meta[property^=fb:]
meta[name^=msapplication-]
link[rel=canonical]
link[rel=shortlink]
link[rel=publisher]
link[rel=author]
link[rel=alternate]
link[rel=manifest]
link[rel=help]
link[rel=license]
link[rel=prefetch]
link[rel=dns-prefetch]
link[rel=preconnect]
link[rel=amphtml]
script[type=application/ld+json]
```
*Implementation note*: CSS selectors with `:` in attribute values must be quoted for spec-compliant engines. Seed them as `meta[property="article:publisher"]`, `meta[property^="og:"]`, `meta[name^="twitter:"]`, `meta[property^="fb:"]`, `script[type="application/ld+json"]`, and quote all values uniformly (`meta[name="robots"]`, …). The behaviour is unchanged.

##### R3.2 `src_keyword` (remove `script[src]` / `iframe[src]` whose src contains it)
```
www.google-analytics.com
connect.facebook.net
mc.yandex.ru
bat.bing.com
googletagmanager.com
cdn.mxpnl.com
snap.licdn.com
www.mixpanel.com
js.hs-scripts.com
www.hotjar.com
analytics.twitter.com
platform.twitter.com
www.pinterest.com
www.optimizely.com
www.adroll.com
s.analytics.yahoo.com
cdn.segment.com
js.zarget.com
securepubads.g.doubleclick.net
connectid.analytics.yahoo.com
ad.doubleclick.net
www.addthis.com
pagead2.googlesyndication.com
cdn.dynatrace.com
www.impactradius.com
px.ads.linkedin.com
secure-ds.serving-sys.com
www.facebook.com
static.chartbeat.com
static.klaviyo.com
js.intercomcdn.com
static.hotjar.com
ajax.googleapis.com
```
*Product note*: `ajax.googleapis.com` hosts jQuery and other libraries, not only trackers. Removing it can break pages. It stays in the defaults for parity, and its seed `note` is "Hosts common JS libraries (e.g. jQuery); disable if pages break". **[Open question: keep it enabled by default?]**

##### R3.3 `inline_keyword` (remove inline `<script>` whose text contains it)
```
gtag('config'
gtag('event'
gtag('set'
gtag('js'
www.google-analytics.com
fbq('track'
fbq('init'
window.FB
mixpanel.init(
mixpanel.track(
mixpanel.push(
_hj.pushState
_hj('trigger')
_hj('identify')
_paq.push(
plausible(
gtm.push(
fbPixel.push(
_gaq.push(
window.adroll
window.addthis
_satellite.push(
var _cio
window._prum
analytics.linkedin.com
_linkedin_data_partner_id
trackEvent(
trackPageView(
trackAnalytics(
```
*Behaviour change*: in the old product, the five entries containing uppercase letters (`window.FB`, `fbPixel.push(`, `trackEvent(`, `trackPageView(`, `trackAnalytics(`) never matched because of a case bug. Case-insensitive matching activates them. This is intended.

#### R4. Configuration variables required

| Name | Where | Required | Purpose |
|---|---|---|---|
| `APP_EDITION` | build env | no (default `full`) | `full` or `uniqueizer` |
| `UPDATE_PROVIDER` / `UPDATE_OWNER` / `UPDATE_REPO` or `UPDATE_FEED_URL` | build env (electron-builder `publish`) | for releases | Auto-update source |
| `SENTRY_DSN` | build env | no | Opt-in crash reporting |
| `GH_TOKEN` | CI secret | for releases | Publish GitHub Releases |
| `CSC_LINK`, `CSC_KEY_PASSWORD` (per platform), `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD` | CI secrets | for signed releases | Code signing |
| `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` (or `APPLE_API_KEY`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`) | CI secrets | for macOS releases | Notarisation |
| Runtime env vars | — | none | — |

**Default User-Agent** (setting `network.userAgent`):
```
Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/<CHROME_MAJOR>.0.0.0 Safari/537.36
```
`<CHROME_MAJOR>` is the major of `process.versions.chrome` of the bundled Electron. It is computed at first run, and "Reset to default" recomputes it.

The old default, `Mozilla/5.0 (Windows NT 10.0; WOW64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.5756.197 Safari/537.36`, was outdated and is not reused.

#### R5. Installation continuity
- **Windows**: the old app is installed per-user by Inno Setup under AppId `{448ED10E-A3E9-40E4-88EF-7CFE98BE68E7}`. The new NSIS installer uses a new app ID (e.g. `com.scrapper.desktop`), so both can coexist.
  - Recommended: the new NSIS installer runs a custom `preInit` macro that detects the old Inno uninstall key (`HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\{448ED10E-A3E9-40E4-88EF-7CFE98BE68E7}_is1`). If found, it offers to run the old uninstaller silently.
- **macOS**: the old bundle ID `com.timonpx.scrapper` differs from the new one. Users delete the old app manually. Release notes say so.
- **Linux**: the old `.deb` package is named `scrapper`. If the new package keeps the name `scrapper`, apt upgrades it in place (the version must be higher than 1.4.3, for example 2.0.0). This is the recommended approach.
- **Versioning**: the new product starts at **2.0.0**, with the single source of truth in `apps/desktop/package.json`.


---

## PART 8 — Data model and IPC API

The "API" is the typed IPC contract between the renderer and the main process, plus the message protocol between main and the engine host.
There is no HTTP server.

---

### 1. Database

- **Engine**: SQLite 3 file `<userData>/scrapper.db`, opened by main only.
- **Pragmas**: `journal_mode=WAL`, `foreign_keys=ON`, `busy_timeout=5000`.
- **ORM**: Drizzle with drizzle-kit migrations. Migrations are bundled with the app and run at start-up inside a transaction. If a migration fails, the app shows a blocking error screen with *Open logs* and *Reset database (backup first)*.
- **Ownership**: all rows belong to the single local operator. There is no row-level permission model.
- **Time**: all timestamps are integer milliseconds since the epoch, UTC.
- **IDs**: ULID text strings.

#### 1.1 DDL (normative; express it in Drizzle)

```sql
CREATE TABLE jobs (
  id              TEXT PRIMARY KEY,                       -- ULID
  type            TEXT NOT NULL CHECK (type IN ('scrape','uniqueize')),
  mode            TEXT CHECK (mode IN ('static','interactive')),        -- scrape only
  status          TEXT NOT NULL CHECK (status IN ('queued','awaiting_capture','running','succeeded','partial','failed','cancelled')),
  title           TEXT NOT NULL,          -- scrape: final host (or input URL host); uniqueize: "3 files" / first file name
  input_json      TEXT NOT NULL,          -- validated ScrapeInput | UniqueizeInput (secrets never stored)
  options_json    TEXT NOT NULL,          -- resolved options actually used
  output_dir      TEXT,                   -- scrape: created job folder; uniqueize: target folder
  summary_json    TEXT,                   -- JobSummary (see contracts)
  error_code      TEXT,
  error_message   TEXT,
  parent_job_id   TEXT REFERENCES jobs(id) ON DELETE SET NULL,   -- re-run / "uniqueize output" lineage
  preset_id       TEXT REFERENCES presets(id) ON DELETE SET NULL,
  created_at      INTEGER NOT NULL,
  started_at      INTEGER,
  finished_at     INTEGER
);
CREATE INDEX idx_jobs_created   ON jobs(created_at DESC);
CREATE INDEX idx_jobs_type_stat ON jobs(type, status);

CREATE TABLE job_outputs (            -- files produced by the job
  id          TEXT PRIMARY KEY,
  job_id      TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('page','uniqueized')),
  ordinal     INTEGER NOT NULL,         -- page index (0 = index.html) or file order
  path        TEXT NOT NULL,            -- absolute path
  source      TEXT NOT NULL,            -- page URL at capture time, or input file path
  status      TEXT NOT NULL CHECK (status IN ('ok','failed','skipped')),
  bytes       INTEGER,
  http_status INTEGER,                  -- scrape pages
  error       TEXT,
  UNIQUE (job_id, kind, ordinal)
);

CREATE TABLE job_assets (             -- scrape only
  id            TEXT PRIMARY KEY,
  job_id        TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  url           TEXT NOT NULL,          -- absolute URL without fragment
  type          TEXT NOT NULL CHECK (type IN ('stylesheet','script','image','font','video','audio','asset')),
  local_path    TEXT,                   -- relative to output_dir, e.g. "assets/logo.png"
  status        TEXT NOT NULL CHECK (status IN ('pending','downloaded','failed','skipped')),
  http_status   INTEGER,
  bytes         INTEGER,
  content_type  TEXT,
  error         TEXT,
  attempts      INTEGER NOT NULL DEFAULT 0,
  referenced_by TEXT NOT NULL,          -- JSON array of page ordinals and/or stylesheet urls
  UNIQUE (job_id, url)
);
CREATE INDEX idx_assets_job_status ON job_assets(job_id, status);

CREATE TABLE job_logs (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id   TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  ts       INTEGER NOT NULL,
  level    TEXT NOT NULL CHECK (level IN ('debug','info','warn','error')),
  message  TEXT NOT NULL
);
CREATE INDEX idx_logs_job ON job_logs(job_id, id);

CREATE TABLE presets (
  id          TEXT PRIMARY KEY,
  type        TEXT NOT NULL CHECK (type IN ('scrape','uniqueize')),
  name        TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  options_json TEXT NOT NULL,
  is_default  INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0,1)),
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  UNIQUE (type, name)
);
-- At most one default per type: enforced in the service inside a transaction.

CREATE TABLE filter_rules (
  id         TEXT PRIMARY KEY,
  list       TEXT NOT NULL CHECK (list IN ('element_selector','src_keyword','inline_keyword')),
  value      TEXT NOT NULL CHECK (length(value) BETWEEN 1 AND 500),
  enabled    INTEGER NOT NULL DEFAULT 1,
  builtin    INTEGER NOT NULL DEFAULT 0,   -- seeded from defaults; can be disabled, not deleted
  note       TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (list, value)
);

CREATE TABLE settings (
  key        TEXT PRIMARY KEY,           -- e.g. 'general', 'network', 'scrape', 'uniqueize', 'experimental', 'ui'
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
```

#### 1.2 Lifecycle and retention
- **Jobs**: created on submit and updated by the job service. Deleting a job deletes only its database records. Output files are deleted only when the user ticks "Also delete output files" in the confirmation dialog.
- **Logs**: capped at 2,000 lines per job, oldest dropped. Debug lines are not persisted unless `ui.debugLogging=true`.
- **History retention**: setting `general.historyLimit`, default 500 jobs. Older finished jobs are pruned at start-up; files are not touched.
- **Seeding**: on the first run, and on migrations adding new defaults, `filter_rules` is seeded with the default lists (`builtin=1`). "Reset to defaults" re-enables all built-in rules and deletes custom ones after confirmation.
- **Validation**: every `*_json` column is validated with its Zod schema on write and parsed on read. Invalid stored JSON is logged and replaced with the default.

#### 1.3 Settings schema (Zod; defaults shown)

```ts
general: {
  defaultOutputDir: string            // default: <Documents>/Scrapper
  afterJob: 'notify' | 'openFolder' | 'nothing'   // default 'notify'
  historyLimit: number                // 50..5000, default 500
  maxConcurrentJobs: number           // 1..4, default 2
  theme: 'system' | 'light' | 'dark'  // default 'system'
  confirmResponsibleUse: boolean      // first-run notice acknowledged, default false
}
network: {
  userAgent: string                   // default: current Chrome-on-Windows UA string (see PART 7, Reference data R4)
  timeoutMs: number                   // per request, 5000..120000, default 30000
  connectTimeoutMs: number            // 1000..60000, default 10000
  retries: number                     // 0..5, default 2
  maxConcurrentDownloads: number      // 1..32, default 8
  maxPerHost: number                  // 1..16, default 4
  maxDocumentBytes: number            // default 50 MiB (HTML or CSS)
  maxAssetBytes: number               // default 200 MiB
  sendReferer: boolean                // default true
  proxy: { enabled: boolean, protocol: 'http'|'https'|'socks5', host: string, port: number,
           username?: string, passwordEnc?: string /* safeStorage, main-only */ }
}
scrape: {
  defaultMode: 'static' | 'interactive'   // default 'static'
  stripTrackers: boolean                  // default true (original: always on)
  replaceLinks: boolean                   // default false
  linkPlaceholder: string                 // default '{offer}', 1..200 chars
  computedStyles: boolean                 // default false (interactive only)
  folderNameTemplate: 'host_timestamp'    // fixed in v1 (see SCR-OUT-1)
}
uniqueize: {
  transforms: { ogMeta, dataAttr, imgAlt, cacheBust, colorJitter, classSalt, hiddenDivs, consoleMarker: boolean /* default true */,
                replaceLinks: boolean /* default false */, homoglyphs: boolean /* default false */, textRewrite: boolean /* default false */ }
  linkPlaceholder: string             // default '{offer}'
  outputDirMode: 'sameAsFirstInput' | 'fixed'   // default 'sameAsFirstInput' (original behaviour)
  fixedOutputDir?: string
  onCollision: 'overwrite' | 'suffix'           // default 'overwrite' (original); duplicates within a batch always get a suffix
}
experimental: {
  textRewrite: { enabled: boolean /* default false */, endpoint: string /* https URL, required when enabled */,
                 lang: string /* default 'en' */, timeoutMs: number /* default 120000 */,
                 authHeaderName?: string, authTokenEnc?: string }
}
ui: { sidebarCollapsed: boolean, debugLogging: boolean, windowBounds?: {x,y,width,height,maximized} }
```

### 2. IPC API

#### 2.1 Conventions
- Transport: `window.api.invoke<C extends Channel>(channel, input): Promise<Result<Output<C>>>`.
- Auth: none, single local user. **Sender check**: main rejects calls whose `senderFrame.url` is not the app's own renderer origin. Capture-toolbar channels accept only the capture toolbar's `webContents`.
- Validation: the input is parsed with the channel's Zod schema. A failure returns `VALIDATION_ERROR` with `details.issues` (path and message per issue).
- Events: `window.api.on(eventName, handler) → unsubscribe`.

#### 2.2 Shared types (abridged; full definitions go in `packages/contracts`)

```ts
type JobStatus = 'queued'|'awaiting_capture'|'running'|'succeeded'|'partial'|'failed'|'cancelled'
type Stage = 'queued'|'capturing'|'fetching'|'discovering'|'downloading'|'rewriting'|'saving'|'done'

ScrapeInput   = { url: string; mode: 'static'|'interactive'; outputDir: string;
                  options: { stripTrackers: boolean; replaceLinks: boolean; linkPlaceholder: string;
                             computedStyles: boolean /* only valid when mode = interactive */ };
                  presetId?: string; parentJobId?: string }
UniqueizeInput= { files: string[] /* 1..500 absolute paths, unique */; outputDir: string;
                  options: { transforms: TransformFlags; linkPlaceholder: string; onCollision: 'overwrite'|'suffix' };
                  presetId?: string; parentJobId?: string }
JobSummary    = { pages?: number; pagesFailed?: number; httpStatus?: number; finalUrl?: string;
                  assetsTotal?: number; assetsDownloaded?: number; assetsFailed?: number; assetsSkipped?: number; bytes?: number;
                  files?: number; filesFailed?: number; durationMs: number; warnings: string[] }
JobDTO        = { id; type; mode?; status; title; input; options; outputDir?; summary?; error?: {code,message};
                  parentJobId?; createdAt; startedAt?; finishedAt? }
```

#### 2.3 Channels

| Channel | Purpose | Input | Output | Errors |
|---|---|---|---|---|
| `app.getInfo` | Version, edition, platform, paths | — | `{version, edition, platform, arch, userDataDir, logsDir}` | — |
| `app.openPath` | Open a folder or file in the OS file manager or default app | `{path}` | `void` | `PERMISSION_DENIED` (path not allowed), `NOT_FOUND`, `FS_ERROR` |
| `app.showItemInFolder` | Reveal a file | `{path}` | `void` | same |
| `app.openExternal` | Open an http(s) URL in the system browser | `{url}` | `void` | `VALIDATION_ERROR` |
| `dialog.pickDirectory` | Native folder chooser | `{title?, defaultPath?}` | `{path} \| null` | — |
| `dialog.pickHtmlFiles` | Native multi-file chooser, filter `*.html, *.htm, *.php` | `{defaultPath?}` | `{paths: string[]}` | — |
| `validate.url` | Normalise and validate a URL | `{url}` | `{normalized, host}` | `VALIDATION_ERROR` (message per SCR-IN-1) |
| `validate.directory` | Check that a folder exists and is writable | `{path}` | `{exists, writable}` | — |
| `validate.htmlFiles` | Per-file checks | `{paths}` | `{results: [{path, ok, size?, error?}]}` | — |
| `settings.get` | All settings (secrets replaced by `has*` flags) | — | `Settings` | — |
| `settings.update` | Deep-partial update of one section | `{section, patch}` | `Settings` | `VALIDATION_ERROR` |
| `settings.setSecret` | Store an encrypted secret | `{key:'proxyPassword'\|'textRewriteToken', value: string \| null}` | `void` | `UNSUPPORTED` (safeStorage unavailable) |
| `settings.reset` | Reset a section to defaults | `{section}` | `Settings` | — |
| `settings.export` / `settings.import` | JSON file through a save or open dialog (secrets excluded) | `{}` / `{}` | `{path} \| null` | `VALIDATION_ERROR` |
| `filters.list` | List rules | `{list?}` | `FilterRule[]` | — |
| `filters.create` | Add a custom rule | `{list, value, note?}` | `FilterRule` | `CONFLICT` (duplicate), `VALIDATION_ERROR` (invalid CSS selector for `element_selector`) |
| `filters.update` | Enable, disable or edit | `{id, value?, enabled?, note?}` | `FilterRule` | `NOT_FOUND`, `CONFLICT`, `VALIDATION_ERROR`; `PERMISSION_DENIED` when editing the value of a built-in rule |
| `filters.delete` | Delete a custom rule | `{id}` | `void` | `NOT_FOUND`, `PERMISSION_DENIED` (built-in) |
| `filters.resetDefaults` | Restore defaults | `{list?}` | `FilterRule[]` | — |
| `presets.list` | List presets | `{type}` | `Preset[]` | — |
| `presets.create` | Create a preset | `{type, name, options, isDefault?}` | `Preset` | `CONFLICT`, `VALIDATION_ERROR` |
| `presets.update` | Update a preset | `{id, name?, options?, isDefault?}` | `Preset` | `NOT_FOUND`, `CONFLICT` |
| `presets.delete` | Delete a preset | `{id}` | `void` | `NOT_FOUND` |
| `jobs.createScrape` | Create and enqueue a scrape (opens the capture window when interactive) | `ScrapeInput` | `{job: JobDTO}` | `VALIDATION_ERROR`, `FS_ERROR` (output not writable), `UNSUPPORTED` (edition) |
| `jobs.createUniqueize` | Create and enqueue a uniqueize job | `UniqueizeInput` | `{job: JobDTO}` | `VALIDATION_ERROR`, `FS_ERROR` |
| `jobs.cancel` | Cancel a queued, awaiting or running job | `{id}` | `{job}` | `NOT_FOUND`, `CONFLICT` (already finished) |
| `jobs.get` | Get one job | `{id}` | `{job, outputs: JobOutput[]}` | `NOT_FOUND` |
| `jobs.list` | Paginated history | `{type?, status?[], q?, from?, to?, cursor?, limit≤100}` | `{items: JobDTO[], nextCursor?}` | — |
| `jobs.assets` | Assets of a scrape job | `{id, status?, type?, q?, cursor?, limit≤500}` | `{items: JobAsset[], nextCursor?, counts}` | `NOT_FOUND` |
| `jobs.logs` | Log lines | `{id, afterId?, limit≤1000}` | `{items: JobLog[]}` | `NOT_FOUND` |
| `jobs.retryFailedAssets` | Re-download failed assets of a finished scrape and rewrite the references | `{id}` | `{job}` (new status) | `NOT_FOUND`, `CONFLICT` (running, or output folder missing) |
| `jobs.rerun` | Run again with the same input and options (new job, `parentJobId` set) | `{id}` | `{job}` | `NOT_FOUND` |
| `jobs.uniqueizeOutput` | Prefill data for uniqueizing a scrape result | `{id}` | `{files: string[], outputDir}` | `NOT_FOUND`, `CONFLICT` (not a successful scrape) |
| `jobs.delete` | Delete records, optionally the files | `{ids: string[], deleteFiles: boolean}` | `{deleted: number}` | `CONFLICT` (running jobs are skipped and reported) |
| `preview.open` | Open the sandboxed offline preview of a page | `{jobId, ordinal}` | `void` | `NOT_FOUND` |
| `updates.check` / `updates.install` | Auto-update | — | `{available, version?}` / `void` | `NETWORK_ERROR` |

**Capture toolbar channels**, accepted only from the capture toolbar `webContents`:

| Channel | Input | Output |
|---|---|---|
| `capture.navigate` | `{url}` | `void` |
| `capture.back` / `capture.forward` / `capture.reload` / `capture.stop` | — | `void` |
| `capture.snapshot` | — | `{snapshot: {index, url, title, thumbnailDataUrl, duplicateOf?}}` |
| `capture.removeSnapshot` | `{index}` | `{snapshots}` |
| `capture.finish` | — | `void` (closes the window and starts processing) |
| `capture.discard` | — | `void` (closes the window and cancels the job) |
| `capture.getState` | — | `CaptureState` |

#### 2.4 Events (main → renderer)

| Event | Payload | Rate |
|---|---|---|
| `job.updated` | `JobDTO` (status or summary change) | on change |
| `job.progress` | `{jobId, stage, ratio: 0..1, counters: {assetsDone, assetsTotal, assetsFailed, filesDone, filesTotal}, message?}` | ≤ 10/s per job |
| `job.log` | `{jobId, id, ts, level, message}` | batched ≤ 4/s |
| `capture.state` (to the toolbar and the main window) | `{jobId, url, title, canGoBack, canGoForward, loading, snapshots: [{index,url,title,thumbnailDataUrl}], status: 'loading'|'ready'|'captured'|'changed'}` | on change |
| `updates.state` | `{status: 'idle'|'checking'|'available'|'downloading'|'ready'|'error', version?, progress?}` | on change |
| `settings.changed` | `Settings` | on change |

#### 2.5 Example

```jsonc
// invoke('jobs.createScrape', …)
{ "url": "example.com/landing", "mode": "static", "outputDir": "C:\\Users\\me\\Documents\\Scrapper",
  "options": { "stripTrackers": true, "replaceLinks": true, "linkPlaceholder": "{offer}", "computedStyles": false } }
// → { "ok": true, "data": { "job": { "id": "01J…", "type": "scrape", "mode": "static", "status": "queued",
//        "title": "example.com", "input": { "url": "https://example.com/landing", … }, "createdAt": 1766300000000 } } }
// invalid:
// → { "ok": false, "error": { "code": "VALIDATION_ERROR", "message": "Enter a web address that starts with http:// or https://",
//        "details": { "issues": [ { "path": ["url"], "message": "Unsupported scheme 'ftp'" } ] } } }
```

### 3. Main ↔ Engine host protocol

```ts
// main → host
{ kind: 'run', jobId, job: { type:'scrape', documents: DocInput[] | null /* null = static fetch */, input: ScrapeInput,
                             settings: EngineSettings, filters: {elementSelectors: string[], srcKeywords: string[], inlineKeywords: string[]} } }
{ kind: 'run', jobId, job: { type:'uniqueize', input: UniqueizeInput, settings: EngineSettings } }
{ kind: 'retry', jobId, job: { type:'scrape-retry', outputDir, assets: JobAsset[] /* failed */, pages: {ordinal, path}[], settings } }
{ kind: 'cancel', jobId }
// DocInput (interactive snapshots)
{ ordinal, html, url /* location.href at capture */, styles?: string, unreadableStylesheets?: string[] }
// EngineSettings = network settings with the decrypted proxy password (never logged), plus maxDocumentBytes etc.

// host → main
{ kind: 'event', jobId, event: { type:'progress', stage, ratio, counters } }
{ kind: 'event', jobId, event: { type:'log', level, message } }
{ kind: 'event', jobId, event: { type:'asset', asset: JobAssetUpsert } }        // batched in arrays of ≤ 200
{ kind: 'event', jobId, event: { type:'output', output: JobOutputUpsert } }
{ kind: 'result', jobId, status: 'succeeded'|'partial'|'failed'|'cancelled', summary: JobSummary, error?: AppError }
```

### 4. External HTTP contract: text-rewrite provider (optional, preserved from the original)

| Item | Value |
|---|---|
| Method / URL | `POST {experimental.textRewrite.endpoint}` (https required; http allowed only for `localhost`) |
| Headers | `Content-Type: application/json`; optional `{authHeaderName}: {token}` |
| Request body | `{"html":[{"key":"0","value":"First text"},{"key":"1","value":"Second"}],"lang":"en"}` (keys are the string indices of non-blank text nodes in document order) |
| Response 2xx body | same shape; `html.length` must equal the request length; entries matched by `key` |
| Timeout | `timeoutMs` (default 120 s) |
| Failure behaviour | Any non-2xx, timeout, parse error or length mismatch: keep all original texts and add the warning "Text rewrite skipped: <reason>". The file still succeeds. Per entry: a missing key or a non-string value keeps the original text. |
| Batching | ≤ 2,000 entries and ≤ 1 MB per request; split into sequential requests otherwise |

---

## PART 9 — UI/UX design system and screen specifications

The quality bar is the calm density of Linear, Raycast and Vercel. These products are quality references, not templates.
The interface is a **tool**: compact, keyboard-first and quiet, with colour reserved for status and the single primary action.

---

### 1. Design principles
1. **One primary action per screen.** "Start capture" or "Uniqueize N files". Everything else is secondary or ghost.
2. **Progress you can trust.** Always show the stage, counts and what failed. Never show a bare spinner for anything longer than 1 s.
3. **Non-blocking feedback.** Use toasts with actions and inline panels. Modal dialogs are only for destructive confirmation and blocking errors.
4. **Keyboard first.** Every action is reachable by keyboard. Common actions have shortcuts. Ctrl/Cmd+K opens a command palette.
5. **Show the files.** Paths are always visible in monospace, can be copied, and are one click from the file manager.
6. **Honest defaults.** Defaults reproduce the original behaviour. Risky options explain their trade-offs inline.

### 2. Visual identity
- **Character**: graphite neutrals with a single indigo "ink" accent. The accent evolves the original navy `#23233C`.
- **Logo**: keep the existing app icon artwork for continuity. In the UI it appears at 20 px in the sidebar header only.
- **No decorative gradients, no illustrations in working screens.** Empty states use a 32 px line icon and short copy.

### 3. Design tokens

Tokens are defined as CSS variables in `styles/tokens.css` and mapped into Tailwind theme names (`bg-surface`, `text-muted`, …).
The dark theme applies through `[data-theme="dark"]` or the system preference when the theme setting is `system`.

#### 3.1 Colour

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#F7F7F9` | `#0C0C10` | window background |
| `--surface` | `#FFFFFF` | `#14141A` | cards, panels, inputs |
| `--surface-2` | `#F1F1F4` | `#1B1B23` | sidebar, table header, hover fill |
| `--surface-3` | `#E8E8ED` | `#24242E` | pressed fill, selected row |
| `--border` | `#E3E3E9` | `#2A2A35` | hairlines |
| `--border-strong` | `#CFCFD8` | `#3A3A48` | input borders, focusable outlines at rest |
| `--text` | `#16161D` | `#EDEDF2` | primary text |
| `--text-muted` | `#5B5B6B` | `#A3A3B4` | secondary text (≥ 4.5:1 on surface) |
| `--text-subtle` | `#83839A` | `#767688` | placeholders and meta. Large text or non-essential text only. |
| `--accent` | `#4A4ED6` | `#8487F5` | primary buttons, links, focus ring, progress |
| `--accent-hover` | `#3E42C2` | `#9699F7` | |
| `--accent-pressed` | `#3437A8` | `#7377EE` | |
| `--accent-soft` | `#ECECFD` | `#23244A` | selected nav item, soft badges |
| `--on-accent` | `#FFFFFF` | `#0C0C10` | text on accent |
| `--success` / `--success-soft` | `#1E8E4E` / `#E6F5EC` | `#4CC27F` / `#12301F` | succeeded |
| `--warning` / `--warning-soft` | `#A86410` / `#FBF1E2` | `#E0A54A` / `#33240E` | partial, warnings |
| `--danger` / `--danger-soft` | `#CF2E2E` / `#FCEBEB` | `#F06A6A` / `#3A1515` | failed, destructive |
| `--info` / `--info-soft` | `#2F6FDE` / `#E9F0FD` | `#6E9EF5` / `#14254A` | running, informational |
| `--focus-ring` | `0 0 0 2px var(--bg), 0 0 0 4px var(--accent)` | same | all focusable elements |

Every text/background pair used must meet WCAG 2.2 AA. Verify with an automated contrast test over the token pairs.

#### 3.2 Typography
- **UI font**: **Inter** (variable, bundled locally through `@fontsource-variable/inter`), with `font-feature-settings: "cv11", "ss01"` and tabular numbers (`tnum`) in counters and tables.
- **Mono**: **JetBrains Mono** (bundled), used for URLs, paths, selectors and logs. The original FXML already referenced it.

| Role | Size / line height | Weight | Use |
|---|---|---|---|
| `display` | 24 / 32 | 600 | screen title |
| `title` | 16 / 24 | 600 | section and card title |
| `body` | 14 / 20 | 400 | default |
| `body-strong` | 14 / 20 | 500 | labels, table primary |
| `small` | 13 / 18 | 400 | helper text, table secondary |
| `caption` | 12 / 16 | 500 | badges, meta; uppercase allowed only for overlines with +0.02em tracking |
| `mono` | 13 / 20 | 400 | paths, URLs, logs |

#### 3.3 Spacing, grid, layout
- **Base unit** 4 px. Scale: 0, 2, 4, 6, 8, 12, 16, 20, 24, 32, 40, 48, 64.
- **Content max width** 960 px for forms (Capture, Uniqueize, Settings). Tables and detail views are fluid.
- **Page padding**: 32 px horizontal and 24 px top at width ≥ 1100 px; 20 px / 16 px below that.
- **Grid**: a 12-column fluid grid with 24 px gutters inside the content area. Form layouts use 1 column, or 2 columns for paired fields at ≥ 1100 px.

#### 3.4 Radius, borders, elevation

| Token | Value | Use |
|---|---|---|
| `--radius-sm` | 6 px | badges, checkboxes, kbd |
| `--radius-md` | 8 px | buttons, inputs, menu items |
| `--radius-lg` | 12 px | cards, dialogs, drop zone |
| `--radius-full` | 999 px | pills, progress track |
| `--shadow-1` | `0 1px 2px rgb(16 16 24 / .06)` | cards at rest (light only; dark uses a border) |
| `--shadow-2` | `0 8px 24px rgb(16 16 24 / .12), 0 2px 6px rgb(16 16 24 / .06)` | popovers, menus, toasts |
| `--shadow-3` | `0 24px 64px rgb(16 16 24 / .22)` | dialogs, command palette |

Borders are 1 px `--border`. Do not stack a border and a shadow on the same element, except on dialogs.

#### 3.5 Iconography
- lucide-react, 16 px in dense UI and 20 px in navigation, stroke 1.75, colour `currentColor`.
- Icons always pair with a label, except icon buttons, which require a tooltip and an `aria-label`.
- Mapping:

  | Concept | Icon |
  |---|---|
  | Capture | `Globe` |
  | Interactive | `MousePointerClick` |
  | Uniqueize | `Shuffle` |
  | History | `History` |
  | Settings | `Settings` |
  | Folder | `FolderOpen` |
  | Preview | `Eye` |
  | Cancel | `Square` |
  | Retry | `RotateCcw` |
  | Success | `CircleCheck` |
  | Partial | `CircleAlert` |
  | Failed | `CircleX` |
  | Running | `Loader2` (spinning) |
  | Queued | `Clock` |

#### 3.6 Motion
- **Durations**: 120 ms (hover, press), 180 ms (popover, tooltip), 240 ms (dialog, drawer, route content), 400 ms (progress interpolation).
- **Easing**: `cubic-bezier(0.2, 0, 0, 1)` to enter; `cubic-bezier(0.4, 0, 1, 1)` to exit. Use a spring only for list reordering and toasts (stiffness 400, damping 32).
- **Patterns**:
  - fade with a 4 px rise for popovers and menus;
  - 0.98 → 1 scale with fade for dialogs;
  - slide from the right for drawers;
  - cross-fade for route changes, with no slide;
  - progress bars animate width smoothly and never jump backwards.
- `prefers-reduced-motion: reduce` disables transforms and spin, and keeps opacity changes of 120 ms or less.

### 4. Component specifications

Every interactive component has these states: **default, hover, focus-visible** (`--focus-ring`), **active/pressed, disabled** (40 % opacity, `cursor: not-allowed`, no hover change), and where relevant **loading, success, error**.

| Component | Spec |
|---|---|
| **Button** | Variants: `primary` (accent fill), `secondary` (surface fill + border-strong), `ghost` (transparent, hover surface-2), `danger` (danger fill), `link`. Sizes: sm 28 px / md 32 px / lg 40 px high; horizontal padding 10/12/16. Loading replaces the leading icon with a 14 px spinner, keeps the label and width, and sets `aria-busy`. A success flash (optional, after copy actions) swaps the icon to a check for 1.2 s. Primary buttons may show a shortcut `Kbd` on the right. |
| **Icon button** | 28 or 32 px square, ghost by default, tooltip required. |
| **Input / Textarea** | 32 px (md) or 40 px (lg, used for the URL field). Surface background, border-strong. Hover shows a border in text-subtle. Focus shows the accent border plus the ring. Error shows a danger border with the message below in `small` danger text and an `aria-describedby` link. Optional leading icon and trailing actions (clear, paste, browse). The mono variant is used for paths and URLs. |
| **Path field** | Mono input plus a `Browse` secondary button plus a reveal-in-folder ghost icon. It validates on blur (exists/writable) and shows inline status: a check or the error text. |
| **Select / Dropdown** | Radix Select. The trigger looks like an input. The menu uses shadow-2, radius-md, 4 px padding, 32 px items, and a check on the selected item. Keyboard: type-ahead, arrows, Enter, Esc. |
| **Segmented control** | Used for Static / Interactive and for the theme. 32 px tall, surface-2 track, and the selected segment is a surface chip with shadow-1 that animates position. |
| **Switch** | 32×18. Used for on/off settings and transform toggles in lists. Label on the left, description below in muted text. |
| **Checkbox** | 16 px, radius-sm. Used only in tables for multi-select. |
| **Tooltip** | 400 ms open delay, 0 close delay, 12 px text, max width 280, inverted colours (text on `--text` background). |
| **Card** | Surface, radius-lg, border (dark) or shadow-1 (light), 16 or 20 px padding, optional header row (title + actions). |
| **Table** | 36 px rows (compact) and a 32 px sticky header on surface-2. Hover fills the row with surface-2, selected rows use accent-soft. Columns sort through header buttons with `aria-sort`. Virtualised beyond 200 rows. Row click opens the detail; a checkbox column appears for bulk actions. Long cells get an ellipsis with a tooltip; paths are middle-truncated (`C:\Users\…\index.html`). |
| **Badge / Status pill** | 20 px tall, radius-full, caption text, soft background plus a coloured 6 px dot. Statuses: Queued (neutral), Awaiting capture (info), Running (info with an animated dot), Succeeded (success), Partial (warning), Failed (danger), Cancelled (neutral). |
| **Progress** | Linear 6 px bar, track surface-3, fill accent (danger when failed, warning when partial). Indeterminate mode is a moving 30 % segment. Always paired with a stage label and counts. **Stage stepper**: Fetch · Discover · Download · Rewrite · Save, with the done, active and pending states. |
| **Dialog** | Centred, max width 480 (confirm) or 640 (form), radius-lg, shadow-3, a 40 % black overlay with 4 px backdrop blur. Focus is trapped, Esc closes, and the initial focus goes to the least-destructive action. Destructive confirms name the object ("Delete 3 jobs?") and give the danger button an explicit verb. |
| **Drawer** | Right side, 480 px, used for preset editing and filter rule editing. |
| **Toast** (Sonner) | Bottom-right, max 3 visible, 16 px gap. Variants: success, warning, error, info. Up to two action buttons. Success toasts stay 6 s and error toasts until dismissed. Hovering pauses the timer. A polite `aria-live` region (assertive for errors). |
| **Empty state** | 32 px icon in a 56 px surface-2 circle, a title, one sentence, and one primary or secondary action. |
| **Skeleton** | Surface-2 blocks with a 1.2 s shimmer (shimmer disabled under reduced motion). Shown after 150 ms of loading to avoid flashes. |
| **Search field** | Leading `Search` icon, `/` focuses it from anywhere on screens that have one, Esc clears it, 200 ms debounce. |
| **Filters bar** | Chips for Type and Status (multi-select popover with checkboxes) and Date (Today, 7 days, 30 days, All), plus a "Clear" link when any filter is active. |
| **Pagination** | History and asset tables use infinite scroll with "Load more" fallback buttons (cursor-based). A count is shown in the header ("128 jobs"). |
| **Kbd** | Mono caption on a surface-2 background with a border and radius-sm. Platform-aware: ⌘ on macOS, Ctrl elsewhere. |
| **Command palette** | cmdk in a dialog, 640 px wide, 48 px input, groups (Actions, Recent jobs, Navigation, Settings), fuzzy search, arrow and Enter navigation, Esc to close. |
| **Drop zone** | Dashed border-strong 1.5 px, radius-lg, 160 px tall when empty and collapsing to a 56 px bar once files are listed. While dragging over the window, the whole Uniqueize screen shows an accent-tinted overlay with "Drop HTML files to add them". Invalid files are listed with reasons, not silently dropped. |
| **Log viewer** | Mono 12 px on a surface-2 panel with virtualised lines. Levels are coloured (warn = warning, error = danger). Auto-scroll is on while pinned to the bottom and pauses when the user scrolls up, with a "Jump to latest" chip. Includes a "Copy all" action. |

### 5. App shell

| Aspect | Spec |
|---|---|
| Window | Default 1200×780, minimum 900×600, no maximum. Bounds remembered. Native title bar on Windows and Linux. On macOS a hidden-inset title bar with traffic lights over the sidebar. |
| Layout | Left **sidebar** (232 px; collapses to a 56 px icon rail below 1100 px width or on toggle with Ctrl/Cmd+\\) and the **content** area. |
| Sidebar | Header: app icon, product name, and the edition badge ("Uniqueizer" edition only). Nav: **Capture** (Ctrl/Cmd+1), **Uniqueize** (Ctrl/Cmd+2), **History** (Ctrl/Cmd+3). A bottom group holds **Settings** (Ctrl/Cmd+,), an **Activity** indicator ("2 running" with a mini progress, opening a popover listing active jobs with cancel buttons), and the version plus an update dot. The active item uses an accent-soft background, accent text and a 2 px accent bar on the left. |
| Content header | Screen title (display) and an optional subtitle (muted) on the left; screen actions on the right. No 48 px decorative titles. |
| Global shortcuts | Ctrl/Cmd+K palette · Ctrl/Cmd+N new capture · Ctrl/Cmd+Shift+U new uniqueize · Ctrl/Cmd+O open last output folder · Ctrl/Cmd+, settings · `?` shortcut sheet |
| Notifications | An OS notification on job completion when the app window is not focused. Clicking it focuses the job detail. |

### 6. Screens

#### 6.1 Capture (Scrape) — route `/capture` (default route in the Full edition)
1. **Purpose**: start a static or interactive capture of a URL.
2. **User**: operator.
3. **Layout**: a single centred column (max 760 px):
   - header "Capture" with the subtitle "Save a web page with all its assets for offline use";
   - Card A, the request card;
   - Card B, options;
   - footer action row;
   - below the cards, a "Recent captures" list.
4. **Sections and components**:
   - **Card A (request)**:
     - Large mono URL input with placeholder `https://example.com/page` and trailing Paste and Clear buttons. Enter submits.
     - Below it, the segmented control **Static | Interactive** with a one-line helper per mode:
       - Static: "Download the page as the server sends it."
       - Interactive: "Open a browser window, click through the page, and capture each state."
     - **Save to**: path field, default from settings.
   - **Card B (options)**, a list of switches:
     - *Strip trackers and SEO meta* (on), with the helper "Removes analytics, ad and social scripts and non-functional meta tags. Manage the lists in Settings → Filters.";
     - *Replace links with placeholder* (off), with an inline mono input for the placeholder (default `{offer}`) revealed when on;
     - *Capture computed styles* (shown only when Interactive; off), with the helper "Inline every CSS rule the browser applied, including styles injected by scripts.";
     - a preset select in the card header ("Preset: Default ▾", with Save as preset… and Manage presets…).
   - **Footer**: primary **Start capture** (Kbd Ctrl/Cmd+Enter), or **Open capture browser** in Interactive mode.
   - **Recent captures**: the last 5 scrape jobs as compact rows: status pill, host, relative time, page and asset counts, and hover actions (Open folder, Preview, Details).
5. **Hierarchy**: URL → mode → destination → options → action.
6. **Interactions**:
   - URL validation on blur and submit. A host without a scheme is normalised and the normalised URL is shown in muted text ("Will capture https://example.com/page").
   - Submit creates the job and navigates to its **Job detail**. For Interactive, the capture window opens, and the main window shows the job detail in "Awaiting capture".
   - Pasting a URL while not focused in an input fills the URL field (global paste handler on this screen only).
7. **Data**: settings (defaults), presets, recent jobs.
8. **Loading**: the settings skeleton covers the card fields for ≤ 150 ms. The recent-captures skeleton shows 3 rows.
9. **Empty**: when there are no recent captures, show "Your captures will appear here."
10. **Errors**:
    - inline under the URL ("Enter a web address that starts with http:// or https://") or under the folder ("This folder doesn't exist" / "Scrapper can't write to this folder");
    - the submit button stays enabled and focuses the first invalid field.
11. **Responsive**: below 1100 px the options card stacks its helper text under the switches; below 960 px recent captures hide the counts.
12. **Edition**: this screen does not exist in the Uniqueizer edition, where the default route is `/uniqueize`.

#### 6.2 Capture Browser window (interactive)
1. **Purpose**: let the operator browse or interact and capture page states.
2. **Layout**: a separate window, default 1280×860 (or maximised when the screen is smaller). A 48 px toolbar sits on top and the page view fills the rest.
3. **Toolbar, left to right**:
   - Back, Forward, Reload/Stop;
   - a read-write address field (mono) showing the current URL with a lock or warning icon;
   - a status chip:
     - "Loading…" (info);
     - "Ready";
     - "Captured · 2" (success);
     - "Page changed since last capture" (neutral);
   - **Snapshots** button with a count badge, which opens a popover of thumbnail cards (160×100, with URL and title) and a delete icon on each;
   - **Capture** (primary, Kbd Ctrl/Cmd+B);
   - **Finish & process** (secondary; disabled when there are 0 snapshots unless the user confirms the fallback);
   - an overflow menu with Discard capture.
4. **Interactions**:
   - Capture flashes a white 120 ms overlay on the page view, shows a toast in the toolbar ("Snapshot 3 captured"), and the thumbnail animates into the Snapshots button.
   - A duplicate HTML (same hash as an existing snapshot) shows the toast "Identical to snapshot 2 — not added".
   - Closing the window (OS close) with snapshots asks:

     > Process 3 snapshots? [Process] [Discard] [Keep browsing]

   - Closing with 0 snapshots asks:

     > No snapshots yet. Capture the current page and process it? [Capture & process] [Discard] [Keep browsing]

     This preserves the original fallback.
5. **Loading**: an indeterminate 2 px progress line under the toolbar while the page loads.
6. **Errors**: when navigation fails (DNS, TLS), the page view shows a minimal built-in error page with Retry. When the capture script fails, an error toast shows the reason and the snapshot is not added.
7. **Responsive**: below 900 px the address field shrinks first, and "Finish & process" collapses into an icon with a tooltip.

#### 6.3 Job detail — route `/jobs/:id`
1. **Purpose**: live progress and final report for any job.
2. **Layout**:
   - **Header**: back link to the origin screen; the title (host or "N files") with a status pill; metadata in muted text (type and mode, started time, duration); actions on the right:
     - running: **Cancel** (secondary danger);
     - finished: **Open folder** (primary), **Preview** (scrape), **Uniqueize output** (scrape succeeded or partial), **Re-run**, and an overflow menu with Retry failed assets, Copy summary and Delete.
   - **Progress card** (while active): the stage stepper, a progress bar with a percentage, counters ("Assets 84 / 142 · 2 failed"), and the current message (mono, truncated).
   - **Result summary card** (finished): 3–4 stat tiles (Pages, Assets downloaded, Failed, Size), a warnings list (HTTP 404 page, assets kept remote, text rewrite skipped), and the output path with Copy and Reveal.
   - **Tabs**: *Pages* or *Files* · *Assets* (scrape) · *Log*.
     - *Pages*: one row per output — ordinal, file name (`index.html`), source URL, status, size, actions (Preview, Reveal).
     - *Files* (uniqueize): input path → output path, status, error.
     - *Assets*: a table with Status, Type, URL (mono), Local path, HTTP code, Size, Error, plus status/type filters and search. Failed rows sort first by default.
     - *Log*: the log viewer.
3. **Interactions**:
   - Cancel asks for confirmation only when the job has been running for more than 10 s.
   - Retry failed assets runs inline: the status goes back to Running and the failed rows animate to downloaded or failed.
4. **Loading**: a header skeleton and a tab skeleton.
5. **Empty**: assets "No assets were found on this page."; log "No log entries."
6. **Errors**:
   - **failed job**: a danger callout under the header with a human-readable message, a "What you can try" list mapped from the error code, and Copy details;
   - **job not found** (deleted): an empty state with Back to History.
7. **Awaiting capture**: the progress card shows "Waiting for you to capture pages in the capture window", the snapshot thumbnails mirrored live, and the buttons **Focus capture window** and **Discard**.
8. **Responsive**: stat tiles go from 4 to 2 columns below 1100 px. The assets table hides the Size and Error columns below 1000 px; the Error column moves into the row tooltip.

#### 6.4 Uniqueize — route `/uniqueize`
1. **Purpose**: batch-make HTML files unique.
2. **Layout**: a single column (max 900 px) with the header "Uniqueize" (subtitle "Create distinct copies of HTML pages") and three parts:
   - **Card A (files)**:
     - the drop zone ("Drop .html, .htm or .php files here or **browse**");
     - once files are added, a file table: name, folder (muted mono, middle-truncated), size, a validation status pill (Ready, Not HTML, Missing, Too large, Duplicate), and a remove icon;
     - a footer showing the count and *Clear all*.
   - **Card B (output)**:
     - *Save to*: the path field, auto-filled with the first file's folder when `outputDirMode=sameAsFirstInput` (original behaviour);
     - *If a file already exists*: a segmented control **Overwrite | Add number**;
     - the naming preview: "`landing.html` → `landing-unique.html`".
   - **Card C (transforms)**, grouped switch lists:
     - **Structure**: Random data attribute · Salted class names · Hidden filler blocks · Console marker script.
     - **Assets**: Cache-busting version on CSS/JS links.
     - **Style**: Colour micro-shift in inline styles.
     - **Content**: Randomise OpenGraph meta · Randomise image alt text (helper: "Replaces alt text with random digits. Hurts accessibility and image search.") · Look-alike characters (Latin ↔ Cyrillic), off by default, with a warning helper: "Text looks the same but uses mixed alphabets. Screen readers, search engines and copy-paste are affected. Running it twice restores the original text."
     - **Links**: Replace links with placeholder, with an inline placeholder input.
     - **Experimental** (only when enabled in Settings): Rewrite text with external service.
     - The card header holds the preset select.
   - **Footer**: primary **Uniqueize N files** (disabled while 0 files are valid; Kbd Ctrl/Cmd+Enter).
3. **Interactions**:
   - Dropping files anywhere on the screen adds them. Duplicates are ignored with a "Duplicate" tag (shown for 3 s, then removed).
   - Invalid files stay listed with their reason, are excluded from the count, and appear in a "Remove invalid" action.
   - Submit navigates to the job detail.
   - Arriving through "Uniqueize output" pre-fills the files and output folder and shows an info banner: "Files from capture *example.com*".
4. **Data**: settings defaults, presets, file validation results.
5. **Loading**: validation runs per file asynchronously. Each row shows a 12 px spinner in its status cell until done.
6. **Empty**: the drop zone is the empty state.
7. **Errors**: an inline folder error; a row-level file error; a toast on a job creation failure.
8. **Responsive**: below 1000 px the transform groups go from 2 columns to 1, and the file table hides the size column.

#### 6.5 History — route `/history`
1. **Purpose**: find, inspect, re-run and clean up past jobs.
2. **Layout**: header "History" with the job count; a toolbar with the search field ("Search URL or file name"), the filter chips (Type, Status, Date) and, when rows are selected, the bulk actions (Delete…); then a full-width table.
3. **Columns**: status pill · Title (host or first file name, with the URL or folder as a muted second line) · Type (Capture/Static, Capture/Interactive, Uniqueize) · Result ("3 pages · 142 assets · 2 failed" or "12 files") · Started (relative, absolute in a tooltip) · Duration · row actions on hover (Open folder, Re-run, more).
4. **Interactions**:
   - Row click opens the detail; Enter on a focused row does the same.
   - Shift-click range-selects.
   - Delete opens the confirm dialog "Delete 3 jobs from history?" with a checkbox "Also move output files to the trash", unchecked by default.
5. **Loading**: 8 skeleton rows.
6. **Empty**:
   - no jobs: "No jobs yet" with *New capture* and *Uniqueize files* buttons;
   - no results for the filters: "No jobs match these filters" with *Clear filters*.
7. **Errors**: if the list query fails, an inline error row with Retry.
8. **Responsive**: below 1000 px the Duration and Type columns hide (Type folds into the title's second line).

#### 6.6 Settings — route `/settings/:section`
1. **Layout**: a secondary vertical nav on the left (200 px) and the section content on the right (max 720 px). Changes **auto-save** 400 ms after an edit, with a subtle "Saved" check next to the section title. Invalid values show inline errors and are not saved.
2. **Sections**:
   - **General**: default output folder; after a job finishes (Notify / Open folder / Do nothing); theme (System/Light/Dark); max concurrent jobs; history limit; responsible-use notice (view).
   - **Network**: User-Agent (mono textarea with a "Reset to default" link); timeouts; retries; max concurrent downloads; max per host; send Referer; size limits; **Proxy** (enable switch, protocol select, host, port, username, password stored encrypted — shown as "••••• Saved · Change / Remove") with a **Test connection** button that fetches `https://example.com` through the proxy and shows latency or the error inline.
   - **Filters**: three tabs (Element selectors, Script source keywords, Inline script keywords). Each is a list with a toggle per rule, the value (mono), the note, a "Built-in" tag, an *Add rule* drawer, edit and delete for custom rules, and *Reset to defaults* (confirm). Selectors are validated live.
   - **Capture defaults**: default mode, strip trackers, replace links, placeholder, computed styles.
   - **Uniqueize defaults**: transform defaults, placeholder, output folder mode, collision policy.
   - **Presets**: lists for Capture and Uniqueize presets with rename, edit (drawer reusing the option forms), set default and delete.
   - **Experimental**: text rewrite (enable, endpoint, language, timeout, auth header name and token) with a **Send test request** button (posts two sample strings and shows the response or the error) and a warning callout about sending page text to a third-party server.
   - **About**: version, edition, check for updates, release notes link, Open logs folder, Export/Import settings, licence notices.
3. **Loading, empty, error**: a section skeleton; filters lists cannot be empty because built-ins always exist (they may be disabled); a save error shows the inline field error and an error toast.
4. **Responsive**: below 960 px the settings nav becomes a select at the top.

#### 6.7 Preview window
- A separate window titled "Preview — example.com — index.html". A 40 px top strip shows:
  - an "Offline preview" badge;
  - the **Remote requests blocked: N** counter, which opens a popover with the list of blocked URLs and a Copy action;
  - a page switcher (index.html, index_1.html, …);
  - Open in default browser;
  - Reveal file.
- The page renders below in the sandboxed, offline partition.

#### 6.8 First-run notice (one time)
- A dialog (max 560 px) titled "Before you start". It covers:
  - one paragraph on responsible use (copy only content you are entitled to use; the app does not bypass logins or protections);
  - the default output folder with a *Change* action;
  - the theme selector.
- The single primary action is **Get started**. The acknowledgement is stored in `general.confirmResponsibleUse`.

#### 6.9 Blocking error screen
- Used when the database migration fails or the engine host cannot start.
- It shows a full-window centred error card: an icon, a title, a short explanation, and the actions *Open logs*, *Copy details* and *Restart*. For the database case, an extra *Reset database* option backs up the file as `scrapper.db.bak-<ts>` first.

### 7. Content and voice
- Sentence case everywhere. Verbs on buttons ("Start capture", "Open folder").
- Error copy says what happened and what to do next. No stack traces in the UI (they go to Copy details).
- Numbers use the locale format with tabular figures. Sizes use binary units (KB, MB) with one decimal place.

### 8. Accessibility
- WCAG 2.2 AA. All interactive elements are reachable by Tab in a logical order. Focus is always visible (`--focus-ring`).
- Hit targets are at least 24×24 px. Icon buttons have `aria-label`s. Status pills carry text, not colour alone.
- Live regions:
  - job progress uses `aria-live="polite"` and announces stage changes, not every percent;
  - toasts are polite (assertive for errors).
- The drop zone is operable by keyboard (Enter opens the file picker).
- Respects reduced motion and the OS high-contrast mode (Windows forced colours: use system colours, borders stay visible).
- Automated axe checks run on every screen in E2E (see PART 10).

---

## PART 10 — Testing strategy and acceptance criteria

The previous product had **no automated tests**. The new product MUST ship with the suite below, and CI blocks merges on failure.

---

### 1. Test pyramid and tools

| Layer | Tool | Scope | Target |
|---|---|---|---|
| Unit | Vitest | engine pure functions, contracts, main services with an in-memory DB, React components (Testing Library + jsdom) | engine ≥ 90 % lines and branches on `url/`, `fs/names`, `assets/`, `css/`, `html/`, `uniqueize/`; overall ≥ 85 % |
| Integration | Vitest + local fixture HTTP server | full `ScrapePipeline` and `UniqueizePipeline` against fixture sites, writing to temp directories; golden-file comparison | all fixture scenarios below |
| Database | Vitest + better-sqlite3 (temp file) | migrations up from an empty DB, repository CRUD, constraints, cascade deletes, retention pruning | every table |
| IPC / API | Vitest with a fake `ipcMain` harness | every channel: valid input, invalid input (`VALIDATION_ERROR` shape), sender check rejection, error mapping | 100 % of channels |
| E2E | Playwright `_electron` | real packaged-mode app (`electron-vite build` output) on Windows, macOS and Linux CI | critical journeys below |
| Accessibility | `@axe-core/playwright` in E2E; jsx-a11y lint | every screen in light and dark theme | 0 serious or critical violations |
| Visual | Playwright screenshots (`toHaveScreenshot`, 0.1 % threshold) | key screens × light/dark × widths 900 / 1280 | reviewed baselines |
| Performance | Vitest bench + E2E timings | start-up, scrape throughput, uniqueize throughput, UI frame budget | the non-functional targets |
| Security | automated checks + manual checklist | Electron hardening, IPC, secrets, CSP | all items pass |

### 2. Fixture sites
A local HTTP server (Node `http`) with routes that simulate edge cases, started per test file on a random port.
A second "cross-origin" server and an HTTP + SOCKS5 proxy fixture record requests.

| Fixture | Exercises |
|---|---|
| `kitchen-sink` | relative, absolute and protocol-relative URLs; `<base href>`; `srcset` with `w`/`x` descriptors; `data-lazy-src`, `data-src`, `data-srcset`; `poster`; `<source>` in video and audio; favicon `<link>`; preload font; `<style>` with `url()` and `@import`; style attributes with `url()`; external CSS importing CSS (3 levels) with a **cycle**; `@font-face` fonts (woff2, ttf); `image-set()`; `script[src]`, `script[data-rocket-src]`; `integrity` + `crossorigin`; `type=module` script; anchors with `target` |
| `trackers` | every default filter entry, plus case variants (`window.FB`, `TrackEvent(`), JSON-LD, OG meta |
| `big-page` | 3 MB HTML and 3 MB CSS |
| `cp1251` | windows-1251 page with a meta charset and Cyrillic text |
| `collisions` | `/a/logo.png` and `/b/logo.png`; `/img/` directory URL; a name with `?v=1#x`; reserved name `con.png`; a 150-character name |
| `failures` | asset 404; asset 503 then 200 (retry); slow asset (timeout); 50 MB asset (cap); stylesheet 500 |
| `google-fonts-like` | `/css2?family=X` returning `text/css` that references `/s/x.woff2` |
| `redirects` | 301 → 302 → 200 chain; final host differs |
| `http-error` | page returns 404 HTML |
| `non-html` | URL returning `application/pdf` |
| `spa` | client-side router with 3 states (hash and history API), CSS-in-JS injected styles, a cross-origin stylesheet, a `.hide-when-no-script` element |
| `uniqueizer/*.html` | `landing.html` (all transform targets), `styles.html` (inline-style edge cases: duplicates, `!important`, `url()` with colons, `data:` URIs, `transparent`, `var()`, `rgb()` with spaces, `hsl`, `oklch`), `cachebust.html` (query variants), `page.php` (PHP in text, attributes and head), `twice.html` (re-run idempotency) |
| `text-rewrite-mock` | an endpoint that upper-cases values; variants returning a wrong length, a 500, invalid JSON, or a delay over the timeout |

Golden files live in `packages/engine/test/golden/**`. They are compared after normalising the timestamped folder name. `pnpm test:update-golden` regenerates them and requires review in the PR.

### 3. Unit test inventory (minimum)

- **url/normalize**: every SCR-IN-1 rule and error message (`example.com`, `//x.com`, `ftp://x`, `http://localhost:3000`, IPv6, a 2049-character URL, whitespace, `javascript:`).
- **fs/names**: every SCR-ASSET-4 step (decoding, sanitising, extension inference, `.css` enforcement, truncation, reserved names, empty → `file`) and case-insensitive uniqueness with `_n`.
- **assets/classify**: the precedence order with conflicting hints, Content-Type, extension and magic bytes.
- **css/discover + rewrite**: `@import` forms (string, `url()`, with media, `supports`, `layer`), `url()` quoting variants, `data:` skip, `#id` skip, `image-set`, `@font-face`, the inline vs external path prefixes, failed → absolute URL, raws preserved.
- **html/srcset**: parsing and serialisation per spec, including URLs containing commas.
- **filters**: selector removal, invalid-selector warning, src and inline keyword case-insensitivity.
- **post**: `<base>` removal, link placeholder with `target` removal, charset normalisation, SRI stripping.
- **uniqueize/transforms**: each of T1–T11 in isolation with a seeded RNG; toggles off → no change; T4 query cases; T5 all edge cases; T6 salt removal regex (including keeping `mozilla-x` and removing `moz-abc`); T7 count range 1–4; T10 involution property (property-based test with fast-check: `swap(swap(s)) === s`).
- **php protection**: round-trip byte equality; missing-token warning.
- **net**: retry and backoff schedule (fake timers), `Retry-After`, cap enforcement, abort, proxy dispatcher selection.
- **jobs state machine**: allowed and forbidden transitions; monotonic progress aggregator.
- **settings schema**: defaults, bounds, migration of older shapes.
- **redaction**: secrets never appear in log output.

### 4. Integration scenarios (must pass)

| # | Scenario | Expected |
|---|---|---|
| I-1 | Static capture of `kitchen-sink` | golden tree and HTML/CSS match; every local reference exists; `integrity`/`crossorigin` stripped on localised resources; cycle handled; module warning present |
| I-2 | `trackers` with `stripTrackers` on / off | all listed elements removed / none removed |
| I-3 | `big-page` | complete content; no truncation |
| I-4 | `cp1251` | UTF-8 output with `<meta charset="utf-8">`; text equals the expected Unicode |
| I-5 | `collisions` | `logo.png` + `logo_1.png`; `file.<ext>`; sanitised names; `_con.png` |
| I-6 | `failures` | 404 and timeout assets failed with absolute URLs in the output; the 503→200 asset downloaded with `attempts=2`; the 50 MB asset `LIMIT_EXCEEDED`; job `partial` |
| I-7 | `google-fonts-like` | `css/css2.css` and `fonts/x.woff2` |
| I-8 | `redirects` | the folder is named after the final host |
| I-9 | `http-error` | page saved; warning; job `partial` |
| I-10 | `non-html` | job `failed`, code `UNSUPPORTED`; no folder created |
| I-11 | Multi-snapshot processing (three `DocInput`s with different URLs sharing assets) | `index.html`, `index_1.html`, `index_2.html`; shared assets downloaded once; each page resolves against its own URL |
| I-12 | Computed styles `DocInput` with `unreadable` | readable sheets inlined; unreadable `<link>` kept and localised |
| I-13 | Proxy (HTTP and SOCKS5, with auth) | all requests observed at the proxy with UA and auth |
| I-14 | Cancellation mid-download | resolves within 1 s; folder removed; status `cancelled` |
| I-15 | Uniqueize goldens (default / all on / all off), seeded | byte-identical |
| I-16 | Uniqueize batch with collisions and an unreadable file | `-unique`, `-unique-2`; `partial` |
| I-17 | Text-rewrite mock variants | replace / skip with warning |
| I-18 | Retry failed assets after the fixture recovers | job becomes `succeeded`; references rewritten to local paths |

### 5. E2E journeys (Playwright, all three OS)

1. **First run**: the notice appears → Get started → the Capture screen shows; a second launch skips the notice.
2. **Static capture**:
   - type `localhost:<port>/kitchen-sink` (no scheme) → Enter;
   - the job detail shows the stages progressing → the success toast with Open folder appears;
   - the history row exists;
   - Preview opens and the blocked-requests counter shows the expected number.
3. **Validation**: an empty URL shows the inline error; an unwritable folder shows the inline error; the focus moves to the first invalid field.
4. **Interactive capture** of the `spa` fixture:
   - the capture window opens;
   - navigate to 3 states and press Ctrl/Cmd+B at each, including one duplicate press;
   - Finish → three pages;
   - repeat with the window closed at 0 snapshots → "Capture & process" → one page.
5. **Cancel**: start a capture of a slow fixture → Cancel → status Cancelled → no folder.
6. **Uniqueize**:
   - drop 3 files (one invalid) → the invalid row is shown and excluded;
   - toggle homoglyphs on → Start → the result lists 2 outputs;
   - the "Uniqueize output" chain from a scrape job pre-fills the files.
7. **Settings**:
   - set the proxy (fixture) → Test connection succeeds;
   - add a custom inline filter → the next capture removes the element;
   - export settings, then import them on a fresh profile.
8. **History**: search, filter by status, re-run, delete with files (assert the files moved to the trash on platforms where that is verifiable, otherwise mocked).
9. **Keyboard only**: complete journeys 2 and 6 without a mouse; the command palette opens a job.
10. **Theme**: switching dark/light/system updates without reload; screenshots match the baselines.
11. **Edition**: the build with `APP_EDITION=uniqueizer` has no Capture nav, `/capture` redirects to `/uniqueize`, and `jobs.createScrape` returns `UNSUPPORTED`.
12. **Crash recovery**: kill the app during a running job → relaunch → the job shows "Interrupted".

### 6. Non-functional verification

| Check | Method | Pass |
|---|---|---|
| Start-up | E2E measures from launch to the first interactive element (5 runs, median) | ≤ 2.0 s cold on CI-normalised hardware; ≤ 1.0 s warm |
| Scrape throughput | `kitchen-sink-200` fixture (200 assets, 25 MB) with a throttled server at 50 Mbit/s | ≤ 20 s |
| Uniqueize throughput | bench: a 1 MB file; 100 × 200 KB files | ≤ 1 s; ≤ 15 s |
| UI responsiveness | Playwright trace during an I-1-sized job: long tasks in the renderer | none > 50 ms |
| Memory | process metrics during the big job | ≤ 600 MB |

### 7. Security verification checklist
- [ ] All app windows: `sandbox`, `contextIsolation`, no `nodeIntegration`; preload exposes only `window.api`.
- [ ] CSP header or meta present on the renderer pages; no `unsafe-eval`.
- [ ] Navigation and new-window handlers deny external navigation in app windows; the capture view loads popups in place.
- [ ] Every IPC channel validates its input with Zod and checks the sender (test: a call from the capture page view is rejected).
- [ ] `app.openPath` rejects paths outside the allowed set.
- [ ] Secrets are encrypted at rest, absent from `settings.get`, absent from logs (redaction test), and absent from exports.
- [ ] Electron fuses set as specified (verified with `@electron/fuses read`).
- [ ] `pnpm audit --prod` shows no high or critical vulnerabilities.
- [ ] The capture and preview partitions are in-memory, have permissions denied and downloads cancelled.
- [ ] Output writes are confined to the job folder (property test: hostile URL names never escape it).

### 8. Definition of Done (release gate)
The new application is complete when:
1. Every feature in the functional specification is implemented and its acceptance criteria pass.
2. All unit, integration, IPC, DB and E2E suites pass on Windows, macOS and Linux CI. Coverage thresholds are met.
3. The axe scans report 0 serious or critical issues. Keyboard-only journeys pass.
4. The non-functional targets are met.
5. The security checklist is fully checked.
6. Signed installers are produced by the release workflow for all targets, and auto-update from version N to N+1 is verified once.
7. The Uniqueizer edition is built and passes journey 11.
8. The README documents the dev setup, scripts, architecture, the edition build, and the release and signing secrets.

---

## PART 11 — Implementation phases and priorities

Build in this order. Each phase ends with green lint, typecheck and tests, an updated `README.md`, and a commit. P0 features are mandatory for the first release; P1 should ship in the first release; P2 can follow.

| Phase | Deliverables | Exit criteria |
|---|---|---|
| **0. Scaffold** | pnpm monorepo (`packages/contracts`, `packages/engine`, `apps/desktop`, `e2e`); TypeScript strict; ESLint + Prettier; Vitest; electron-vite app that opens an empty, hardened window; CI workflow (lint, typecheck, test on 3 OS) | `pnpm dev` opens the window; CI green |
| **1. Contracts and engine foundations** | Zod contracts (errors, settings, jobs, IPC map, events); `url/normalize`; `fs/names` + atomic writes; NET client with proxy, retries, limits, caps and abort; fixture HTTP server and proxy fixtures | Unit tests for URL, names and NET pass, including the retry, cap and proxy tests |
| **2. Capture engine** | Charset decoding; parse/serialise; filters; HTML and CSS discovery with recursive stylesheets; asset registry and classification; downloads; rewrite; post-processing; save; progress model; multi-document input (DocInput) incl. computed-style step | Integration scenarios I-1…I-14 (except proxy-in-capture-window) green; golden files reviewed |
| **3. Uniqueize engine** | RNG abstraction; transforms T1–T10; PHP protection; collision policy; per-file results; INT-TR client | I-15…I-17 green; property test for the homoglyph involution |
| **4. Desktop core** | SQLite + Drizzle schema and migrations; settings, filters (seeded) and presets services; JobService (queue, state machine, persistence, throttled events, recovery); engine host in `utilityProcess`; typed IPC router with sender checks; logging with redaction | IPC and DB test suites green; crash-recovery test |
| **5. Design system and shell** | Tokens (light/dark), fonts, `components/ui` set, sidebar shell, routing, toasts, command palette, keyboard shortcuts, first-run notice | Component tests; axe clean on the shell; screenshot baselines |
| **6. Capture UI** | Capture screen, job detail (progress, result, tabs), recent captures, open folder / reveal, OS notifications | E2E journeys 1–3, 5 |
| **7. Interactive capture** | Capture window (toolbar view + page view), snapshots, thumbnails, duplicates, finish, discard, close flow, proxy and UA per session | E2E journey 4; I-11/I-12 through the real window |
| **8. Uniqueize UI** | Uniqueize screen (drop zone, file table, output, transform groups, presets), "Uniqueize output" chaining | E2E journey 6 |
| **9. History, settings, presets, filters, preview** | History list and search, re-run, retry failed, delete to trash; all settings sections incl. proxy test and export/import; filter editor; presets; preview window | E2E journeys 7–10; I-18 |
| **10. Release** | electron-builder config (NSIS / dmg + zip / deb + AppImage), fuses, signing and notarisation hooks, auto-update, edition build (`APP_EDITION=uniqueizer`), release workflow on tags, Windows legacy-install detection | E2E journeys 11–12; signed draft release produced; update N→N+1 verified |
| **11. Hardening** | Performance pass against the targets, security checklist, accessibility sweep, docs (README, ARCHITECTURE.md, DECISIONS.md, RELEASING.md) | Definition of Done (PART 10 §8) fully satisfied |

**Priority rule when time is short**: P0 engine correctness (NET, SCR, FLT, UNQ) > JOB and History basics > Interactive capture > UI polish > P1 features > P2.

---

## PART 12 — Open questions and default assumptions

| # | Question | Default to implement |
|---|---|---|
| 1 | Product name and branding | Keep **"Scrapper"** (Full) and **"Uniqueizer"** (edition). Keep the names in one constants file. |
| 2 | Distribution channel (internal or public) | Build for public-quality distribution (signed, auto-update via GitHub Releases). The feed is configurable at build time. |
| 3 | Does the text-rewrite service exist, and what auth does it use? | Ship INT-TR behind Experimental, off by default, with an optional custom auth header. |
| 4 | Is `.php` input needed? | Yes; support it with PHP-block protection. |
| 5 | Default output folder | `<Documents>/Scrapper`, created on first use. |
| 6 | Default link placeholder | `{offer}` |
| 7 | Keep `ajax.googleapis.com` in the default script-source filter? | Yes, for parity, with the explanatory note. |
| 8 | Job folder name format | `<hostname>_<YYYYMMDD-HHmmss>` (local time), with a `-2`… suffix on collision. |
| 9 | UI language | English only. Put every string in `renderer/lib/messages.ts` to allow localisation later. |
| 10 | Telemetry / crash reporting | Off by default. Sentry only when the DSN is set at build time **and** the user opts in. |

---

## PART 13 — Final verification (do this before declaring completion)

Run through every item and report the result in `docs/VERIFICATION.md`, with evidence (command output, test names, screenshots).

1. **Functional coverage**: every feature ID in PART 4 is implemented, and every acceptance criterion in PART 7 maps to at least one passing test. List the mapping as a table.
2. **Parity check**: every *(parity)* rule in PART 7 is covered by a unit or golden test:
   - folder and page naming;
   - `_n` name suffixes;
   - the filter list contents;
   - the uniqueizer constants;
   - T1–T8 semantics;
   - the homoglyph table;
   - the `-unique` suffix;
   - the default "same folder as the first input";
   - overwrite as the default collision policy;
   - the Ctrl/Cmd+B capture shortcut;
   - the close-without-capture fallback.
3. **Workflow check**: E2E journeys 1–12 pass on Windows, macOS and Linux.
4. **Architecture check**:
   - the engine package has zero imports from `electron` and `react` (lint rule `no-restricted-imports` plus a test);
   - the renderer has no Node access;
   - every IPC channel is in the contract map and validated.
5. **Data check**: migrations run on an empty DB and on the previous migration state; cascade deletes work; secrets are absent from the DB plaintext, the logs and the exports.
6. **API check**: the IPC suite covers every channel with valid and invalid inputs and the sender rejection.
7. **UI check**: every screen in the UI specification exists with its loading, empty and error states; light and dark screenshots are reviewed; widths 900 and 1280 are verified.
8. **Accessibility**: axe has 0 serious or critical issues; keyboard-only journeys pass; reduced motion is honoured.
9. **Performance**: start-up, capture throughput, uniqueize throughput, the 50 ms long-task budget and the memory cap are all met, with the numbers recorded.
10. **Security**: every item of the security checklist (PART 10 §7) is ticked.
11. **Release**: a signed draft release with all installers; auto-update verified; the Uniqueizer edition built and verified.
12. **Docs**: README (setup, scripts, editions, release secrets), ARCHITECTURE.md (process model, modules, data flow), DECISIONS.md (every gap-filling decision), VERIFICATION.md.
