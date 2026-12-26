# Changelog

What changed in each released version of Scrapper. Every release is on the [releases page](https://github.com/timon-px/scrapper-neo/releases); versions with a suffix (`-beta.1`) are pre-releases. All builds so far are unsigned.

## 2.2.0 — 2026-12-27

Everything from 2.2.0-beta.1 (the interface and the Windows installer in 11 languages, tooltips for cut-off text, a clearer History table), plus:

### Fixed

- Settings import: a saved proxy password is kept only when the proxy in the file has the same protocol, host, port and username. Before, an edited file could send the password to another server. After importing a proxy whose address or username changed, enter its password again.
- **Retry failed assets** on a capture whose proxy was deleted reports the problem instead of leaving the capture running.
- Resetting Settings → General starts jobs that were waiting for a free slot.
- Deleting a job closes its preview window.
- Job details: opening the Assets tab of a large capture no longer freezes the window for a moment (since 2.2.0-beta.1).
- Job details: moving into a table with the Tab key no longer opens the tooltips of all cut-off cells at once; each cut-off cell can now be reached on its own.
- The warning about stylesheets nested too deeply is translated like the others.

The non-English text was written by AI and has not yet been reviewed by native speakers.

## 2.2.0-beta.1 — 2026-12-26 (pre-release)

### Added

- The interface speaks 11 languages: English, Ukrainian, Russian, German, French, Spanish, Portuguese, Italian, Polish, Dutch and Turkish. Choose one in Settings → General → Language, or keep **System default** to follow the operating system. A change applies at once in every window, including the capture and preview windows, and stays after a restart.
- Notifications, dialogs, the macOS menu, window titles, the capture window's error page and error messages are translated too; numbers, sizes, dates and country names follow the chosen language.
- The Windows installer uses the same languages, picked from the Windows display language.
- Text cut off with "…" shows its full text in a tooltip on hover, only while it is actually cut off. Site and file names show their full path on hover, and short dates show the full date and time.

### Changed

- History: the failed count has its own line under the result, and dates from this year leave out the year ("Dec 24").
- History: the Type column folds into the title's second line when the table is narrow, so titles keep their room beside an expanded sidebar.
- Job details: the action buttons wrap on narrow windows; status columns are wider so longer labels fit.

The non-English text was written by AI and has not yet been reviewed by native speakers.

## 2.1.5 — 2026-12-26

### Changed

- Updated logo for all app icons, with a small version in the sidebar.

## 2.1.4 — 2026-12-26

### Changed

- Revised logo, one version for both themes.

## 2.1.3 — 2026-12-25

### Fixed

- Linux: the app icon ships at every standard size, so shortcuts and launchers show it sharply.
- macOS: the app is named `Scrapper.app`.

### Changed

- macOS: the app icon sits on a white tile, following Apple's icon grid.

## 2.1.2 — 2026-12-25

### Changed

- New logo as the app icon and in the sidebar, with a light version for the dark theme.

## 2.1.1 — 2026-12-24

### Fixed

- Linux: the AppImage starts on systems without `libfuse2` (such as a fresh Ubuntu). People on 2.1.0 whose AppImage did not start must download 2.1.1 by hand.

## 2.1.0 — 2026-12-24

Everything from 2.1.0-beta.1 and beta.2, plus:

### Fixed

- Updated dependencies to clear security advisories.

## 2.1.0-beta.2 — 2026-12-24 (pre-release)

### Changed

- Uniqueize asks before replacing a name you chose for a copy.
- Lighter preview of archive contents; accessibility fixes.

## 2.1.0-beta.1 — 2026-12-24 (pre-release)

### Added

- Uniqueize works on whole sites: folders and `.zip` archives that contain an `index.html`, several per job.
- Rename each copy in place before starting; a site whose name already ends in `-unique` keeps it.
- Open and preview the copies of a finished job.

### Changed

- Copies go next to their own sites unless you choose a folder; the Sites table sizes its columns by priority.
- "If the result already exists" is a setting rather than a preset option.
- A job whose copies are in different folders has no single Open folder button.
- Truncated text shows its full value.

## 2.0.5 — 2026-12-22

### Added

- Each capture records the proxy it used; History and the job details show it.
- Searchable proxy picker; search and bulk delete in Settings → Proxies.
- Proxy exit region with country flags (the list shows the country code).
- Built-in Default preset; custom presets in Settings.
- Own window frame, styled scrollbars, a Proxies tab and grouped settings.

### Fixed

- The Proxy field is always shown on Capture, also with no saved proxies.
- Recent captures columns line up.
- Older proxied captures are no longer labelled "No proxy".
- Logs of running jobs are written before the app closes.

## 2.0.4 — 2026-12-22

### Added

- Saved proxies: add them from a proxy string and choose one per capture.
- Import proxy lists from text, the clipboard or a CSV file.

## 2.0.3 — 2026-12-22

### Added

- A **Restart to install** card in the sidebar when an update is ready.

### Fixed

- Clickable controls show the hand cursor.

## 2.0.2 — 2026-12-22

The first release published here, and the first that checks this repository for updates.

- **Capture**: save a web page, static or interactive, as a self-contained offline folder, with snapshots in the capture window, filters for trackers and SEO metadata, presets and retry of failed files.
- **Uniqueize**: make distinct copies of pages.
- History with search and filters, offline preview, settings with import and export, light and dark themes, keyboard shortcuts and a command palette.
- Automatic updates, installers for Windows, macOS and Linux, and on Windows a prompt to remove Scrapper 1.x.
- A missing **Save to** folder is created when a job starts.
- One app: the separate Uniqueizer edition of 2.0.0 is gone.

2.0.0 and 2.0.1 were published in a separate repository that no longer exists.
