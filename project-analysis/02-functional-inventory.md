# 02 — Functional Inventory (existing product, v1.4.3)

Every user-visible feature and every hidden or partial feature found in the source.
IDs (`EX-nn`) are referenced by the later documents.
Exact algorithms are in `03-business-logic.md`.

---

## A. Application shell

### EX-01 Splash screen [VERIFIED]
- **What**: an undecorated 412×216 white window with a 1 px navy border and the 112 px app logo, centred on the primary screen. It is shown while the main FXML loads on a background thread and closes when the main stage is shown.
- **Why**: JavaFX and FXML start-up is slow, so the splash hides the delay.
- **Edge cases**: if the main UI fails to load, the splash closes, the alert "Startup error!" appears, and the app exits when the alert is closed.

### EX-02 Main window with two tabs [VERIFIED]
- Title "Scrapper". Initial size 720×540, min 680×520, **max 1280×720** (it cannot be maximised beyond that).
- The `TabPane` has the non-closable tabs **Web Parser** and **Uniqueizer**.
- Each tab has the same layout: a big lowercase title ("scrapper" / "uniqueizer", Montserrat 48 px), input groups, a separator, a checkbox grid, a **Submit** button, and a progress bar that is hidden until a job runs.

### EX-03 Logging [VERIFIED]
- Log4j2 writes INFO and above to the console and to `logs/app.log` relative to the process working directory. There is no rotation and no UI access to logs.

### EX-04 Open output folder in the OS file manager [VERIFIED]
- After a successful job a confirmation dialog appears: title "Success!", header = result message, content "Do You want to open folder:\n<path>?".
- OK opens the folder with `java.awt.Desktop.open`. If that fails, the app falls back to `explorer` (Windows), `open` (macOS) or `xdg-open` (Linux).
- It validates that the folder exists, is a directory and is readable. On failure it shows the error alert "Failed to Open Folder".

### EX-05 Error presentation [VERIFIED]
- Field validation errors appear in red labels under the related input.
- Job errors appear in a modal alert: title "Error!", header "Something went wrong!", content = message.

---

## B. Web Parser (scraper)

### EX-10 Scrape form [VERIFIED]
| Control | Behaviour |
|---|---|
| `save path` text field + **Browse** | Pre-filled with `FileSystemView.getHomeDirectory()` (the Desktop on Windows). Browse opens a native directory chooser titled "Choose directory". |
| `website url` text field | Free text, prompt `https://www.`. **Enter** submits. |
| ☐ Replace href with {offer} | default off |
| ☐ Process by driver | default off. Enables the next checkbox. |
| ☐ Scrap document styles | disabled until "Process by driver" is checked. Unchecking the driver option also unchecks and disables it. |
| **Submit** | validates, then runs the job |
| Progress bar | visible only while running. Bound to the service's overall progress. |

- **Validation**:
  - Path empty → "Path field is empty! Please enter a valid path".
  - Path not an existing directory → "Directory doesn't exist! Please choose a directory or create a new one".
  - URL empty → "Url field is empty! Please enter a valid url".
  - There is **no URL format check**. An input like `example.com` fails later with a jsoup "malformed URL" error alert.
- **While running**: all inputs, checkboxes and buttons are disabled.
- **On finish**: controls are re-enabled. "Scrap document styles" stays disabled if the driver option is off.

### EX-11 Static scrape (default mode) [VERIFIED]
Downloads one URL over HTTP (jsoup), processes it, and saves it to `<save path>/<host>_<epochMillis>/index.html` with assets in sub-folders.
See BL-S1…S9 in `03-business-logic.md`.
- Success message: `Website has been successfully parsed!\nProcessed 1 page`.

### EX-12 Tracker and meta filtering (always on) [VERIFIED]
Before processing, the scraper removes:
- elements matching any selector in `meta_keywords.yaml`: SEO meta, OpenGraph, Twitter, `fb:`, msapplication, canonical and other non-functional `<link>`s, JSON-LD;
- `<script src>` and `<iframe src>` whose `src` contains any host in `src_keywords.yaml`: analytics, ad and social hosts, and also `ajax.googleapis.com`;
- inline `<script>` whose lower-cased text contains any snippet in `inline_keywords.yaml`: GA, FB pixel, Mixpanel, Hotjar, Matomo, Plausible, GTM and similar.

The user cannot turn this off. The full lists are reproduced in `11-migration-and-integrations.md` §3.

