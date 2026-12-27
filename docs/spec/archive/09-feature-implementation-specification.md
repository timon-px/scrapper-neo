# 09 — Feature Implementation Specification

Normative specification of every feature of the new product.
"MUST" / "SHOULD" follow RFC 2119.
Each feature uses the template: **Purpose · Roles · Entry points · Behaviour · Rules · Data/API · Validation · Errors · Edge cases · Dependencies · Acceptance criteria**.
The single role everywhere is **Operator** (local user, full access). Edition availability is noted where it matters.
Features marked *(parity)* reproduce behaviour of the previous product exactly. Features marked *(changed)* intentionally differ, and the difference is stated.

---

## NET — Network client (engine)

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

## SCR — Static capture (Full edition)

**Purpose**: save one URL as an offline folder.
**Entry points**: the Capture screen (Static mode), the command palette "New capture", Re-run from History.

### SCR-IN — Input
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

### SCR-OUT-1 — Job folder *(changed)*
- Create `<outputDir>/<hostname>_<YYYYMMDD-HHmmss>` using local time.
  - `hostname` comes from the final URL after redirects in static mode, or from the first snapshot URL in interactive mode.
  - The hostname is ASCII/punycode as given by `URL.hostname`, and contains no port.
- If the folder exists, append `-2`, `-3`, ….
- *The previous product used `<host>_<epochMillis>`; the readable timestamp is intentional.*
- The folder is created only after the page fetch succeeds. A failed static fetch leaves no empty folder.

### SCR-FETCH — Page fetch (static)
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

### SCR-PARSE — Parsing and base URL
- Parse with parse5, through cheerio with `{ xml: false }`, as a full document.
- **Effective base URL** = the first `base[href]` resolved against the page URL if present; otherwise the page URL (final URL, or snapshot URL in interactive mode).
- Every relative reference is resolved against the effective base, except references inside external stylesheets, which resolve against the stylesheet URL.

### FLT — Tracker and meta filtering (when `stripTrackers`)
Run in this order, before discovery:
- **FLT-1 Element selectors**: for each enabled `element_selector` rule, remove all matching elements. A selector that throws is skipped with the warning "Invalid filter selector: <value>".
- **FLT-2 Source keywords**: for every `script[src]` and `iframe[src]`, remove the element if the lower-cased raw `src`, or the lower-cased resolved absolute URL, contains any enabled `src_keyword` (lower-cased).
- **FLT-3 Inline keywords** *(changed: case-insensitive)*: for every `script` without `src`, remove the element if its lower-cased text contains any enabled `inline_keyword` (lower-cased).
- Log one line per removed element: "Removed tracker: <selector|keyword>", with a summary count in the job summary warnings ("Removed 7 tracker elements").

### SCR-DISC — Reference discovery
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

### SCR-ASSET — Asset registry (one per job)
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

### SCR-REWRITE — Reference rewriting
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

### SCR-POST — Post-processing *(parity)*
1. Remove every `base` element.
2. If `replaceLinks`: set `href` of every `a[href]` to `linkPlaceholder` (exact string) and remove `target`.
3. **SCR-SAVE-2 Charset** *(changed)*: remove `meta[charset]` and `meta[http-equiv="content-type" i]`, then insert `<meta charset="utf-8">` as the first child of `head`.

### SCR-SAVE — Save
- Serialise with parse5, keeping the original doctype; if none existed, emit none.
- Write UTF-8 atomically. Page 0 is `index.html`; page *i* ≥ 1 is `index_<i>.html` *(parity)*.
- Write stylesheet files to `css/<name>`.
- Record `job_outputs` rows (kind `page`).

### SCR-RESULT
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

## CAP — Interactive capture (Full edition)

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

## UNQ — Uniqueizer (both editions)

**Purpose**: make distinct copies of HTML or PHP pages in batch.
**Entry points**: the Uniqueize screen (drop or browse), "Uniqueize output" from a scrape job, the palette, Re-run.

### UNQ-IO — Input and output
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

### UNQ-RUN — Execution
- **UNQ-RUN-1**: files are processed sequentially in the engine host, yielding to the event loop between files.
- **UNQ-RUN-2**: progress ratio = `(filesDone + fractionOfCurrent) / filesTotal`. The fraction is 0.8 after the traversal, 0.95 after text rewrite and 1.0 after the save.
- **UNQ-RUN-3**: each file gets its own result (`ok` or `failed` with the error). Status:
  - `succeeded` = all files ok;
  - `partial` = some files ok;
  - `failed` = none.

### UNQ-RNG — Randomness
- Every random choice goes through an injected `Rng` interface:
  - `int(minInclusive, maxExclusive)`;
  - `pick(array)`;
  - `digits(n)`;
  - `chars(n, alphabet)`.
- Production uses `crypto.randomInt`. Tests use a seeded generator so outputs are deterministic for golden files.

### UNQ-T — Transforms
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

## INT-TR — Remote text rewrite (optional integration, both editions)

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

## JOB — Jobs, queue and progress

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

## HIS — History and job detail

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

## PRE — Presets

- CRUD on named option sets per type (`scrape`, `uniqueize`). One default per type, applied when the form opens.
- "Save as preset…" in the form header captures the current options (not the URL, files or output folder).
- A unique name per type (case-insensitive), 1–60 characters.
- **Acceptance criteria**:
  1. A preset set as default pre-selects its options on the next visit.
  2. A duplicate name shows the inline error "A preset with this name already exists".

---

## SET — Settings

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

## FLT-EDIT — Filter lists editor

- Three lists. Built-in rules can be disabled but not deleted or edited. Custom rules can be added, edited and deleted.
- Element selectors are validated by trying them on an empty document in the renderer (with `document.querySelector`) and again in main through the engine's selector engine. On error: "Not a valid CSS selector".
- *Reset to defaults*, after confirmation, deletes the custom rules and re-enables the built-ins.
- The rules used by a job are snapshotted into the job's `options_json`, so history stays explainable.
- **Acceptance criteria**:
  1. A new custom inline keyword `myTracker(` removes a fixture inline script containing `MYTRACKER(`.
  2. Disabling `meta[name=description]` keeps the description meta in the next capture.

---

## PRV — Preview

- Opens the preview window for a page output with network access blocked: every http(s) and ws(s) request is cancelled and counted.
- Shows the "Remote requests blocked: N" list.
- Also offers "Open in default browser" (`shell.openPath` on the HTML file).
- **Acceptance criteria**:
  1. The fixture with one remote-only asset (failed download) shows N = 1, listing that URL.
  2. The preview cannot navigate away from `file://` pages inside the output folder.

---

## ONB, CMD, OBS, REL, ED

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
