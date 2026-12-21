# 03 — Business Logic (reverse-engineered)

This document records the exact current behaviour, which the new product must preserve or deliberately change.
Every rule is **[VERIFIED]** from source unless marked otherwise.
Rule IDs (`BL-…`) are referenced in the specification documents.

---

## 1. Roles and permissions

| Role | Description |
|---|---|
| **Operator** (only role) | The person running the desktop app. Has full access to every feature. |

There is no authentication, authorisation, account, licensing or multi-user concept.
All data stays on the local machine, except network requests to scraped sites and, when enabled, the text API.

---

## 2. Core business processes

```
P1  Capture a page for re-hosting
    URL ──fetch──► filter trackers ──► localise CSS/JS/media ──► (optional) links → {offer} ──► folder <host>_<ts>/index.html
P2  Capture multi-state / SPA pages
    URL ──Chrome──► user marks states (Ctrl+B) ──► N snapshots ──► same pipeline as P1 ──► index.html, index_1.html …
P3  Make copies unique
    *.html ──► structural randomisation (+ optional look-alike chars, {offer}) ──► <name>-unique.html
Typical chain [INFERRED]: P1/P2 output → P3 → upload to hosting / tracker.
```

---

## 3. Scraper rules

### BL-S1 Request validation
- The UI requires a non-empty URL and an existing directory.
- The service re-checks that the URL is non-null and non-empty and that the directory exists. On failure it returns "Invalid request: URL or directory is missing".

### BL-S2 Fetching (static mode)
- jsoup `connect(url).userAgent(DEFAULT_USER_AGENT).ignoreHttpErrors(true).execute()`.
  - Redirects are followed (jsoup default).
  - **HTTP error pages (4xx/5xx) are scraped as if successful.**
  - jsoup defaults apply: 30 s timeout and a **2 MB max body size**, so longer bodies are truncated silently.
- A proxy is applied only if `ProcessingOptions.getProxy()` is not `NO_PROXY`. That is never the case from the UI.
- Progress → 0.05. This is immediately superseded by the per-page average.

### BL-S3 Output folder
- `folder = <chosen dir>/<host of first document's final URL>_<System.currentTimeMillis()>`, created eagerly.
  Example: `C:\Users\me\Desktop\example.com_1714131415123`.
- All pages of one job go into this single folder.

### BL-S4 Pre-processing (tracker filtering), per document, in order
1. `document.select(<all meta_keywords selectors joined by ", ">).remove()`.
2. For each `script[src], iframe[src]`: remove the element if `src` **contains** (case-sensitive) any `src_keywords` entry.
3. For each `script:not([src])`: lower-case its inner HTML and remove the element if it contains any `inline_keywords` entry as written (case-sensitive compare against a lower-cased haystack).
   - **Bug**: entries with uppercase letters (`window.FB`, `fbPixel.push(`, `trackEvent(`, `trackPageView(`, `trackAnalytics(`) can never match.
4. Progress for this page → 0.10.

If a YAML file cannot be loaded, the fallbacks are:
- meta selector → `meta[name=url]`;
- src keyword → `connect.facebook.net`;
- inline keyword → `www.google-analytics.com`.

### BL-S5 Stylesheet processing
Three groups run concurrently: `<style>` blocks, `[style]` attributes, and external `<link>` stylesheets.

**External stylesheet selection**: `link[rel*='stylesheet'][href]` **and** the last path segment of `href` contains `.css`. A URL like `https://fonts.googleapis.com/css2?family=…` is therefore **not** processed and stays remote.

**External stylesheet processing**:
1. Resolve the absolute URL with `absUrl("href")`.
2. If this URL was already processed in this document, reuse its name.
3. Name = last path segment, cut at the first "invalid" character (see BL-N1), URL-decoded. If the name is taken, append `_1`, `_2`, … before the extension. Register the URL → name mapping **before** fetching, which also prevents infinite `@import` loops.
4. Fetch the CSS with plain jsoup: no custom User-Agent, no proxy, `ignoreContentType`, 2 MB limit.
5. Rewrite dependencies with BL-S6, using the stylesheet URL as base and `isInline=false`.
6. Save to `<folder>/css/<name>`. Set `href="./css/<name>"`.
7. On an IO error, log it and leave `href` unchanged (remote).

