# Verification

Final verification (PART 13 of the specification) as of 2026-12-22, on Windows 11 (x64). Test
names are given as `file › title`; unit and integration paths are relative to the package's
`test/` folder, E2E paths to `e2e/`. Items that need the release secrets or a published release
are marked **pending (release)**.

> **Reading this later.** This is a dated record, not the current state; its evidence is left as it
> was. Known differences since: the Uniqueizer edition, the AI text rewrite, the per-file uniqueize
> transforms and the Experimental settings section were removed, so their tests are gone; the
> moderate `css-what` advisories were cleared on 2026-12-24; "2.0.6" was released as 2.1.0-beta.1.

## Summary

| #   | Item                     | Result                                                                                                       |
| --- | ------------------------ | ------------------------------------------------------------------------------------------------------------ |
| 1   | Functional coverage      | Every PART 4 feature implemented; every PART 7 acceptance criterion mapped to passing tests (below)          |
| 2   | Parity                   | All parity rules covered by unit or golden tests                                                             |
| 3   | Workflow (journeys 1–12) | Pass on Windows, macOS and Linux (GitHub Actions run 50950987137)                                            |
| 4   | Architecture             | Pass                                                                                                         |
| 5   | Data                     | Pass                                                                                                         |
| 6   | API (IPC)                | Pass                                                                                                         |
| 7   | UI                       | Pass; light and dark baselines at 900 and 1280 px reviewed                                                   |
| 8   | Accessibility            | axe: 0 serious or critical; keyboard journey passes; reduced motion verified                                 |
| 9   | Performance              | All targets met (numbers below)                                                                              |
| 10  | Security                 | All 10 checklist items ticked                                                                                |
| 11  | Release                  | Draft `v2.0.0` built and checked on all OSes (unsigned); signing and the N→N+1 install **pending (release)** |
| 12  | Docs                     | README, ARCHITECTURE.md, DECISIONS.md, RELEASING.md, this file                                               |

### Test runs

| Command                                             | Result                                                                                               |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `pnpm lint`                                         | 0 problems (zero warnings allowed)                                                                   |
| `pnpm typecheck`                                    | 0 errors in every package                                                                            |
| `pnpm format:check`                                 | All files formatted                                                                                  |
| `pnpm test:coverage`                                | 41 files, 624 tests passed; thresholds met (see Coverage)                                            |
| `pnpm build`                                        | App built                                                                                            |
| `pnpm e2e`                                          | 28 tests passed (journeys 1–10 and 12, I-11/I-12/I-18 in the app, axe sweeps, screenshots, security) |
| `pnpm perf` / `pnpm perf:e2e`                       | 3 and 2 tests passed (see Performance)                                                               |
| `pnpm audit --prod`                                 | 3 moderate, 0 high, 0 critical                                                                       |
| `pnpm dist:dir` + `verify:fuses` + `smoke:packaged` | "Fuses OK", "Smoke test OK" (Windows, Full)                                                          |

### Coverage

V8 coverage over `**/src/**` (Electron-only entry files excluded, see DECISIONS). The All and `uniqueize/` rows were measured again for 2.0.6 (2026-12-23):

| Scope                | Lines  | Branches | Threshold                                                                            |
| -------------------- | ------ | -------- | ------------------------------------------------------------------------------------ |
| **All**              | 92.0 % | 84.6 %   | 85 % lines                                                                           |
| engine `url/`        | 97.2 % | 100 %    | 90 % lines and branches                                                              |
| engine `fs/names.ts` | 100 %  | 95.2 %   | 90 % lines and branches                                                              |
| engine `assets/`     | 100 %  | 98.2 %   | 90 % lines and branches                                                              |
| engine `css/`        | 100 %  | 96.4 %   | 90 % lines and branches                                                              |
| engine `html/`       | 97.2 % | 93.1 %   | 90 % lines and branches                                                              |
| engine `uniqueize/`  | 96.8 % | 88.2 %   | 90 % lines and branches, measured over url, assets, css, html and uniqueize together |
| engine `net/`        | 88.1 % | 91.1 %   | —                                                                                    |
| engine `scrape/`     | 91.9 % | 80.2 %   | —                                                                                    |
| contracts            | 100 %  | 100 %    | —                                                                                    |
| desktop main         | 93.8 % | 85.9 %   | —                                                                                    |
| desktop renderer     | 81.3 % | 70.7 %   | —                                                                                    |