### EX-13 Asset localisation [VERIFIED]
The scraper downloads and rewrites references to local relative paths for:
- external stylesheets (`<link rel*="stylesheet">` whose file name contains `.css`), with recursive `@import`;
- `url(...)` inside external CSS, `<style>` blocks and `style=""` attributes;
- `src`, `href`, `poster`, `content`, `data-lazy-src` on media-bearing elements;
- `srcset` and `data-lazy-srcset` candidates;
- `<script src>` and `<script data-rocket-src>` (WP Rocket lazy scripts);
- `<link href>` and `<meta content>` pointing to images, fonts, audio or video, such as favicons and preloaded fonts.

Assets are sorted into folders: `css/`, `js/`, `assets/` (images and unknown files), `fonts/`, `videos/`, `audios/`.

### EX-14 Replace links with `{offer}` (option) [VERIFIED]
Sets every `<a href>` to `{offer}` and removes its `target` attribute.

### EX-15 `<base>` removal (always) [VERIFIED]
Removes all `<base>` elements so relative local paths work.

### EX-16 Driver mode: interactive capture of SPAs and multi-step pages [VERIFIED]
- **What**: launches a real Google Chrome window (Selenium + ChromeDriver) with the bundled "Scrapper Capture" extension pinned and a temporary profile. The user browses or interacts freely, for example through quiz steps or SPA routes, and presses the extension button or **Ctrl+B** to mark the current state for capture. The app polls every ~500 ms and saves each marked state. Closing the browser ends the session.
- **Badge feedback** (extension icon):
  - yellow with the count when the page is loaded and the driver is connected;
  - red "···" when ready to capture;
  - green with the count when saved;
  - black when the page changed after the last save (idle).
- **Output**: one HTML file per captured state: `index.html`, `index_1.html`, `index_2.html`, … in the same folder. Each file goes through the same processing as EX-11…EX-15.
- **Fallback**: if the user never pressed capture, the last polled page state is saved when the browser closes.
- **Requirements**: Chrome must be installed. Selenium Manager resolves or downloads the matching chromedriver, which needs network access on first use.
- **Success message**: `Processed N pages`.

### EX-17 Computed styles capture (option "Scrap document styles", driver mode only) [VERIFIED]
For each captured state the extension collects `cssText` of every rule in every same-origin-readable `document.styleSheets` entry. Processing then:
1. removes the `.css` `<link>` stylesheets, all `<style>` blocks and all `.hide-when-no-script` elements;
2. injects a single `<style>` in `<head>` containing the collected rules.

Purpose: keep runtime-injected CSS (CSS-in-JS) that is not present in static files.

### EX-18 Proxy support (hidden / unfinished) [VERIFIED]
- `ProcessingOptions` carries `proxyHost` and `proxyPort`.
  - Static mode: jsoup uses an HTTP proxy.
  - Driver mode: Chrome gets HTTP and SSL proxy settings.
- **The UI never sets a proxy.** The 3-argument constructor passes `null`/`-1`, so the feature is unreachable.
- Even if set, CSS and asset downloads and the driver-mode base-URI pre-fetch would bypass the proxy.

### EX-19 Progress reporting [VERIFIED]
- Overall progress = average of per-page progress values.
- Per-page milestones: 0.10 after filtering, +0.10 after stylesheets, +0.10 after HTML attributes, +0.05 then linear per downloaded file up to 0.95, and 1.0 when saved.
- In driver mode the bar sits at 0 while the user browses. There is no "waiting for capture" state.

---

## C. Uniqueizer

### EX-20 Uniqueizer form [VERIFIED]
| Control | Behaviour |
|---|---|
| `file path` text field + **Browse** | Multi-select file chooser "Choose HTML File" filtered to `*.html, *.htm, *.php`. Selected paths are shown joined by `", "`. |
| Drag & drop | Dropping files anywhere on the tab fills the file field. The tab dims to 50 % opacity while dragging. Validation runs on drop and shows the first error. |
| `save path` text field + **Browse** | Auto-filled with the parent folder of the first selected file. Browse opens a directory chooser. |
| ☐ Replace href with {offer} | default off |
| ☐ Replace chars (latin, cyrillic) | default off |
| **Submit** / progress bar | same pattern as the scraper |

- **Validation per file**:
  - empty → "Path field is empty! Please enter a valid path";
  - missing or not a file → "File doesn't exist! Please choose an existing file";
  - Tika MIME ≠ `text/html` → "File type is not HTML: <name>";
  - detection error → "Error detecting the file".