**Block and inline CSS**: rewrite dependencies with BL-S6, using the document URL as base and `isInline=true`.

Progress for this page → +0.10.

### BL-S6 CSS dependency rewriting (regex based)
The combined regex matches either:
- `@import url('x')`, `@import url(x)`, `@import 'x'` or `@import "x"`; or
- `url('x')` / `url("x")` / `url(x)` where `x` is not `data:…` and contains a dot followed by an alphanumeric extension, optionally followed by a query or fragment.

For **@import**:
1. Resolve the absolute URL and detect its type by file name (BL-T1).
2. If the type is not stylesheet and the URL was absolute originally → emit `@import '<original url>'` (kept remote).
3. If the type is not stylesheet and the URL was relative → treat it like an external `url()`.
4. If the type is stylesheet → process it recursively as an external stylesheet (BL-S5) and emit `@import url('./<name>')`. The path is relative to the `css/` folder because imports live next to each other.

For **url()**:
1. Resolve the absolute URL.
2. If it is already a known stylesheet name, emit its import form.
3. Otherwise register the asset (BL-S8) and emit `url('<rel>')`, where `<rel>` is:
   - external CSS (`isInline=false`): `../<folder>/<name>`, because the CSS lives in `css/`;
   - inline and block CSS (`isInline=true`): `./<folder>/<name>`.
4. If a resolved asset turns out to be a stylesheet, emit the `@import url('./<name>')` form.

If processing throws, the match is left unchanged.

### BL-S7 HTML attribute processing
**Selection**:
- `*[src]:not(script, iframe)`, `*[data-lazy-src]:not(script, iframe)`, `*[data-lazy-srcset]`, `*[srcset]`, `*[poster]`;
- plus every `link[href]` and `meta[content]` whose absolute URL's detected type is in **{AUDIO, VIDEO, FONT, IMAGES}**.

**Simple attributes**, applied to every selected element for each of `src, href, poster, content, data-lazy-src`:
1. If the value "is Base64" (BL-N3), skip it.
2. Otherwise register `absUrl(attr)` as an asset (BL-S8) and set the attribute to `./<folder>/<name>`.
3. If an exception occurs, unregister the asset.

**Complex attributes** (`srcset`, `data-lazy-srcset`):
- For each regex match of `(https?://[^\s,]+|[^\s,]+?\.\w+)(?:\s+\d*(?:\.\d+)?[wx])?`, resolve the URL against the document URL, register it, and replace the URL part with the local path.

**Scripts** (`script[src], script[data-rocket-src]`): for both attributes, the same rule as simple attributes. The scripts land in `js/` when the type is detected as JavaScript.

Elements are processed concurrently. Progress for this page → +0.10.

### BL-S8 Asset registry and download
- **Registry**: one map per document, `absoluteUrl → {uniqueName, fileType}`. Two documents in the same job do **not** share it.
- **uniqueName**:
  1. URL-decode the URL, take the last path segment, and cut it at the first invalid character (BL-N1).
  2. If the name collides with an existing value in the map, use `base_1.ext`, `base_2.ext`, ….
- **fileType**: BL-T1.
- **Download** (`FilesProcessor` + `StorageWorker`):
  1. Create all needed type folders.
  2. Start **all** downloads at once with Java `HttpClient`: HTTP/2, follow redirects NORMAL, 10 s connect timeout, 30 s request timeout, **no custom User-Agent, no proxy, no Referer**.
  3. Only status **200** is saved, with `REPLACE_EXISTING`.
  4. Other statuses and errors are logged and swallowed. **The HTML keeps pointing to the local path that was never written.**
  5. Entries with an empty name are skipped (URLs ending in `/`), but their attribute was already rewritten to `./assets/`.
