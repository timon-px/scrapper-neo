# Scrapper 2.0

Cross-platform desktop app (Electron + TypeScript + React) with two tools:

- **Capture** — save a web page (static or interactive) as a self-contained offline folder.
- **Uniqueize** — make distinct copies of whole sites: folders or `.zip` archives with an `index.html`.

Everything runs locally. The interface is in 11 languages (English, Ukrainian, Russian, German, French, Spanish, Portuguese, Italian, Polish, Dutch, Turkish), chosen in Settings → General; the non-English text is AI-written and not yet reviewed by native speakers. The original 2.0 specification is in [`project-analysis/`](project-analysis/README.md), with a note on which parts still apply; every later choice is in [`docs/DECISIONS.md`](docs/DECISIONS.md).

| Document                                       | Contents                                                       |
| ---------------------------------------------- | -------------------------------------------------------------- |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Process model, modules, data flow, security boundaries         |
| [`docs/RELEASING.md`](docs/RELEASING.md)       | Secrets, starting a release, the draft, the update check       |
| [`docs/VERIFICATION.md`](docs/VERIFICATION.md) | Final verification with evidence: tests, coverage, performance |
| [`docs/DECISIONS.md`](docs/DECISIONS.md)       | Every gap-filling decision, dated                              |
| [`docs/I18N.md`](docs/I18N.md)                 | Languages, catalogs, plurals, adding strings and languages     |
| [`CHANGELOG.md`](CHANGELOG.md)                 | What changed in each released version                          |

## Requirements

- Node.js ≥ 22 (24 recommended)
- pnpm (version pinned in `package.json#packageManager`)

## Setup

```sh
pnpm install
pnpm dev          # start the desktop app with HMR
```

## Scripts