## 1. Functional coverage

### Features (PART 4)

| ID       | Implementation                                                                    | Main tests                                                                                                                                                                 |
| -------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NET      | `packages/engine/src/net`                                                         | `unit/net.test.ts` (22 tests), `integration/scrape.test.ts` › proxy scenarios                                                                                              |
| SCR      | `packages/engine/src/{url,html,css,assets,fs,scrape}`                             | `integration/scrape.test.ts` (I-1…I-14), `unit/{url,html,css,names}.test.ts`, E2E journeys 2, 3, 5                                                                         |
| FLT      | `packages/engine/src/html/filters.ts`, `filters/defaults.ts`                      | `unit/html.test.ts` › filters, `integration/scrape.test.ts` › I-9                                                                                                          |
| CAP      | `apps/desktop/src/main/capture`, `renderer/features/capture-window`               | `main/capture.test.ts`, `renderer/capture-toolbar.test.tsx`, E2E `interactive.spec.ts` (journey 4, CAP-1, CAP-2)                                                           |
| UNQ      | `packages/engine/src/uniqueize`, `renderer/features/uniqueize`                    | `unit/uniqueize.test.ts`, `integration/uniqueize.test.ts` (acceptance checks 1–8), `integration/uniqueize-limits.test.ts`, `renderer/uniqueize.test.tsx`, E2E journey 6    |
| JOB      | `apps/desktop/src/main/jobs`, `after-job.ts`                                      | `main/jobs.test.ts`, `main/after-job.test.ts`, E2E journeys 5 and 12                                                                                                       |
| HIS      | `main/jobs`, `main/db`, `renderer/features/{history,job}`                         | `main/db.test.ts`, `main/jobs.test.ts`, `renderer/{history,job}.test.tsx`, E2E journey 8, I-18                                                                             |
| SET      | `main/services/settings.ts`, `transfer.ts`, `renderer/features/settings`          | `main/services.test.ts`, `renderer/settings.test.tsx`, E2E journey 7                                                                                                       |
| FLT-EDIT | `main/services/filters.ts`, settings Filters section                              | `main/services.test.ts` › filters, E2E journey 7                                                                                                                           |
| PRE      | `main/services/presets.ts`, `renderer/features/presets`                           | `main/services.test.ts` › presets, `renderer/settings.test.tsx` › renames presets and shows the duplicate-name error                                                       |
| PRV      | `apps/desktop/src/main/preview`, `renderer/features/preview-window`               | `main/preview.test.ts`, `main/preview-controller.test.ts`, `main/preview-sites.test.ts`, `renderer/preview-toolbar.test.tsx`, E2E `preview.spec.ts` and journey 6 (copies) |
| ONB      | `renderer/features/shell` (first-run notice)                                      | `renderer/shell.test.tsx` › blocks the app until Get started, E2E journey 1                                                                                                |
| CMD      | `renderer/features/shell/CommandPalette.tsx`, `lib/shortcuts.ts`                  | `renderer/shell.test.tsx` › palette, shortcuts, sheet; E2E journey 9                                                                                                       |
| OBS      | `main/logger.ts`, `redaction.ts`, `log-rotation.ts`                               | `main/logging.test.ts`                                                                                                                                                     |
| REL      | `.github/workflows/{ci,release}.yml`, `electron-builder.config.cjs`, `updates.ts` | `main/updates.test.ts`, `renderer/updates.test.tsx`, `pnpm verify:update`, packaged smoke test                                                                             |

Removed items (splash screen, Chrome/Selenium/extension, hard-coded service URLs, maximum window
size) are absent.

### Acceptance criteria (PART 7)

