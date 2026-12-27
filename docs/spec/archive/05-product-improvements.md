# 05 — New Product Concept

Working name: **Scrapper** (the product name is an open question, see §8).
Every recommendation here traces to a finding in `02`–`04`.

---

## 1. Vision
> A fast, dependable desktop workbench that turns any live web page — static or app-like — into a clean, self-contained offline folder, and produces distinct copies of HTML pages in batch, with full visibility into what was captured, what failed, and where the files are.

## 2. Objectives (measurable)

| # | Objective | Measure | Grounding |
|---|---|---|---|
| O1 | Captures are complete or explicitly report what is missing | 100 % of failed assets listed per job; 0 silently broken local references | A2, A1 |
| O2 | Interactive capture works on a clean machine | No external browser, driver or extension needed; works offline from the internet except for the target site | C1 |
| O3 | Faster operator loop | Scrape → verify → uniqueize → open folder in ≤ 4 interactions, without modal dialogs | E1, E2, E9 |
| O4 | Correct transforms | Uniqueizer never changes declaration order or non-colour CSS values; output decodes correctly | A5, A6 |
| O5 | Maintainable | Engine at ≥ 85 % line coverage; CI on every push; signed installers with auto-update | B1, F1, D4, F3 |

## 3. Target users and roles

| Persona | Needs | Inferred from |
|---|---|---|
| **Operator / media buyer** (primary) | Clone landing and pre-landing pages quickly, strip trackers, insert the tracker placeholder, make several distinct copies, upload | `{offer}` macro, uniqueizer, tracker filters |
| **Team lead / power user** | Shared conventions: filter lists, placeholder, proxy, presets | Hard-coded config today |
| **Uniqueizer-only user** | Only the uniqueizer, in a smaller app | `uniqueizer-only` branch |

**Roles**: a single local role, **Operator**, with full access. There are no accounts and no auth, which is correct for a local desktop tool. An **edition** (Full / Uniqueizer) determines which features exist in a build. Editions are not permissions.

## 4. Core use cases and primary journeys

**UC1 Static capture**
1. Paste a URL in the Capture screen and press Enter (the default output folder is pre-set).
2. Watch staged progress.
3. Toast "Captured example.com — 142 assets, 2 failed" with the actions *Open folder*, *Preview*, *Details*.

**UC2 Interactive capture (SPA, quiz, multi-step)**
1. Choose the *Interactive* mode and start. The Capture Browser window opens.
2. Navigate and interact.
3. Press **Capture** (Ctrl/Cmd+B) at each state. Each press adds a snapshot thumbnail.
4. Choose **Finish & process**.
5. Same result flow as UC1, with `index.html`, `index_1.html`, ….

**UC3 Batch uniqueize**
1. Drop files onto the Uniqueize screen. They appear in a table with validation per file.
2. Pick a preset or toggle transforms.
3. Choose Start and get a per-file result list.
4. Open the folder.

**UC4 Chain**: on a finished capture, choose *Uniqueize output*. The Uniqueize screen opens pre-filled with the captured HTML files.

**UC5 Review and recover**: in History, open a job, see the failed assets with reasons, choose *Retry failed*, or *Re-run* with the same options.

**UC6 Configure**: in Settings, set the proxy, User-Agent, filters, placeholder text, default output folder and uniqueizer defaults.

## 5. Feature classification

### 5.1 Preserve (must keep the behaviour)

| Existing | New ID |
|---|---|
| Static scrape with asset localisation, folder layout and naming | SCR-* |
| Tracker and meta filtering with the original lists as defaults | FLT-* |
| `{offer}` link replacement (scrape and uniqueize), `<base>` removal | SCR-POST-*, UNQ-T9 |
| Interactive multi-snapshot capture, Ctrl+B, final-state fallback | CAP-* |
| Computed-styles capture option | CAP-6/7 |
| Uniqueizer transforms T1–T8 with their original constants | UNQ-T1…T8 |
| Look-alike swap (opt-in) | UNQ-T10 |
| `-unique` output suffix, batch processing, drag-and-drop | UNQ-IO-*, UNQ-UI |
| Open output folder | JOB-6 |
| Cross-platform installers; uniqueizer-only edition | REL-*, ED-1 |
| Remote text-rewrite contract (as an opt-in integration) | INT-TR-* |

### 5.2 Improve