| Script                                        | What it does                                                                                                                                                                      |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`                                    | Run the desktop app in development mode                                                                                                                                           |
| `pnpm build`                                  | Build the app (`apps/desktop/out`)                                                                                                                                                |
| `pnpm dist`                                   | Unsigned installers for this OS in `apps/desktop/release`                                                                                                                         |
| `pnpm lint`                                   | ESLint over the whole repo (zero warnings allowed)                                                                                                                                |
| `pnpm i18n:check`                             | Every language catalog complete and consistent with English (keys, plurals, placeholders, tags), no unused keys                                                                   |
| `pnpm typecheck`                              | `tsc` in every workspace package                                                                                                                                                  |
| `pnpm test`                                   | Vitest unit and integration tests (all projects)                                                                                                                                  |
| `pnpm test:coverage`                          | Tests with V8 coverage and thresholds (85 % lines overall; 90 % lines and branches for the engine's url, names, assets, css, html and uniqueize code); HTML report in `coverage/` |
| `pnpm perf`                                   | Engine performance: scrape `kitchen-sink-200` at 50 Mbit/s, uniqueize benches                                                                                                     |
| `pnpm perf:e2e`                               | App performance (start-up, long tasks, memory) against the built app (run `pnpm build` first)                                                                                     |
| `pnpm e2e`                                    | Playwright tests against the built app (run `pnpm build` first)                                                                                                                   |
| `pnpm --filter @scrapper/desktop db:generate` | Generate a new SQL migration after changing `apps/desktop/src/main/db/schema.ts`                                                                                                  |

## Layout

```
packages/contracts   Zod schemas, IPC map, events, error codes (shared)
packages/engine      UI-free capture and uniqueize engine (no electron/react imports)
packages/i18n        Language list, catalogs (locales/*.json) and i18next setup (shared)
apps/desktop         Electron app: main, engine host, preloads, React renderer
                     (renderer entries: app = main window, capture = capture-window toolbar,
                     preview = preview-window toolbar)
e2e                  Playwright (_electron) tests
```

One app, Scrapper, has both Capture and Uniqueize. (2.0.0 also shipped a separate Uniqueizer
build; it was dropped after that release.)

## Packaging and releases

Packaging uses electron-builder with `apps/desktop/electron-builder.config.cjs`. In `apps/desktop`:

| Script                       | What it does                                                                                                             |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `pnpm dist`                  | Build and package installers for this OS (unsigned unless signing variables are set)                                     |
| `pnpm dist:dir`              | Unpacked app only (faster; for checks)                                                                                   |
| `pnpm verify:fuses [path]`   | Read the Electron fuses back from a packaged app (SEC-7)                                                                 |
| `pnpm smoke:packaged [path]` | Start the packaged app on a temporary profile and check it comes up without errors                                       |
| `pnpm verify:update`         | Windows: build 2.0.0 and 2.0.1 against a local feed and check that 2.0.0 downloads and verifies 2.0.1 (installs nothing) |

Targets: Windows NSIS (per-user, x64 + arm64), macOS dmg + zip (x64 + arm64, hardened runtime,
notarised), Linux deb + AppImage (x64). The Linux package name stays `scrapper` so 2.0.0 upgrades
the old package. On Windows the installer finds an old 1.x installation and offers to uninstall it
first.

The AppImage uses the static AppImage runtime, so it starts on Ubuntu 22.04 and later without
`libfuse2` (2.1.0 and earlier needed it), with Chromium's sandbox on where the system allows it.
The deb installs an AppArmor profile so the sandbox also works on Ubuntu 24.04. CI and every release
build install both packages on Ubuntu (the AppImage with `libfuse2` removed) and start them
(`apps/desktop/scripts/smoke-linux-packages.sh`).

The logo is SVG. `pnpm --filter @scrapper/desktop icons` renders the app icons from
`apps/desktop/build/icon.svg`: `build/icon.png` (1024 px, Windows .ico), `build/icon-mac.png` (the
logo on a white tile on Apple's icon grid; electron-builder makes the .icns from it) and the Linux icon
set `build/icons/` (16 to 512 px; CI checks the installed deb has it).
The sidebar shows the small version of the logo, `src/renderer/features/shell/logo.svg`, in both
themes; every app icon uses the standard version.

**CI.** `.github/workflows/ci.yml` runs one job per OS (Ubuntu, Windows, macOS): lint,
typecheck, format, tests with coverage, build, E2E and the packaged smoke test, plus the audit and
engine performance on Linux. Every check runs even after an earlier one failed. Commits that change
only `.md` files start no run; a newer push to a branch cancels its older run; every job stops after
30 minutes; Electron downloads are cached per lockfile.

**Release workflow.** Run **Actions → Release** on `main` with `patch`, `minor`, `major` or an exact
version: it bumps `apps/desktop/package.json`, commits and tags `vX.Y.Z`. (Pushing a matching tag by
hand works too.) `.github/workflows/release.yml` then runs the full CI on the tagged commit, builds Scrapper
on every OS, checks each package's fuses and starts it, and only when the builds on all three OSes pass puts them
in one **draft** GitHub release. Review the draft and publish it; installed apps then update from it
(from `latest*.yml`). Steps: [`docs/RELEASING.md`](docs/RELEASING.md).

Repository secrets (never commit them). Each OS is signed when its secrets exist; without them its
release builds are unsigned and the release notes say so:

| Secret                                                     | Used for                                                               |
| ---------------------------------------------------------- | ---------------------------------------------------------------------- |
| `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD`                     | Windows Authenticode certificate (base64 .pfx or URL) and its password |
| `CSC_LINK`, `CSC_KEY_PASSWORD`                             | macOS Developer ID Application certificate (.p12) and its password     |
| `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` | Notarisation with an Apple ID, or…                                     |
| `APPLE_API_KEY`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`    | …notarisation with an App Store Connect API key                        |

Update feed: installed apps read the releases of this public repository, where the release
workflow creates the draft (2.0.0 and 2.0.1 installs must be replaced by hand: see
`docs/RELEASING.md`). The repository variable `LINUX_MAINTAINER` (`Name <email>`) sets
the deb maintainer.

Build-time variables: the update feed `UPDATE_PROVIDER` + `UPDATE_OWNER` +
`UPDATE_REPO` (GitHub) or `UPDATE_FEED_URL` (a generic HTTPS folder); without either, the build
has no update feed and the app reports that updates are unavailable. `RELEASE=true` makes signing
mandatory. `BUILD_VERSION` and `BUILD_OUTPUT` override the version and output folder (used by
`verify:update`).

**Auto-update** (REL-4) runs only in installed release builds: a check at start-up and every 6 hours,
a background download with its progress in the sidebar, then a "Restart to install" card there and a
one-time toast; Settings → About also offers Restart to install.

**Proxies**: Settings → Proxies keeps a list of saved proxies (HTTP, HTTPS or SOCKS5, with an
optional username and password). Add one by its fields or by pasting a proxy string such as
`socks5://user:pass@host:1080`, `user:pass@host:port` or `host:port:user:pass`; edit, test or
delete it later. Editing shows the proxy as a string (without the password), and its copy button
puts the full string, password included, on the clipboard. **Import list…** takes many at once: paste them, read the clipboard or open a
CSV/TXT file (up to 1 MB). It recognises only formats it can read for certain: proxy strings one
per line, a table whose header names a proxy column (Octo Browser's
`name,proxy_url,change_ip_url` export; the change-IP links are ignored), or a table with `host`
and `port` columns. A preview shows what will be imported; skipped lines are listed by number only,
duplicates are left out, and the import saves all of them or none. Each capture picks a proxy (or none) on the Capture screen, next to Save to, starting from the
default proxy. Passwords are encrypted with the
OS secret store and are never shown again or exported. Each proxy shows where it exits, with the
country's flag: Test (and saving a new or changed proxy) asks ipinfo.io, through that proxy, for
its exit region, so the service sees only the proxy's address, never yours. The flags are from
`flag-icons` (MIT). The list shows the two-letter country code, with the full place and exit IP on hover. Beside
it, the last test (by hand, or the check after a proxy is added, edited or imported) shows as an
icon and, when it connected, the time it took; hover for the full result, click to copy it.
The list is paged (10, 25 or 50 per page) and has the same search as the pickers; a new or
imported proxy opens the page it lands on. Tick proxies (or a whole page, then "Select all") to
delete many, or all, at once.
Wherever a proxy is picked (the Capture screen, the default proxy), the list has a search box
that matches the name, address, protocol, username, country code or name, region, city and exit IP.
Each capture records the proxy it went through (name, address and exit country, never the
credentials), so it stays readable after the proxy is renamed or deleted: the job page shows it
(or "No proxy") next to the start time, History shows it under the capture's type, the copied
summary includes it, and the job log starts with it. Captures made before 2.0.5 show their saved proxy if
it still exists, or "Saved proxy" (not recorded) if it was deleted.
The single proxy of 2.0.3 and earlier becomes the first saved proxy.

**Uniqueize** takes site folders and `.zip` archives, each with an `index.html`: add them with
Add folders / Add archives, several at once, or drop them anywhere on the screen. Each is checked
before the run and refused with its reason when `index.html` is missing, an archive is damaged,
password-protected or not a `.zip`, a site holds more than 20,000 files or 512 MB, an archive
entry points outside the archive, a folder contains links (symlinks, junctions; they are never
followed), or a site lies inside another listed folder. Every run marks each `index.html`
(random `data-coz`-style attributes, `coz-123`-style classes on containers that have a class,
1–3 small inline scripts), keeps the first unchanged page as `index-original.html`, and gives
folders and media files a random suffix (`img` → `img-coz-123`), rewriting the links to them in
every HTML and CSS file; a stale link to an earlier name is repaired only when one file matches.
Optional: the colour micro-shift in inline styles and Latin↔Cyrillic look-alike characters. The
collapsed Advanced section, saved in presets, sets the excluded folders (copied byte for byte;
`send` by default), the extra attribute chance (30 %), the file types to rename and the names
never renamed (`favicon.ico`). A folder becomes `<name>-unique` and an archive
`<name>-unique.zip` (a result processed again gets a second `-unique`, so it never takes another
result's name). Each copy is saved next to its own site, also when the sites are in different
folders, unless one folder (outside the sites) is chosen in Save to; clearing the field goes back
to next to each site.
The Save as column shows each result's name; click it to choose another (an archive keeps
`.zip`), and names a system can't write or that clash with a site or another result are
flagged before the run;
Replace it or Add a number decides what happens to an earlier result; new jobs start with the
choice in Settings → Uniqueize (a setting, not part of presets, so applying a preset keeps it). A chosen name that already exists is flagged under it, and replacing it is confirmed first. The originals are never
changed, and each result is written under a temporary name and then moved into place. 2.0.6
replaced the per-file transforms with these site steps and removed the experimental AI text
rewrite; older presets keep their colour and look-alike choices. On the job page each site's row shows its
copy, size and status (or why it failed), with Preview and Open; an archive copy is previewed from a
temporary unpacked folder that is deleted when the preview closes. Preview next to Re-run opens
one window that lists every copy of the job. A job made from one site has an Open folder that opens
the copy itself (an archive is shown selected in its folder); with several sites Open folder opens
the folder they were saved to. Copies saved next to sites in different folders have no single
folder, so the job has no Open folder: each copy is opened from its row.

**Presets**: Capture and Uniqueize each have a built-in **Default** preset with the standard
options. It can't be changed or deleted, so going back to it is one click in the screen's Preset
menu. Settings → Capture and Settings → Uniqueize list the presets: create one (it starts as a copy
of Default), duplicate, edit its name and options, delete it, and choose which preset new jobs
start with. On the screens, changing an option keeps the preset selected and marks it "edited";
the menu then offers Revert to the preset and, for your own presets, Update it with the current
options, next to Save as preset. Defaults set in 2.0.4 settings become a "My defaults" preset.

**No menu bar**: the window has no File, Edit, View or Window menu on Windows and Linux. Zoom
stays on Ctrl `=`, Ctrl `-` and Ctrl `0`; in development builds F12 and Ctrl+Shift+I open the
developer tools. macOS keeps the app, Edit and Window menus in the system menu bar, so Cmd+C/V,
Cmd+Q and Cmd+W work.

**Release notes for 2.0.0 on macOS** must tell users of 1.x to delete the old app
(`com.timonpx.scrapper`) themselves: it has a different bundle ID, so 2.0 installs beside it.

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
- [x] Phase 10 — Packaging and release (electron-builder for NSIS / dmg + zip / deb + AppImage with fuses read back after packaging, signing and notarisation from CI secrets, legacy 1.x uninstall prompt on Windows; electron-updater with start-up and 6-hourly checks, background download, sidebar dot and Restart to install; tag-triggered draft release workflow; packaged-app smoke test; update 2.0.0 → 2.0.1 verified locally against a generic feed; "Interrupted" status for jobs cut off by a crash); E2E journeys 11–12
- [x] Phase 11 — Hardening (performance pass: lazy core behind an IPC gate, deferred engine host, bundled main dependencies, minified renderer — warm start-up ≈ 0.74 s, cold ≈ 0.95 s, kitchen-sink-200 in 5.5 s, uniqueize 0.47 s / 6.3 s, no long tasks, 378 MB peak; coverage thresholds in CI; security checklist verified in E2E (web preferences, bridges, enforced CSP, popups in place, isolated partitions, denied permissions) with the audit clean of high and critical issues; axe sweep of every screen, dialog and tab in both themes, reduced motion, keyboard fixes; docs: ARCHITECTURE, RELEASING, VERIFICATION). Remaining release-gate items need the signing secrets: the signed draft release and the N→N+1 install (see `docs/RELEASING.md`)
- [x] 2.0.6 (released as 2.1.0-beta.1) — Site uniqueizer (folders and .zip archives with index.html, several per job; markup rules, folder and media renames with link rewriting, index-original.html backup; safe archive and folder reading; Advanced settings in presets; AI text rewrite removed); acceptance checks 1–8 green, E2E journey 6
- [x] 2.2.0 — Localization (11 languages from one shared catalog in main and every window, live switching, English fallback, CLDR plurals, `Intl` formatting, translated errors by key, logical CSS for right-to-left, Windows installer in the same languages; `pnpm i18n:check` in CI; language switch and restart persistence in E2E)

## Screenshot baselines

Shell baselines live in `e2e/tests/__screenshots__/<platform>/`. Missing baselines are written on the first `pnpm e2e` run and compared on every run after that. After an intended visual change, delete the affected PNGs (or run `pnpm e2e -- --update-snapshots`) and review the new images before committing.

## Golden files

Engine golden files live in `packages/engine/test/golden/**`. After an intended output change, run
`pnpm test:update-golden` and review the diff before committing.