| Criterion              | Tests                                                                                                                                                                                                                                                                                                                                                                                |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| NET-1                  | `unit/net.test.ts` › sends the configured headers (NET-1); omits Referer when sendReferer is false                                                                                                                                                                                                                                                                                   |
| NET-2                  | `unit/net.test.ts` › follows redirects and records the final URL (NET-2); stops after 10 redirects                                                                                                                                                                                                                                                                                   |
| NET-3                  | `unit/net.test.ts` › times out with a retryable NETWORK_ERROR; cancels in-flight requests within 1 s (AC 4)                                                                                                                                                                                                                                                                          |
| NET-4                  | `unit/net.test.ts` › never exceeds maxPerHost concurrent requests (AC 5)                                                                                                                                                                                                                                                                                                             |
| NET-5                  | `unit/net.test.ts` › retry helpers; retries a 503 then succeeds; honours Retry-After up to 10 s                                                                                                                                                                                                                                                                                      |
| NET-6                  | `unit/net.test.ts` › fails with LIMIT_EXCEEDED from Content-Length; aborts a streamed download when the cap is exceeded                                                                                                                                                                                                                                                              |
| NET-7                  | `unit/net.test.ts` › HTTP proxy with Basic auth; SOCKS5 proxy; `integration/scrape.test.ts` › proxy scenarios                                                                                                                                                                                                                                                                        |
| NET-8                  | `unit/net.test.ts` › reports a failed TLS handshake as "Secure connection failed" (NET-8)                                                                                                                                                                                                                                                                                            |
| NET-9                  | `unit/net.test.ts` › removes the .part file; leaves only the final file; does not write a file for a non-2xx status                                                                                                                                                                                                                                                                  |
| SCR-IN-1               | `unit/url.test.ts` (normalisation and messages), `main/ipc.test.ts` › validates inputs and the address (SCR-IN-1)                                                                                                                                                                                                                                                                    |
| SCR-IN-2               | `unit/names.test.ts` › checks that a directory exists and is writable; `unit/assets-fs-edges.test.ts` › checkDirectory                                                                                                                                                                                                                                                               |
| SCR-IN-3               | `contracts/jobs.test.ts` › accepts a valid scrape input; rejects computed styles in static mode                                                                                                                                                                                                                                                                                      |
| SCR-OUT-1              | `integration/scrape.test.ts` › names the job folder `<host>_<YYYYMMDD-HHmmss>`; names the folder after the final host                                                                                                                                                                                                                                                                |
| SCR-ASSET-1            | `integration/scrape.test.ts` › handles the import cycle and downloads shared assets once; writes one file per snapshot, sharing assets                                                                                                                                                                                                                                               |
| SCR-ASSET-2            | `unit/css.test.ts` › applies the precedence order                                                                                                                                                                                                                                                                                                                                    |
| SCR-ASSET-3/4          | `unit/names.test.ts` (12 naming tests); `unit/assets-fs-edges.test.ts` › classification and file names                                                                                                                                                                                                                                                                               |
| SCR-ASSET-5            | `integration/scrape.test.ts` › saves css2 as css/css2.css with fonts in fonts/; accepts a 2xx stylesheet with a non-CSS content type; `unit/names.test.ts` › infers missing extensions                                                                                                                                                                                               |
| SCR-ASSET-6            | `integration/scrape.test.ts` › reports each failure and keeps absolute URLs; is partial because one asset is missing                                                                                                                                                                                                                                                                 |
| SCR-POST-3             | `integration/scrape.test.ts` › strips integrity and crossorigin on localised resources                                                                                                                                                                                                                                                                                               |
| SCR-SAVE-2             | `integration/scrape.test.ts` › removes base, normalises charset; writes UTF-8 with a meta charset                                                                                                                                                                                                                                                                                    |
| FLT-1                  | `unit/html.test.ts` › removes matching elements case-insensitively and warns about bad selectors                                                                                                                                                                                                                                                                                     |
| FLT-2, FLT-3           | `unit/html.test.ts` and `unit/html-css-edges.test.ts` › filters (source and inline keywords, case-insensitive); `integration/scrape.test.ts` › I-9                                                                                                                                                                                                                                   |
| CAP-1…CAP-10           | `main/capture.test.ts` (tagged CAP-n), `renderer/capture-toolbar.test.tsx`, E2E `interactive.spec.ts` › journey 4, CAP-1, CAP-2                                                                                                                                                                                                                                                      |
| UNQ-IO-1               | `integration/uniqueize.test.ts` › validates folders and archives for the list; reading sources safely (zip slip, encryption, lying sizes, links); `integration/uniqueize-limits.test.ts`                                                                                                                                                                                             |
| UNQ-IO-2               | `unit/html.test.ts` › prefers the BOM; uses the meta prescan; `unit/html-css-edges.test.ts` › charset BOMs                                                                                                                                                                                                                                                                           |
| UNQ-IO-3               | `unit/uniqueize.test.ts` › adds -unique to folders and archives, never strips it, and uses a chosen name; claims chosen names first; `renderer/uniqueize.test.tsx` › renames copies in place                                                                                                                                                                                         |
| UNQ-IO-4               | `integration/uniqueize.test.ts` › replaces an earlier result or adds a number, as chosen; handles nested landings, PHP blocks and non-UTF-8 pages                                                                                                                                                                                                                                    |
| UNQ-IO-5               | `unit/uniqueize.test.ts` › never picks a source, a folder holding a source, or a taken name                                                                                                                                                                                                                                                                                          |
| UNQ-RUN-1              | `integration/uniqueize.test.ts` › reports a site without index.html and carries on with the others                                                                                                                                                                                                                                                                                   |
| UNQ-RUN-2              | `integration/uniqueize.test.ts` › writes a folder next to a folder and an archive next to an archive (monotonic progress)                                                                                                                                                                                                                                                            |
| UNQ-RUN-3              | `integration/uniqueize.test.ts` › fails with the first error when nothing could be uniqueized; stops when cancelled and keeps finished sites                                                                                                                                                                                                                                         |
| Site steps             | `unit/uniqueize.test.ts` › markup rules, names, rewriteReference; `integration/uniqueize.test.ts` › acceptance checks 1–8                                                                                                                                                                                                                                                            |
| Kept options           | `unit/uniqueize.test.ts` › kept options: colour micro-shift and look-alike characters; `integration/uniqueize.test.ts` › applies them only to index.html                                                                                                                                                                                                                             |
| JOB-1                  | `main/jobs.test.ts` › runs at most maxConcurrentJobs; the third starts when one finishes (JOB AC 1)                                                                                                                                                                                                                                                                                  |
| JOB-2                  | `contracts/jobs.test.ts` › follows the JOB-2 state machine; `main/jobs.test.ts` › allows exactly the listed transitions                                                                                                                                                                                                                                                              |
| JOB-3                  | `unit/css.test.ts` › maps stages to ranges and never decreases; `main/jobs.test.ts` › throttles progress to ≤ 10/s                                                                                                                                                                                                                                                                   |
| JOB-4                  | `main/jobs.test.ts` › cancels queued and running jobs; cancels a running capture within 1 s (JOB AC 2); E2E journey 5                                                                                                                                                                                                                                                                |
| JOB-5                  | `main/jobs.test.ts` › marks unfinished jobs interrupted after a restart; E2E journey 12                                                                                                                                                                                                                                                                                              |
| JOB-6                  | `main/after-job.test.ts` (6 tests)                                                                                                                                                                                                                                                                                                                                                   |
| JOB-7                  | `main/ipc.test.ts` › app.* (openPath answers "This folder was moved or deleted.")                                                                                                                                                                                                                                                                                                    |
| HIS-1                  | `main/db.test.ts` › lists newest first with search, filters and cursor pagination; `renderer/history.test.tsx`; journey 8                                                                                                                                                                                                                                                            |
| HIS-2                  | `main/ipc.test.ts` › jobs.*; `renderer/job.test.tsx` (detail, assets and log tabs)                                                                                                                                                                                                                                                                                                   |
| HIS-3…HIS-6            | `main/jobs.test.ts` (tagged HIS-3…HIS-6), `renderer/job.test.tsx`, `renderer/uniqueize.test.tsx`, E2E journey 8, I-18                                                                                                                                                                                                                                                                |
| SET, PRE, FLT-EDIT ACs | `main/services.test.ts` (tagged SET AC 1–2, PRE AC 1–2, FLT-EDIT AC 2), E2E journey 7                                                                                                                                                                                                                                                                                                |
| Saved proxies          | `contracts/proxy.test.ts` (proxy strings), `contracts/proxy-import.test.ts` (lists, Octo Browser CSV, tables), `main/services.test.ts` › saved proxies (incl. migration of the 2.0.3 proxy), `main/jobs.test.ts`, `main/ipc.test.ts` › proxies.* (incl. copy), `renderer/settings.test.tsx` (incl. string + copy, grouped nav), `renderer/capture.test.tsx`, E2E journey 7 and CAP-1 |
| No menu bar            | `main/menu.test.ts` (menu per platform, zoom and devtools keys), E2E `launch.spec.ts` (no menu on Windows/Linux, zoom shortcuts)                                                                                                                                                                                                                                                     |
| Window frame           | `main/windows.test.ts` (title bar per platform and theme); screenshots in both themes                                                                                                                                                                                                                                                                                                |
| Proxy region           | `engine/diagnostics.test.ts` › proxy geolocation, `main/ipc.test.ts` › proxies.test finds where a saved proxy exits, `renderer/settings.test.tsx` › shows where each proxy exits, E2E journey 7                                                                                                                                                                                      |
| Presets                | `main/services.test.ts` › built-in Default lock, single starting preset, reserved name, 2.0.4 defaults adoption; `contracts/settings.test.ts` › presets; `renderer/settings.test.tsx` › Settings → Capture (view, duplicate, start) and edit/delete; `renderer/capture.test.tsx` › edited preset Revert/Update; E2E `screens.spec.ts`                                                |
| Proxy list status      | `renderer/settings.test.tsx` › shows where each proxy exits, and checks a proxy after it is added or edited; `renderer/settings.test.tsx` › tests saved proxies and unsaved fields; E2E journey 7                                                                                                                                                                                    |
| Proxy search, paging   | `renderer/components.test.tsx` › pagination, proxy search; `renderer/capture.test.tsx` › starts with the default proxy and captures through the one chosen; `renderer/settings.test.tsx` › pages the saved proxies, › searches the saved proxies and deletes the selected ones; `main/ipc.test.ts` › proxies (deleteMany)                                                            |
| PRV                    | `main/preview.test.ts`, E2E `preview.spec.ts`                                                                                                                                                                                                                                                                                                                                        |
| ONB-1                  | `renderer/shell.test.tsx` › blocks the app until Get started and saves the choices; E2E journey 1                                                                                                                                                                                                                                                                                    |
| CMD-1                  | `renderer/shell.test.tsx` › opens the command palette with Ctrl+K and runs an entry; E2E journey 9                                                                                                                                                                                                                                                                                   |
| OBS-1                  | `main/logging.test.ts` (redaction, rotation)                                                                                                                                                                                                                                                                                                                                         |
| REL-1                  | `.github/workflows/ci.yml`, one job per OS (lint, typecheck, format, coverage, build, audit, perf, E2E, packaged smoke on 3 OSes; also weekly, and on every release commit, where the release build does the packaging)                                                                                                                                                              |
| REL-2, REL-3           | `.github/workflows/release.yml` (builds only after the full CI passes on the tag); **pending (release)**: first tagged run with secrets                                                                                                                                                                                                                                              |
| REL-4                  | `main/updates.test.ts` (6 tests), `renderer/updates.test.tsx`, `pnpm verify:update`                                                                                                                                                                                                                                                                                                  |