| Area | Improvement | Finding |
|---|---|---|
| Fetch | No truncation; HTTP status warnings; charset handling | A1, A6, A7 |
| Assets | Job-wide registry; Content-Type detection; failure keeps the remote URL; report; retry | A2, A3, A11 |
| CSS | AST-based rewriting; non-`.css` stylesheets; SRI stripping | A4, A12, A13 |
| Network | One client: UA, proxy (HTTP/HTTPS/SOCKS5, with auth), timeouts, retries, concurrency limits | B4, B5, EX-18 |
| Filters | Editable lists, case-insensitive matching, a toggle per job | A8, B7 |
| Uniqueizer | Correct style parsing; URL-aware cache-busting; PHP-safe; collision policy; transform toggles | A5, A9, A16, A19 |
| Progress and feedback | Stages, counters, live log, toasts, cancel | E2, E4, C2 |
| URL input | Normalisation, inline validation | E3 |
| Interactive capture | Embedded browser with toolbar, per-snapshot base URL, thumbnails, delete snapshot, duplicate detection | C1, A14 |

### 5.3 Replace

| Old | New | Why |
|---|---|---|
| Selenium + ChromeDriver + CRX + profile seed | Embedded Electron capture window | No external dependencies; direct, reliable control |
| JavaFX UI | Electron + React UI | Modern UX, faster iteration, the web tech needed for in-app preview |
| Modal success/error dialogs | Toasts plus a persistent job detail | Non-blocking |
| Tika name-glob detection | Context + Content-Type + extension + magic bytes | Accuracy |
| Splash screen | Window shown on ready-to-show | Start-up is fast enough |

### 5.4 New features

| ID | Feature | Priority | Grounding |
|---|---|---|---|
| HIS | Job history (search, filter, re-open, re-run, delete record) | Essential | E1 |
| JOB-DETAIL | Job detail with asset report and live log | Essential | A2, E4 |
| JOB-4 | Cancel any job | Essential | C2 |
| SET | Settings (general, network, filters, placeholders, uniqueizer defaults, experimental) | Essential | B7, E5 |
| PRE | Presets for scrape and uniqueize options | Secondary | E5 |
| PRV | In-app sandboxed offline preview plus a "remaining remote references" count | Secondary | E8, D2 |
| HIS-5 | "Uniqueize output" chaining | Secondary | E9 |
| RETRY | Retry failed assets of a job | Secondary | A2 |
| CMD | Command palette (Ctrl/Cmd+K) and keyboard shortcuts | Secondary | E7 |
| REL-4 | Auto-update | Secondary | F3 |
| BATCH-URL | Several URLs (one per line) as separate queued jobs | Future | — |
| CLI | Headless CLI over the same engine | Future | B2 |

### 5.5 Remove

| Item | Justification |
|---|---|
| Splash screen | Electron shows the window when ready; a splash adds latency and code |
| Dependence on installed Chrome, chromedriver and the extension | Replaced by the embedded capture browser (C1) |
| Hard-coded `config.properties` API URL and `ngrok` header | Replaced by a user setting (D1) |
| Window max-size cap | No product reason (C4) |
| Dead FXML and unused methods | B10 |

## 6. Scope guardrails (responsible use)
- The product saves pages that the operator is entitled to copy and modifies HTML the operator owns or controls. The About screen and the first-run notice state that users are responsible for complying with site terms and copyright.
- The product **does not** bypass logins, paywalls, CAPTCHAs or bot protection.
- The new product keeps the existing uniqueizer transforms at parity but **does not add new anti-detection or fingerprint-evasion techniques**. Improvements are limited to correctness, reliability and usability.
- The look-alike character swap and random `alt` texts degrade accessibility. They remain available but are explained in the UI. The swap is off by default, as it is today.

## 7. Future expansion
- CLI and CI usage of the engine (`scrapper capture <url> --out dir`).
- Batch URL queue with scheduling.
- Shared team configuration (export and import settings, filters and presets as a JSON file; first step already in scope: SET-EXPORT).
- Ukrainian localisation (the original author's comments suggest a Ukrainian-speaking team [INFERRED]).
- Optional hosting or upload integrations (FTP/SFTP/S3) once the target hosting is known [UNKNOWN].

## 8. Open questions (product)
1. Product name and branding: keep "Scrapper"?
2. Distribution: internal only or public? This affects signing, the update channel and the legal notices.
3. Should the dormant text-rewrite integration ship at all, and what does the real service expect (auth, languages)?
4. Is `.php` input a real need (probably yes, given the chooser filter)?
5. The default output folder: the original default is the home or Desktop folder; this proposal uses `Documents/Scrapper`. Confirm.
6. Should the placeholder default stay `{offer}`? (Assumed yes.)
7. Which downstream hosting or tracker is used? This could drive future upload integrations.
