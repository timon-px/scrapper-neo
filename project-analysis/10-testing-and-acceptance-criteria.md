# 10 — Testing Strategy & Acceptance Criteria

The previous product had **no automated tests**. The new product MUST ship with the suite below, and CI blocks merges on failure.

---

## 1. Test pyramid and tools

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

## 2. Fixture sites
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

## 3. Unit test inventory (minimum)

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

## 4. Integration scenarios (must pass)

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

## 5. E2E journeys (Playwright, all three OS)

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

## 6. Non-functional verification

| Check | Method | Pass |
|---|---|---|
| Start-up | E2E measures from launch to the first interactive element (5 runs, median) | ≤ 2.0 s cold on CI-normalised hardware; ≤ 1.0 s warm |
| Scrape throughput | `kitchen-sink-200` fixture (200 assets, 25 MB) with a throttled server at 50 Mbit/s | ≤ 20 s |
| Uniqueize throughput | bench: a 1 MB file; 100 × 200 KB files | ≤ 1 s; ≤ 15 s |
| UI responsiveness | Playwright trace during an I-1-sized job: long tasks in the renderer | none > 50 ms |
| Memory | process metrics during the big job | ≤ 600 MB |

## 7. Security verification checklist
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

## 8. Definition of Done (release gate)
The new application is complete when:
1. Every feature in the functional specification is implemented and its acceptance criteria pass.
2. All unit, integration, IPC, DB and E2E suites pass on Windows, macOS and Linux CI. Coverage thresholds are met.
3. The axe scans report 0 serious or critical issues. Keyboard-only journeys pass.
4. The non-functional targets are met.
5. The security checklist is fully checked.
6. Signed installers are produced by the release workflow for all targets, and auto-update from version N to N+1 is verified once.
7. The Uniqueizer edition is built and passes journey 11.
8. The README documents the dev setup, scripts, architecture, the edition build, and the release and signing secrets.
