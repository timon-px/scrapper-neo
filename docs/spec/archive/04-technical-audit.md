# 04 — Technical & Product Audit

**Priority scale:**

| Priority | Meaning |
|---|---|
| **Critical** | Corrupts output or blocks the core use case |
| **High** | Frequent wrong or broken output, or a major reliability, security or maintainability risk |
| **Medium** | Noticeable defect or debt |
| **Low** | Cosmetic or rare |

Each finding lists: description · impact · root cause · recommendation · priority. "→ NEW" names the requirement in the new specification that resolves it.

---

## 1. Correctness of output

| # | Finding | Impact | Root cause | Recommendation | Priority |
|---|---|---|---|---|---|
| A1 | **Large HTML/CSS truncated silently.** jsoup's default `maxBodySize` (2 MB) applies to the page and to CSS fetches. | Broken pages for heavy landing pages (inline base64 images, big bundles), with no error shown. | Library defaults not overridden. | Stream bodies with no truncation and enforce an explicit, configurable cap that **fails loudly**. → NEW SCR-FETCH-4 | **Critical** |
| A2 | **Failed asset downloads leave broken local references, and the job still reports success.** | The offline copy silently misses images, fonts or scripts. The user discovers it only after uploading. | `FilesProcessor` swallows errors after the attributes were already rewritten. | Two-phase pipeline (discover → download → rewrite). Failed assets keep their original absolute URL. Show an asset report and a "partial" job status. → NEW SCR-ASSET-6, JOB-STATUS | **Critical** |
| A3 | **Cross-page file collisions in multi-snapshot jobs.** Each snapshot has its own name registry but shares the folder, so `logo.png` from two different URLs overwrites itself. | Wrong images or styles on some pages. | `ProcessingContext` is per document. | One asset registry per **job**, deduplicated by URL; unique names per folder, case-insensitive. → NEW SCR-ASSET-3 | **High** |
| A4 | **SRI breaks localised CSS.** `integrity` and `crossorigin` are kept on rewritten `<link>` and `<script>`. | The browser refuses the modified stylesheet. Scripts with `crossorigin` can fail over `file://` [INFERRED]. | Not handled. | Strip `integrity` and `crossorigin` from every localised `link` and `script`. → NEW SCR-POST-3 | **High** |
| A5 | **Inline style parser corrupts declarations** (Uniqueizer). It splits on `[:;]` and rebuilds from a HashMap. | Changed cascade order (shorthand vs longhand), lost duplicate fallbacks, and mangled `url(https:…)` or `data:` values. | Naive string parsing. | Use a real CSS declaration parser (postcss + postcss-value-parser), change only colour tokens, keep order and `!important`. → NEW UNQ-T5 | **High** |
| A6 | **Character encoding mismatch.** Output is written as UTF-8 but the source `<meta charset>` (e.g. windows-1251) is kept. | Mojibake when the file is opened or served. | Writer encoding is not aligned with the declared charset [INFERRED]. | Decode correctly, always write UTF-8, and normalise or insert `<meta charset="utf-8">`. → NEW SCR-SAVE-2, UNQ-IO-4 | **High** |
| A7 | **HTTP error pages are scraped as success** (`ignoreHttpErrors(true)`). | A 404 or 403 page is captured and reported as "successfully parsed". | Intentional leniency without feedback. | Keep lenient capture but show the HTTP status as a warning in the job result. → NEW SCR-FETCH-3 | Medium |
| A8 | **Inline tracker keywords with uppercase never match** (`window.FB`, `fbPixel.push(`, `trackEvent(`, `trackPageView(`, `trackAnalytics(`). | Some trackers survive the filtering. | The haystack is lower-cased and the needles are not. | Case-insensitive match on both sides. → NEW FLT-3 | Medium |
| A9 | `?v=` appended after an existing query (`a.css?x=1?v=…`). | Malformed URL. Most servers ignore it, but it is wrong. | String concatenation. | URL-aware query manipulation (set/replace `v`). → NEW UNQ-T4 | Low |
| A10 | `isBase64` false positives (`src="image123"` is skipped). | Rare missed assets. | Base64 alphabet test on arbitrary strings. | Skip only by scheme (`data:`, `blob:`, `javascript:`, `about:`, `mailto:`, `tel:`, `#…`). → NEW SCR-HTML-5 | Low |
| A11 | `CleanName` depends on character order and ignores index 0. URLs ending in `/` produce an empty name while the attribute is already rewritten to `./assets/`. | Wrong file names, broken references. | Ad-hoc string cutting. | Deterministic file-name algorithm with a fallback name and extension inference from Content-Type. → NEW SCR-ASSET-4 | Medium |
| A12 | Stylesheets without `.css` in the file name (Google Fonts `css2?family=`) are never localised. | The page depends on the network for fonts. | Selection by file name. | Detect stylesheets by `rel~=stylesheet` and Content-Type. → NEW SCR-CSS-1 | Medium |
| A13 | `url()` regex requires a file extension and misses `url(/img?id=1)`, `image-set()` variants and similar. | Remote leftovers. | Regex-based parsing. | Use a CSS AST. → NEW SCR-CSS-3 | Medium |
| A14 | Driver mode resolves **all** snapshots against the **initial** URL's base URI, and the pre-fetch bypasses the proxy. | Wrong asset URLs after SPA navigation to other paths or domains. | Base URI computed once. | Use `location.href` at capture time for each snapshot. → NEW CAP-5 | High |
| A15 | Computed-styles mode loses rules from cross-origin stylesheets (`cssRules` throws), yet it removes their `<link>`s anyway when the name has `.css`. | Missing styles. | Browser security model not handled. | Record unreadable sheets and keep their `<link>` for normal processing. → NEW CAP-7 | Medium |
| A16 | `.php` is offered in the Uniqueizer chooser but probably rejected (Tika `text/x-php`). If accepted, the HTML parser would turn `<?php … ?>` into `<!--?php … ?-->`. | Users cannot uniqueize PHP landers, or would break them. | Inconsistent validation; HTML parsers do not understand PHP. | Protect PHP blocks with placeholders before parsing. → NEW UNQ-IO-3 | Medium |
| A17 | Comma-joined path text field (split on `,`). | Paths containing commas break. | The UI stores a list as a string. | Keep the list as structured data; show it as a file table. → NEW UNQ-UI | Medium |
| A18 | Uniqueizer `null` future when a file fails to parse, causing an NPE in `allOf`. `handleProcessingError` calls `getCause().getMessage()`, which can be null. | Whole batch fails with an unhelpful message. | Error handling returns `null` instead of a failed future. | Per-file result objects with their own status and error. → NEW UNQ-RUN-3 | Medium |
| A19 | Uniqueizer silently overwrites existing `*-unique.*` files, including outputs of same-named inputs from different folders in one batch. | Data loss. | No collision policy. | Collision policy setting (overwrite by default for parity, suffix within a batch). → NEW UNQ-IO-5 | Medium |
| A20 | Driver fallback can add a `null` snapshot if the browser closes before the first poll, leading to an NPE. | Crash-like error. | Missing null check. | Explicit "no snapshot" handling and a prompt on close. → NEW CAP-8 | Low |