Integration scenarios I-1…I-18 are named in `integration/scrape.test.ts` (I-1…I-14),
`integration/uniqueize.test.ts` (I-15…I-17, file scenarios that the site acceptance checks 1–8
replace since 2.0.6) and `integration/retry.test.ts` (I-18); I-11, I-12 and
I-18 also run through the app in E2E.

## 2. Parity

| Rule                                      | Test                                                                                                                       |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Folder and page naming                    | `integration/scrape.test.ts` › names the job folder; golden tree (`test/golden/**`)                                        |
| `_n` name suffixes                        | `unit/names.test.ts` › is unique per folder, case-insensitively, with _n suffixes                                          |
| Filter list contents                      | `main/services.test.ts` › seeds the built-in lists once; `unit/html.test.ts` › filters                                     |
| Uniqueizer constants                      | `unit/uniqueize.test.ts` › is deterministic with a seed and respects ranges                                                |
| Markup rules and renames                  | `unit/uniqueize.test.ts` › markup rules, names; `integration/uniqueize.test.ts` › acceptance checks 1–8                    |
| Homoglyph table                           | `unit/uniqueize.test.ts` › maps the table in both directions; is an involution (property)                                  |
| `-unique` suffix                          | `unit/uniqueize.test.ts` › adds -unique to folders and archives without piling it up                                       |
| Default "same folder as the first input"  | `renderer/uniqueize.test.tsx` › checks dropped folders and archives, follows the first site and submits only ready ones    |
| Overwrite as the default collision policy | `integration/uniqueize.test.ts` › replaces an earlier result or adds a number, as chosen                                   |
| Ctrl/Cmd+B capture shortcut               | `main/capture.test.ts` › the Ctrl/Cmd+B shortcut takes a snapshot                                                          |
| Close-without-capture fallback            | `main/capture.test.ts` › Finish with 0 snapshots captures the current page first; E2E journey 4 › closing with 0 snapshots |

