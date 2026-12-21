# 07 — Database & API Specification (new product)

The original product has **no database and no API** [VERIFIED]. Everything below is **[PROPOSED]**.
The "API" is the typed IPC contract between the renderer and the main process, plus the message protocol between main and the engine host.
There is no HTTP server.

---

## 1. Database

- **Engine**: SQLite 3 file `<userData>/scrapper.db`, opened by main only.
- **Pragmas**: `journal_mode=WAL`, `foreign_keys=ON`, `busy_timeout=5000`.
- **ORM**: Drizzle with drizzle-kit migrations. Migrations are bundled with the app and run at start-up inside a transaction. If a migration fails, the app shows a blocking error screen with *Open logs* and *Reset database (backup first)*.
- **Ownership**: all rows belong to the single local operator. There is no row-level permission model.
- **Time**: all timestamps are integer milliseconds since the epoch, UTC.
- **IDs**: ULID text strings.

### 1.1 DDL (normative; express it in Drizzle)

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

### 1.2 Lifecycle and retention
- **Jobs**: created on submit and updated by the job service. Deleting a job deletes only its database records. Output files are deleted only when the user ticks "Also delete output files" in the confirmation dialog.
- **Logs**: capped at 2,000 lines per job, oldest dropped. Debug lines are not persisted unless `ui.debugLogging=true`.
- **History retention**: setting `general.historyLimit`, default 500 jobs. Older finished jobs are pruned at start-up; files are not touched.
- **Seeding**: on the first run, and on migrations adding new defaults, `filter_rules` is seeded with the default lists (`builtin=1`). "Reset to defaults" re-enables all built-in rules and deletes custom ones after confirmation.
- **Validation**: every `*_json` column is validated with its Zod schema on write and parsed on read. Invalid stored JSON is logged and replaced with the default.

### 1.3 Settings schema (Zod; defaults shown)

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
  userAgent: string                   // default: current Chrome-on-Windows UA string (see 11 §4)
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

## 2. IPC API

### 2.1 Conventions
- Transport: `window.api.invoke<C extends Channel>(channel, input): Promise<Result<Output<C>>>`.
- Auth: none, single local user. **Sender check**: main rejects calls whose `senderFrame.url` is not the app's own renderer origin. Capture-toolbar channels accept only the capture toolbar's `webContents`.
- Validation: the input is parsed with the channel's Zod schema. A failure returns `VALIDATION_ERROR` with `details.issues` (path and message per issue).
- Events: `window.api.on(eventName, handler) → unsubscribe`.

### 2.2 Shared types (abridged; full definitions go in `packages/contracts`)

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

### 2.3 Channels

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

### 2.4 Events (main → renderer)

| Event | Payload | Rate |
|---|---|---|
| `job.updated` | `JobDTO` (status or summary change) | on change |
| `job.progress` | `{jobId, stage, ratio: 0..1, counters: {assetsDone, assetsTotal, assetsFailed, filesDone, filesTotal}, message?}` | ≤ 10/s per job |
| `job.log` | `{jobId, id, ts, level, message}` | batched ≤ 4/s |
| `capture.state` (to the toolbar and the main window) | `{jobId, url, title, canGoBack, canGoForward, loading, snapshots: [{index,url,title,thumbnailDataUrl}], status: 'loading'|'ready'|'captured'|'changed'}` | on change |
| `updates.state` | `{status: 'idle'|'checking'|'available'|'downloading'|'ready'|'error', version?, progress?}` | on change |
| `settings.changed` | `Settings` | on change |

### 2.5 Example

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

## 3. Main ↔ Engine host protocol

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

## 4. External HTTP contract: text-rewrite provider (optional, preserved from the original)

| Item | Value |
|---|---|
| Method / URL | `POST {experimental.textRewrite.endpoint}` (https required; http allowed only for `localhost`) |
| Headers | `Content-Type: application/json`; optional `{authHeaderName}: {token}` |
| Request body | `{"html":[{"key":"0","value":"First text"},{"key":"1","value":"Second"}],"lang":"en"}` (keys are the string indices of non-blank text nodes in document order) |
| Response 2xx body | same shape; `html.length` must equal the request length; entries matched by `key` |
| Timeout | `timeoutMs` (default 120 s) |
| Failure behaviour | Any non-2xx, timeout, parse error or length mismatch: keep all original texts and add the warning "Text rewrite skipped: <reason>". The file still succeeds. Per entry: a missing key or a non-string value keeps the original text. |
| Batching | ≤ 2,000 entries and ≤ 1 MB per request; split into sequential requests otherwise |
