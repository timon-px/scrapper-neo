# 08 — UI/UX Design Specification (new product)

All of this is **[PROPOSED]**.
The quality bar is the calm density of Linear, Raycast and Vercel. These products are quality references, not templates.
The interface is a **tool**: compact, keyboard-first and quiet, with colour reserved for status and the single primary action.

---

## 1. Design principles
1. **One primary action per screen.** "Start capture" or "Uniqueize N files". Everything else is secondary or ghost.
2. **Progress you can trust.** Always show the stage, counts and what failed. Never show a bare spinner for anything longer than 1 s.
3. **Non-blocking feedback.** Use toasts with actions and inline panels. Modal dialogs are only for destructive confirmation and blocking errors.
4. **Keyboard first.** Every action is reachable by keyboard. Common actions have shortcuts. Ctrl/Cmd+K opens a command palette.
5. **Show the files.** Paths are always visible in monospace, can be copied, and are one click from the file manager.
6. **Honest defaults.** Defaults reproduce the original behaviour. Risky options explain their trade-offs inline.

## 2. Visual identity
- **Character**: graphite neutrals with a single indigo "ink" accent. The accent evolves the original navy `#23233C`.
- **Logo**: keep the existing app icon artwork for continuity. In the UI it appears at 20 px in the sidebar header only.
- **No decorative gradients, no illustrations in working screens.** Empty states use a 32 px line icon and short copy.

## 3. Design tokens

Tokens are defined as CSS variables in `styles/tokens.css` and mapped into Tailwind theme names (`bg-surface`, `text-muted`, …).
The dark theme applies through `[data-theme="dark"]` or the system preference when the theme setting is `system`.

### 3.1 Colour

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

### 3.2 Typography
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

### 3.3 Spacing, grid, layout
- **Base unit** 4 px. Scale: 0, 2, 4, 6, 8, 12, 16, 20, 24, 32, 40, 48, 64.
- **Content max width** 960 px for forms (Capture, Uniqueize, Settings). Tables and detail views are fluid.
- **Page padding**: 32 px horizontal and 24 px top at width ≥ 1100 px; 20 px / 16 px below that.
- **Grid**: a 12-column fluid grid with 24 px gutters inside the content area. Form layouts use 1 column, or 2 columns for paired fields at ≥ 1100 px.

### 3.4 Radius, borders, elevation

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

### 3.5 Iconography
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

### 3.6 Motion
- **Durations**: 120 ms (hover, press), 180 ms (popover, tooltip), 240 ms (dialog, drawer, route content), 400 ms (progress interpolation).
- **Easing**: `cubic-bezier(0.2, 0, 0, 1)` to enter; `cubic-bezier(0.4, 0, 1, 1)` to exit. Use a spring only for list reordering and toasts (stiffness 400, damping 32).
- **Patterns**:
  - fade with a 4 px rise for popovers and menus;
  - 0.98 → 1 scale with fade for dialogs;
  - slide from the right for drawers;
  - cross-fade for route changes, with no slide;
  - progress bars animate width smoothly and never jump backwards.
- `prefers-reduced-motion: reduce` disables transforms and spin, and keeps opacity changes of 120 ms or less.

## 4. Component specifications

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

## 5. App shell

| Aspect | Spec |
|---|---|
| Window | Default 1200×780, minimum 900×600, no maximum. Bounds remembered. Native title bar on Windows and Linux. On macOS a hidden-inset title bar with traffic lights over the sidebar. |
| Layout | Left **sidebar** (232 px; collapses to a 56 px icon rail below 1100 px width or on toggle with Ctrl/Cmd+\\) and the **content** area. |
| Sidebar | Header: app icon, product name, and the edition badge ("Uniqueizer" edition only). Nav: **Capture** (Ctrl/Cmd+1), **Uniqueize** (Ctrl/Cmd+2), **History** (Ctrl/Cmd+3). A bottom group holds **Settings** (Ctrl/Cmd+,), an **Activity** indicator ("2 running" with a mini progress, opening a popover listing active jobs with cancel buttons), and the version plus an update dot. The active item uses an accent-soft background, accent text and a 2 px accent bar on the left. |
| Content header | Screen title (display) and an optional subtitle (muted) on the left; screen actions on the right. No 48 px decorative titles (fixes E7). |
| Global shortcuts | Ctrl/Cmd+K palette · Ctrl/Cmd+N new capture · Ctrl/Cmd+Shift+U new uniqueize · Ctrl/Cmd+O open last output folder · Ctrl/Cmd+, settings · `?` shortcut sheet |
| Notifications | An OS notification on job completion when the app window is not focused. Clicking it focuses the job detail. |

## 6. Screens

### 6.1 Capture (Scrape) — route `/capture` (default route in the Full edition)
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

### 6.2 Capture Browser window (interactive)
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

### 6.3 Job detail — route `/jobs/:id`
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

### 6.4 Uniqueize — route `/uniqueize`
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

### 6.5 History — route `/history`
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

### 6.6 Settings — route `/settings/:section`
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

### 6.7 Preview window
- A separate window titled "Preview — example.com — index.html". A 40 px top strip shows:
  - an "Offline preview" badge;
  - the **Remote requests blocked: N** counter, which opens a popover with the list of blocked URLs and a Copy action;
  - a page switcher (index.html, index_1.html, …);
  - Open in default browser;
  - Reveal file.
- The page renders below in the sandboxed, offline partition.

### 6.8 First-run notice (one time)
- A dialog (max 560 px) titled "Before you start". It covers:
  - one paragraph on responsible use (copy only content you are entitled to use; the app does not bypass logins or protections);
  - the default output folder with a *Change* action;
  - the theme selector.
- The single primary action is **Get started**. The acknowledgement is stored in `general.confirmResponsibleUse`.

### 6.9 Blocking error screen
- Used when the database migration fails or the engine host cannot start.
- It shows a full-window centred error card: an icon, a title, a short explanation, and the actions *Open logs*, *Copy details* and *Restart*. For the database case, an extra *Reset database* option backs up the file as `scrapper.db.bak-<ts>` first.

## 7. Content and voice
- Sentence case everywhere. Verbs on buttons ("Start capture", "Open folder").
- Error copy says what happened and what to do next. No stack traces in the UI (they go to Copy details).
- Numbers use the locale format with tabular figures. Sizes use binary units (KB, MB) with one decimal place.

## 8. Accessibility
- WCAG 2.2 AA. All interactive elements are reachable by Tab in a logical order. Focus is always visible (`--focus-ring`).
- Hit targets are at least 24×24 px. Icon buttons have `aria-label`s. Status pills carry text, not colour alone.
- Live regions:
  - job progress uses `aria-live="polite"` and announces stage changes, not every percent;
  - toasts are polite (assertive for errors).
- The drop zone is operable by keyboard (Enter opens the file picker).
- Respects reduced motion and the OS high-contrast mode (Windows forced colours: use system colours, borders stay visible).
- Automated axe checks run on every screen in E2E (see 10).