- Progress: base +0.05, then each completed file adds `(0.95 − base)/N`.

### BL-S9 Post-processing and save
1. Remove all `<base>` elements.
2. If "Replace href" is on: every `a[href]` gets `href="{offer}"` and `target` is removed.
3. Serialise with `document.outerHtml()` and write it as UTF-8 to `index.html` (page 0) or `index_<i>.html` (page i ≥ 1). The original `<meta charset>` is **not** updated, so non-UTF-8 sources may be mis-decoded later [INFERRED].
4. Page progress → 1.0.
5. Job success = at least one page saved. The message pluralises "page" or "pages".

### BL-T1 File type detection
1. Font: Tika with the custom glob config (`*.ttf, *.otf, *.woff, *.woff2, *.eot, *.sfnt` → `font/*`; everything else → `scrapper/not-font`), applied to the **whole absolute URL string**.
2. Otherwise: default Tika `detect(fileName)` on the last path segment, mapped by MIME prefix:
   - `text/css` → STYLESHEET
   - `text/javascript` → SCRIPT
   - `font/` → FONT
   - `video/` → VIDEO
   - `image/` → IMAGES
   - `audio/` → AUDIO
   - anything else → ASSET
3. Folder per type:

   | Type | Folder |
   |---|---|
   | ASSET | `assets` |
   | IMAGES | `assets` |
   | STYLESHEET | `css` |
   | FONT | `fonts` |
   | SCRIPT | `js` |
   | VIDEO | `videos` |
   | AUDIO | `audios` |

4. Detection never looks at HTTP `Content-Type` or file bytes.

### BL-N1 File-name cleaning
- The invalid characters, in this order, are `" * < > ? | # :`.
- For each character in that order, if it occurs at index > 0, the name is cut at that index, and the first character found by this order wins.
  - **Quirk**: `a.css#x?y` is cut at `?`, giving `a.css#x`.
  - **Quirk**: a leading invalid character (index 0) is ignored.

### BL-N3 Base64 check
- A value containing `;base64,` is trimmed to the part after the marker.
- The value is then tested with commons-codec `Base64.isBase64`.
- **Quirk**: plain relative URLs made only of Base64-alphabet characters (for example `image123`, no dot) are treated as Base64 and skipped.

---

## 4. Driver (interactive capture) rules

### BL-D1 Session start
1. Pre-fetch the URL with jsoup (**no proxy**) just to get `baseUri`, which is used for **all** snapshots.
2. Build `ChromeOptions`:
   - add the extension (`.crx` extracted from the jar to a temp file);
   - `user-data-dir` = new temp dir seeded from `driver/profile` (`Preferences` pins the extension and binds Ctrl+B);
   - optional HTTP/SSL proxy.
3. `new ChromeDriver(options)`, `get(url)`, maximise the window.

### BL-D2 Polling loop
`WebDriverWait(30 s)` polls about every 500 ms. Each tick:
1. `driver.getTitle()`. An exception means the browser was closed.
2. Dispatch DOM event `loadedHtmlEvent`. The extension sets `isLoaded`, and the badge turns yellow with the saved count.
3. `html = driver.getPageSource()`; `ready = window.isReady_scrapper === true`.
4. If not ready: keep `html` as the "latest temp snapshot".
5. If ready:
   - append a snapshot `{html, styles?}`. `styles` = `window.getStylesheetsString_scrapper()` when the computed-styles option is on; on error, `styles` is omitted;
   - dispatch `savedHtmlEvent` with detail = snapshot count. The extension sets `isSaved=true`, `isReady=false`, and the badge turns green with the count.
6. When the 30 s wait times out, `startCapturing` is called again recursively, without limit.
7. When the browser is closed: if no snapshots were taken, append the latest temp snapshot (which can be `null` if no tick succeeded). Then quit the driver and delete the temp profile.