## 3. Workflow

`pnpm e2e` on Windows: 29 passed, among them journeys 1–12 (`shell`, `capture`, `interactive`,
`uniqueize`, `settings`, `history`, `keyboard`, `theme`, `edition`, `recovery` specs). The CI
`e2e` job runs the same suite on `windows-latest`, `macos-latest` and `ubuntu-latest` (under
`xvfb-run`): all green in run 50950987137, together with the check job (lint, typecheck, format,
coverage thresholds, build, edition check, audit, engine performance) and the packaged smoke test
on all three OSes (both editions at the time; the Uniqueizer edition was removed later). On Linux, proxy authentication in the capture window is not
checked (no usable secret store on the runner; see DECISIONS); the discard journey has passed on
its retry twice there.

## 4. Architecture

- The engine has no imports from `electron` or `react`: ESLint `no-restricted-imports` in
  `eslint.config.js` and `unit/architecture.test.ts` › has no imports from electron or react.
- The renderer has no Node access: E2E `security.spec.ts` checks every window's web preferences
  (`sandbox`, `contextIsolation`, no `nodeIntegration`) and that only the bridge (`api`,
  `captureApi` or `previewApi`) is exposed, with exactly `invoke`, `on`, `pathForFile` and
  `platform`.
- Every IPC channel is in the contract map and validated: `main/ipc.test.ts` › registers a handler
  for every channel of the contract; rejects unknown channels; one invalid-input test per group.