- **Validation of save path**: same rules as the scraper path.
- `.php` files are offered by the chooser but are **probably rejected**: Tika name-glob detection returns `text/x-php` [INFERRED].

### EX-21 Batch uniqueization [VERIFIED]
- Processes N files in parallel (pool size = min(N, CPU cores)).
- Each output is written as `<basename>-unique.<ext>` in the save path and silently overwrites an existing file.
- Message: `Websites have been successfully unified!\nProcessed N files`. The "open folder" prompt offers the folder of the first output.

### EX-22 Structural uniqueization (always on) [VERIFIED]
For every file, using one random 10-digit token `R`:
1. OG meta (`og:title`, `og:description`, `og:type`, `og:url`, `og:image`): `content` = R.
2. Every element except `html, head, body, script, style, link, meta, img`: remove `data-changed`, `data-modified` and `data-updated`, then set one of them, chosen at random, to R.
3. Every `<img>`: `alt` = R.
4. `.css` stylesheet links and `<script src>`: replace or append `?v=R`.
5. Inline `style` colours: each colour value gets +1 or +2 on R, G and B and is re-emitted as hex.
6. Every element with a `class` attribute: remove previous salt classes (`coz-|moz-|loz-|taz-|kaz-` + anything) and add a new one (prefix + 12 random chars).
7. Append 1–4 hidden `<div style="display: none;">` elements with 10 random characters each to `<body>`.
8. Append `<script>console.log('msg: <10 digits>');</script>` to `<body>`.

### EX-23 Link replacement (option) [VERIFIED]
Sets every `<a href>` to `{offer}`. Unlike EX-14, `target` is **not** removed.

### EX-24 Look-alike character swap (option "Replace chars") [VERIFIED]
In every text node, swaps visually identical Latin and Cyrillic letters in both directions:
- lowercase: а/a е/e о/o с/c х/x і/i;
- uppercase: А/A В/B Е/E М/M Н/H О/O Р/P С/C Т/T Х/X.

Text is visually unchanged but byte-different. Applying the swap twice restores the original.

### EX-25 AI or remote text rewriting (dormant) [VERIFIED code / UNKNOWN service]
- Disabled by the compile-time constant `SHOULD_PROCESS_TEXT_UNIQUE = false`.
- When enabled, it:
  1. replaces every non-blank text node with `<uniquenode data-node-id="i">`;
  2. POSTs `{"html":[{"key":"0","value":"…"},…],"lang":"en"}` to `uniqueizer.api.url` (120 s timeout, header `ngrok-skip-browser-warning: any`);
  3. expects the same shape back with the same entry count;
  4. puts the returned texts back. It falls back to the originals on a count mismatch or error.
- The remote service is not in this repository.

---

## D. Distribution

### EX-30 Cross-platform installers [VERIFIED]
- Windows: per-user Inno Setup installer; it removes all previous files on update.
- Linux: `.deb`.
- macOS: `.dmg` for x64 and arm64.
- Built by CI on pull-request reviews.

### EX-31 Product edition "uniqueizer-only" [VERIFIED on branch]
Same application with the scraper tab and its dependencies removed, distributed under the name "uniqueizer".

---

## E. Feature matrix — current limitations at a glance

| ID | Feature | Main limitation (detail in 04-technical-audit) |
|---|---|---|
| EX-11 | Static scrape | HTML/CSS bodies over 2 MB silently truncated (jsoup default); failed assets silently leave broken local links; no URL normalisation |
| EX-12 | Tracker filtering | Mixed-case inline keywords never match; not configurable |
| EX-13 | Asset localisation | Different HTTP clients and User-Agents per request type; unbounded parallelism; SRI `integrity` breaks localised CSS; name-only MIME detection |
| EX-16 | Driver capture | Requires installed Chrome plus runtime driver download; fragile extension protocol; no cancel; all snapshots resolved against the initial URL; assets of different snapshots can overwrite each other |
| EX-17 | Computed styles | Cross-origin stylesheets are lost |
| EX-18 | Proxy | Unreachable from the UI; partially applied |
| EX-20/21 | Uniqueizer input/output | Comma-separated path text breaks on commas; `.php` likely rejected; silent overwrite |
| EX-22 | Structural transforms | Inline style parser reorders and may corrupt declarations; `?v=` appended after an existing query |
| EX-25 | Text rewriting | Dormant; endpoint can only be changed by rebuilding |
| all | — | No history, no presets, no cancel, no preview, no settings, modal-heavy UX, no dark mode, no tests |