### BL-D3 Extension state machine (`init.js`)

| State | Meaning |
|---|---|
| `isLoaded` | the driver has connected at least once |
| `isReady` | the user requested a capture |
| `isSaved` | the last requested capture was stored |

| Event | Guard | Effect |
|---|---|---|
| `loadedHtmlEvent` | not loaded | `isLoaded=true`; message `LOADED` → yellow badge |
| `readyHtmlEvent` (user presses the action or Ctrl+B) | loaded and not ready and not saved | `isReady=true`; message `READY` → red "···" |
| `savedHtmlEvent` | loaded and ready and not saved | `isReady=false, isSaved=true`; message `SAVED` → green with count |
| DOM mutation (MutationObserver on body: childList, subtree, attributes) | saved and loaded | dispatch `idleHtmlEvent` → `isReady=isSaved=false`; message `IDLE` → black badge |

- **Consequence**: after a save, a new capture is only possible once the DOM changes.
- The script is injected twice: as an isolated-world content script, which can message the background worker, and into the MAIN world by the background worker on `tabs.onUpdated: complete`, so that Selenium's `executeScript` can read the `window.*_scrapper` globals. DOM events reach both copies, which keeps them in sync.

### BL-D4 Snapshot to document
- Each snapshot becomes `Jsoup.parse(html, baseUri)`.
- If computed styles are on and the snapshot has styles:
  1. remove the `.css` link stylesheets (same filter as BL-S5);
  2. remove all `<style>` elements;
  3. remove `.hide-when-no-script` elements;
  4. append `<style>` + styles to `<head>`.
- If no snapshot is produced, the job fails with "Scrapper hasn't captured any HTML.\nPlease try again".

---

## 5. Uniqueizer rules

### BL-U1 Input handling
- Paths are kept as one string joined by `", "` and split back on `","`. **Paths containing commas break.**
- The service keeps only non-null, existing, readable files. If none remain, it returns "No valid files provided".
- Each file is parsed with `Jsoup.parse(file)`, which detects the charset from the BOM or meta.
- If a parse fails with an IO error, `null` is returned as that file's future. This makes `allOf` throw a `NullPointerException` [INFERRED from code], which surfaces as a generic error.

### BL-U2 Per-file random token
`R` = 10 random decimal digits from `SecureRandom`, created once per file (per processor instance). `R` is reused for every attribute below.

### BL-U3 Traversal transforms
The document is walked depth-first in document order. For each node:

**Text node**
- If "Replace chars" is on: apply BL-U9.
- The text-rewrite path is unreachable (BL-U10).

**Element**, with checks applied in this order and independently:
1. `meta[property=og:title|og:description|og:type|og:url|og:image]` with a `content` attribute → `content = R`.
2. The tag is not in {html, head, body, script, style, link, meta, img} → remove `data-changed`, `data-modified` and `data-updated`, then set one of the three, chosen uniformly at random, to `R`.
3. `img` → `alt = R`. The attribute is added if absent.
4. `link[rel*='stylesheet'][href]` whose last path segment contains `.css` → cache-bust `href` (BL-U5).
5. `script[src], script[data-rocket-src]` → cache-bust `src`. A script with only `data-rocket-src` is left unchanged.
6. `[style]` → colour jitter (BL-U6).
7. If "Replace href" is on: `a[href]` → `href = "{offer}"`. `target` is kept.
8. If the element has a `class` attribute → class salting (BL-U7).

Progress: traversal up to 0.8, 0.95 after the text step, 1.0 at the end.

### BL-U4 Appended nodes
After the traversal:
1. Add `k` = uniform random in {1,2,3,4} hidden divs. Each is `<div style="display: none;">XXXXXXXXXX</div>`, where X is drawn from the alphabet in BL-U7. They are appended to the end of `<body>`.
2. Append `<script>console.log('msg: DDDDDDDDDD');</script>` to the end of `<body>`. The digits are freshly random, not `R`.