## 5. Data

- Migrations: `main/db.test.ts` › migrates an empty file database up, sets pragmas, and is
  idempotent; rolls back every pending migration when one fails; bundles the migrations in order.
- Cascades: `main/db.test.ts` › cascades deletes to outputs, assets and logs, and nulls lineage.
- Secrets: `main/services.test.ts` › stores secrets encrypted and never returns them (SET AC 2);
  reproduces presets and filters on a clean profile, without secrets (export);
  `main/logging.test.ts` › replaces every known secret, also URL-encoded, with `***`;
  `contracts/settings.test.ts` › never exposes secrets in public settings.

## 6. API (IPC)

`main/ipc.test.ts` covers every channel: valid and invalid input per channel group (`app.*`,
`dialog.*`, `validate.*`, `settings.*`, `filters.*`, `presets.*`, `jobs.*`), the parameterised
sender rejection for all channels (`%s rejects a sender that is not the app renderer`), capture
and preview channels from their toolbars only. `main/preview.test.ts` and `main/capture.test.ts` cover the toolbar
channels.

## 7. UI

- Every screen exists with its loading, empty and error states: renderer tests per feature
  (`renderer/{capture,job,uniqueize,history,settings,shell}.test.tsx`), including the
  first-run empty state, error boundaries and the blocking start-up error screen (E2E
  `shell.spec.ts` › a database that cannot be opened shows the start-up error screen).