## 2. Architecture & maintainability

| # | Finding | Impact | Recommendation | Priority |
|---|---|---|---|---|
| B1 | **No automated tests at all.** | Regressions undetected. Each finding above went unnoticed. | Pure engine package with unit, integration (fixture sites) and E2E tests. → NEW §Testing | **High** |
| B2 | Core layer depends on JavaFX (`DoubleProperty`, `Platform.runLater`). | The core cannot be reused (CLI or server) or tested headless. | UI-free engine emitting progress events. → NEW ARCH-2 | Medium |
| B3 | Mixed async model: nested `CompletableFuture`s on the common pool, ad-hoc executors, an executor per request, and recursive polling. | Hard to reason about, no cancellation, risk of stack growth. | One job runner with `AbortSignal`, a bounded queue and structured concurrency. → NEW JOB-* | Medium |
| B4 | Three different HTTP stacks (jsoup with a UA, jsoup without a UA, Java HttpClient without a UA) and the proxy applied only to one. | Inconsistent behaviour against bot protection; the proxy is useless. | A single network client with shared UA, proxy, timeouts, retries and concurrency limits. → NEW NET-* | High |
| B5 | Unbounded download parallelism. | Rate limiting, 429s, socket exhaustion on big pages. | Global and per-host concurrency caps with retry and backoff. → NEW NET-4 | Medium |
| B6 | Undeclared Guava dependency (it arrives through Selenium). The `uniqueizer-only` branch had to add it explicitly. | Build breaks when Selenium is removed or scoped differently. | Declare every direct dependency. | Medium |
| B7 | Configuration baked into resources (filter lists, User-Agent, API URL, `{offer}` literal). | Every change needs a rebuild and release. | User settings with defaults seeded from a data file. → NEW SET-*, FLT-* | Medium |
| B8 | Static mutable fields in controllers (`static List<Node> disableNodes`). | Hidden coupling. | Component state. | Low |
| B9 | Duplicated code: favicon and stylesheet helpers in three classes, near-identical controllers, two identical `ProcessingOptions` patterns. | Drift. | Shared components and hooks. | Low |
| B10 | Dead code: `main-view-backup.fxml`, `ResolveDirectory`, `ExtractResource`, the `GetDocuments(url, proxy)` path, `DriverProxyManager(host, port)`, `CapturePageWorker.ShouldProcessCss`. | Noise. | Don't port. | Low |
| B11 | Non-idiomatic naming (C#-style `PascalCase` methods), mixed-language comments. | Onboarding friction. | Use the language's conventions in the new code base. | Low |
| B12 | Shutdown hook added per `TempProfileManager` instance. | Minor leak per driver run. | Obsolete in the new design. | Low |

## 3. Reliability & platform

| # | Finding | Impact | Recommendation | Priority |
|---|---|---|---|---|
| C1 | **Driver mode needs installed Chrome plus a runtime chromedriver download (Selenium Manager), a CRX extracted from the jar, and a seeded profile.** The page-to-extension protocol injects the same script into two JS worlds. | Breaks on machines without Chrome, offline, behind corporate proxies, or after Chrome changes MV3 behaviour. Hard to support. | Embed the capture browser in the app (Electron `WebContentsView`) and control it directly with no external browser, driver or extension. → NEW CAP-* | **High** |
| C2 | No cancellation for any job. Driver mode waits indefinitely until the browser is closed. | The user must kill the browser or the app. | Cancel on every job; "Discard" in the capture window. → NEW JOB-4 | Medium |
| C3 | `logs/app.log` is written relative to the working directory. It may be unwritable (Program Files) or scattered. | Lost diagnostics. | Write to the per-user app-data log directory with rotation, with "Open logs" in Settings. → NEW OBS-1 | Low |
| C4 | The window max size is capped at 1280×720. | Cannot maximise on large monitors. | Remove the cap and remember window bounds. → NEW UI-SHELL | Low |
| C5 | Fonts referenced in FXML (JetBrains Mono, Inter, Fira Code) are not bundled; only Montserrat is. | Inconsistent rendering per machine. | Bundle every font used. | Low |

## 4. Security & privacy

| # | Finding | Impact | Recommendation | Priority |
|---|---|---|---|---|
| D1 | The dormant text-rewrite client sends page text to a configurable remote endpoint with no auth, and with an `ngrok` header that hints at a temporary tunnel. | Data leakage if enabled carelessly. | Opt-in "Experimental" integration with an explicit endpoint, a warning, HTTPS-only by default, and an optional auth header stored encrypted. → NEW INT-TR-* | Medium |
| D2 | Captured pages keep third-party scripts other than known trackers. Opening `index.html` locally runs them. | Inherent to the purpose. Users may not realise it. | Preview inside the app in a sandboxed, offline session; document the risk. → NEW PRV-1 | Low |
| D3 | File names come from remote URLs. Directory parts are stripped (`FilenameUtils.getName`), but Windows reserved names (`CON`, `NUL`, …) and very long names are not handled. | Write failures on Windows. | Sanitise to a safe charset, cap length, and prefix reserved names. → NEW SCR-ASSET-4 | Low |
| D4 | No code signing or notarisation for installers. | SmartScreen and Gatekeeper warnings; users learn to click through warnings. | Sign Windows builds, sign and notarise macOS builds. → NEW REL-3 | Medium |
| D5 | Log4j 2.17.2 / SLF4J 1.7 are dated (2.17.2 has the Log4Shell fixes). | Low risk today. | N/A in the new stack. | Low |

## 5. UX / product

| # | Finding | Impact | Recommendation | Priority |
|---|---|---|---|---|
| E1 | No job history: the result exists only as a modal dialog. | The user cannot find earlier outputs, see what failed, or re-run. | History with job detail, asset report and re-run. → NEW HIS-* | High |
| E2 | Modal alerts for success and errors; a "Do You want to open folder" dialog after every run. | Interruptive and slow. | Non-blocking toasts with actions, plus inline result panels. | Medium |
| E3 | No URL normalisation or feedback (`example.com` fails with a technical error). | Frustration. | Normalise (add `https://`) and validate inline. → NEW SCR-IN-1 | Medium |
| E4 | Progress is coarse and misleading: it sits at 0 during driver browsing and jumps between milestones. There is no stage information. | Uncertainty about whether the app is working. | Staged progress, counters and a live log. → NEW JOB-3 | Medium |
| E5 | Options are hidden or unconfigurable: proxy, User-Agent, filters, placeholder text, which uniqueizer transforms apply. | Power users cannot adapt. | Settings, presets and per-transform toggles. | Medium |
| E6 | The look-alike swap and random `alt` texts harm accessibility (screen readers read mixed scripts; `alt` becomes digits) and search, and running the swap twice reverts it. Nothing in the UI warns about this. | Users don't understand the trade-offs. | Inline help and warnings; keep the swap opt-in. → NEW UNQ-T10 | Medium |
| E7 | No dark mode, no keyboard navigation beyond Enter, 48 px lowercase titles that waste vertical space, no drag-and-drop affordance shown. | Dated feel. | New design system (08). | Medium |
| E8 | No preview of the output. | The user must open folders manually to verify. | Built-in preview with a "remaining remote references" check. → NEW PRV-* | Medium |
| E9 | Uniqueizer cannot chain from a scrape result. | Extra manual steps in the main workflow. | "Uniqueize this output" action on scrape jobs. → NEW HIS-5 | Low |

## 6. Delivery

| # | Finding | Impact | Recommendation | Priority |
|---|---|---|---|---|
| F1 | CI runs only on `pull_request_review: submitted`; no tests, no release publishing, artifacts only. | Builds are not reproducible or traceable to versions. | CI on push and PR (lint, typecheck, test); release workflow on tags publishing signed installers. → NEW REL-* | Medium |
| F2 | Version duplicated in `pom.xml` and `inno.iss`; stale build notes. | Mismatched versions. | Single source of truth (`package.json`). | Low |
| F3 | No auto-update. | Users stay on old builds. | Auto-update channel. → NEW REL-4 | Medium |
| F4 | Edition split maintained as a long-lived branch (`uniqueizer-only`). | Merge drift. | Build-time edition flag from one branch. → NEW ED-1 | Medium |

---

## 7. Keep / improve / replace / remove

| Decision | Items |
|---|---|
| **Preserve (behaviour)** | Output folder layout (`css/ js/ assets/ fonts/ videos/ audios/`, `index.html`, `index_N.html`); tracker filter lists; link-to-placeholder replacement; `<base>` removal; every uniqueizer transform and its constants; the look-alike map; `-unique` suffix; interactive multi-snapshot capture with Ctrl+B; the "capture last state on close" fallback (as a prompt); multi-file batch and drag-and-drop; open-output-folder action; the dormant text-rewrite contract (as an opt-in integration); cross-platform installers; the uniqueizer-only edition |
| **Improve** | Fetching (no truncation, status reporting), asset pipeline (job-wide registry, failure fallback, Content-Type detection, SRI stripping), CSS processing (AST), encoding, URL validation, progress, errors, proxy (end-to-end), filters (editable, case-insensitive), uniqueizer correctness (style parsing, query handling, PHP), collision policy |
| **Replace** | JavaFX → Electron + React; Selenium/ChromeDriver/CRX → embedded capture browser; Tika name-glob → Content-Type + extension + magic bytes; regex CSS → postcss; jsoup → parse5/cheerio; modal alerts → toasts and inline panels; Log4j → electron-log; Maven/jpackage/Inno → electron-builder |
| **Remove** | Splash window (no longer needed); `main-view-backup.fxml`; Tika custom MIME config; recursive polling; Chrome profile seed; `ngrok` header; the window max-size cap; the hard-coded API URL in bundled resources |