**Re-running on an output** replaces earlier data attributes, salt classes and `?v=` values, but **accumulates** further hidden divs and console scripts.

### BL-U5 Cache-busting
1. If the value contains `?v=` at an index > 0, cut it there.
2. Append `?v=R`.

**Bug**: `style.css?a=1` becomes `style.css?a=1?v=R`.

### BL-U6 Inline colour jitter
1. Split the `style` value on `:` or `;` into a flat list and pair the items (property, value). An odd item count throws, and the element is then skipped.
   - **Bug**: values containing `:` (for example `url(https://…)`) or `;` (for example `data:` URIs) misalign the pairs.
2. Each value is split into tokens on `\b\s`. Each token is tried with `csscolor4j Color.valueOf`. If it parses: choose one random `d` ∈ {1,2}, set `r,g,b = clamp(c+d, 0, 255)`, and emit `Color.rgb(r,g,b,opacity).getHex()`. Non-colour tokens are kept.
3. Rebuild as `prop: v1 v2; prop2: …` from a **HashMap**. **Declaration order is lost and duplicate properties collapse**, which can change rendering.

Whether the hex output keeps alpha, and how `transparent` is treated, are **[UNKNOWN]** (library behaviour).

### BL-U7 Class salting
1. Remove every class matching `^(coz-|moz-|loz-|taz-|kaz-)\S*$`. This also removes legitimate classes starting with `moz-`.
2. Add a new class = random prefix from {`coz-`,`moz-`,`loz-`,`taz-`,`kaz-`} + 12 characters drawn from `abcdefghijklmnopqrstuvwxyzABCDEFGJKLMNPRSTUVWXYZ0123456789`. The uppercase set has no H, I, O or Q.

### BL-U8 Output
- Name: `FilenameUtils.getBaseName(file) + "-unique." + getExtension(file)`, saved in the save path. Existing files are overwritten.
- The response lists the parent folders of the saved files, and the UI opens the first one.
- Success requires at least one saved file.

### BL-U9 Look-alike swap
For every character `c` in a text node:
- if `c` is one of the mapped Latin letters, replace it with its Cyrillic twin;
- else if `c` is one of the mapped Cyrillic letters, replace it with its Latin twin;
- otherwise keep it.

| Cyrillic | а | е | о | с | х | і | А | В | Е | М | Н | О | Р | С | Т | Х |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Latin | a | e | o | c | x | i | A | B | E | M | H | O | P | C | T | X |

The Cyrillic code points are U+0430, U+0435, U+043E, U+0441, U+0445, U+0456, U+0410, U+0412, U+0415, U+041C, U+041D, U+041E, U+0420, U+0421, U+0422, U+0425.

- Script and style contents are not text nodes in jsoup, so they are not touched.
- `<title>` text **is** touched.

### BL-U10 Remote text rewrite (dormant)
See EX-25 for the protocol. Additional rules:
- An entry whose placeholder cannot be found falls back to the original text.
- An HTTP status outside 2xx raises "Unknown service error: <code>".
- An unparseable body raises "Cannot parse response from server".
- On error, all original texts are restored, and then the error is re-thrown.

---

## 6. Undocumented assumptions and dependencies
1. **Chrome is installed** for driver mode, and **network access** is available for Selenium Manager.
2. The scraped site **does not block** non-browser user agents for assets. Assets use the Java HttpClient default User-Agent.
3. All snapshots of a driver session can be resolved against the **initial URL's** base URI.
4. File names derived from URLs are unique enough within a page and across pages of the same job. The second part is false, and files get overwritten.
5. Outputs are opened from disk (`file://`) or uploaded as a folder. Root-relative paths are never emitted, so the folder can be hosted at any path.
6. The `{offer}` literal is understood by the downstream tracker or hosting [INFERRED].
7. A single user runs one job at a time per tab. A tab cannot start a second job while one runs, but both tabs can run at the same time.