- Screenshot baselines in `e2e/tests/__screenshots__/win32/`, all reviewed: shell, Settings →
  General, Uniqueize, empty History and Settings → Filters at 900 and 1280 px in light and dark,
  plus the theme journey. The output path and the version are masked.

## 8. Accessibility

- axe (WCAG 2.2 A/AA rules): E2E `screens.spec.ts` › axe: every screen, dialog and tab in light and
  dark has no serious or critical issue. It covers Capture, Uniqueize, History, all 8 settings
  sections, the job's Pages, Assets and Log tabs, the command palette, the shortcut sheet and the
  preview toolbar; `shell.spec.ts` covers the shell and first-run notice; renderer tests run axe
  on the components. The sweep found 3 issues, all fixed: low contrast of the homoglyph warning
  text, log timestamps and the `debug` label.
- Keyboard: E2E journey 9 (journeys 2 and 6 without a mouse). The sweep also found that the
  shortcut sheet needed two Esc presses (focus landed on the Close button and opened its tooltip);
  fixed and covered by `renderer/shell.test.tsx` › shows the shortcut sheet with ? (Escape closes it).
- Reduced motion: E2E `screens.spec.ts` › reduced motion: animations and transitions shrink to 1 ms.
- Live regions: `renderer/job.test.tsx` › announces the stage (`aria-live="polite"`).

## 9. Performance

Development machine (Windows 11, x64), production build. `pnpm perf` (engine) and
`pnpm perf:e2e` (app):

| Check                                                               | Result                                                                              | Target       |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------ |
| Start-up, cold (median of 5)                                        | 950 ms (runs 877–980)                                                               | ≤ 2.0 s      |
| Start-up, warm (median of 5)                                        | 737 ms (runs 646–810)                                                               | ≤ 1.0 s      |
| Scrape `kitchen-sink-200` at 50 Mbit/s (engine)                     | 5.47 s for 200 assets, 24.3 MB (line-rate floor 4.1 s); engine peak RSS 274 MB      | ≤ 20 s       |
| Same capture through the app UI                                     | 6.6–7.9 s                                                                           | —            |
| Uniqueize a site with a 1 MB page (colour shift and look-alikes on) | 0.69 s                                                                              | ≤ 1 s        |
| Uniqueize 100 sites with a 200 KB page                              | 11.96 s                                                                             | ≤ 15 s       |
| Renderer long tasks during the big job and its Assets tab           | none > 50 ms                                                                        | none > 50 ms |
| Memory, all processes, peak during the big job                      | 378 MB private bytes (working set 620 MB); idle 134 MB private (366 MB working set) | ≤ 600 MB     |

Notes: start-up includes Playwright's launch overhead. Memory is judged by private bytes, because
the Windows working set counts the shared Chromium DLL pages once per process (see DECISIONS).
About 1 run in 6 showed one unattributed long task (80–115 ms, no script ≥ 5 ms) during the
download; the suite retries once and prints the long animation frames (see DECISIONS).

**For 2.2.0 (2026-12-27, same machine, `pnpm perf:e2e`):** start-up cold 887 ms and warm 790 ms (medians of 5); the
200-asset capture through the UI 6.6 s; no long task over 50 ms; peak memory 387 MB private bytes
(641 MB working set). The first run failed: opening the Assets tab froze the window for about
140 ms in every run (none in 2.1.5), because each table cell was measured on mount. Rows now do
that near the view. On the fixed code 12 of 13 runs were clean; one showed 155 and 114 ms during and just
after the download, not seen again in the 9 runs that followed.

Phase 11 start-up work: warm start-up was 1.15 s before (lazy core chunk, IPC gate, deferred
engine host, lazy diagnostics, minified renderer, bundled main dependencies).

## 10. Security (PART 10 §7)

- [x] **All windows sandboxed, context-isolated, no Node; the preload exposes only the API.**
      E2E `security.spec.ts` (every `webContents`: `sandbox`, `contextIsolation`, no
      `nodeIntegration`, `webSecurity`; bridges limited to `api` / `captureApi` / `previewApi`
      with 4 keys; page views have no bridge); `launch.spec.ts`.
- [x] **CSP present, no `unsafe-eval`.** `main/security.test.ts` › packaged builds get the
      production CSP without unsafe-eval or inline scripts; E2E `security.spec.ts` injects an
      inline script and a string timer in each app page: both blocked with a `script-src 'self'`
      violation.
- [x] **Navigation guards.** `main/security.test.ts` › blocks navigation away from the bundle and
      denies new windows; E2E `security.spec.ts` (a `window.open` from the captured page loads in the same view, no new window).
- [x] **IPC validated with Zod and sender-checked.** `main/ipc.test.ts` › rejects a sender that is
      not the app renderer (every channel); capture channels accept only the capture toolbar;
      `main/preview.test.ts` › the preview toolbar cannot call app channels.
- [x] **`app.openPath` rejects paths outside the allowed set.** `main/ipc.test.ts` › allows opening
      recorded job outputs; app.*.
- [x] **Secrets encrypted, absent from `settings.get`, logs and exports.** See section 5.
- [x] **Fuses set.** `pnpm verify:fuses full` → "Fuses OK" (RunAsNode, NODE_OPTIONS and CLI inspect off;
      embedded ASAR integrity validation and only-load-from-ASAR on); run again in the
      release workflow for every package.
- [x] **`pnpm audit --prod`: no high or critical.** 3 moderate (`css-what` via `cheerio-select` /
      `css-select`; the fix needs a major version cheerio does not support yet). `parse5` and
      `semver` raised by overrides. CI fails on high or critical.
- [x] **Capture and preview partitions in memory, permissions denied, downloads cancelled.**
      E2E `security.spec.ts` (page views not persistent, `will-download` listener present, every
      permission `denied` from inside the page); `main/preview.test.ts` › blocks and counts every
      remote request.
- [x] **Writes confined to the job folder.** `unit/names.test.ts` › never lets a URL-derived name
      escape the root (property); safeJoin refuses traversal; `main/preview.test.ts` › allows
      files inside the job folder only.

## 11. Release

| Item                                             | Status                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Release workflow (button or tag → checked draft) | Run 50966086105 for `v2.0.0` and run 50973919695 for `v2.0.1` (drafts in the public `scrapper-releases` feed repository): tests, six builds (fuses and start-up checked on each), one draft. From 2.0.2 the draft is in this repository                                                                                                                                                                                                                                                               |
| Draft release with all installers                | Draft `v2.0.0` has all 38 files (installers for both editions on 3 OSes, `.yml`, `.blockmap`) and notes; **unsigned**: signing **pending (release)**, needs the secrets                                                                                                                                                                                                                                                                                                                               |
| Fuses and packaged smoke test                    | Windows Full verified locally ("Fuses OK", "Smoke test OK"); CI packaged job on 3 OSes. Linux: from 2.1.1 CI starts the AppImage without libfuse2 and installs and starts the `.deb`; on 2026-12-24 the user confirmed the 2.1.1 AppImage opens on Ubuntu (2.1.0 failed: libfuse.so.2 missing). From 2.1.3 the deb installs the icon at the hicolor sizes (16 to 512 px; CI checks it); on 2026-12-25 the user confirmed the Ubuntu shortcut shows the new logo after the deb updated itself to 2.1.3 |
| Auto-update N → N+1                              | Verified by the user on 2026-12-22: an installed 2.0.0 found the published 2.0.1, downloaded it and restarted as 2.0.1 (Windows, unsigned). `pnpm verify:update` also passes locally. On 2026-12-24 the user reported every release from scrapper-neo (2.0.2 to 2.1.0, incl. the 2.1.0 betas) published and working fine, and an installed 2.0.5 updated itself to 2.1.0 through the scrapper-neo feed                                                                                                |

## 12. Docs

- `README.md`: setup, scripts (including perf and coverage), layout, packaging, release
  secrets, status.
- `docs/ARCHITECTURE.md`: process model, modules, data flow, security boundaries.
- `docs/DECISIONS.md`: every gap-filling decision, dated.
- `docs/RELEASING.md`: secrets, starting a release, draft review, the N→N+1 update check.
- `docs/VERIFICATION.md`: this file.
