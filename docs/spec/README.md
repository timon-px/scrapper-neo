# About these documents

These files are the starting point of Scrapper 2.0, written before its first line of code. They are
kept unchanged as history (in `project-analysis/` until 2026-12-27). **They do not describe the current product.** For that, read
[`docs/ARCHITECTURE.md`](../ARCHITECTURE.md), the root [`README.md`](../../README.md) and the code.

When a document here disagrees with a row in [`docs/DECISIONS.md`](../DECISIONS.md) or with the
code, the document here is out of date.

| File | What it is |
| --- | --- |
| `MASTER_DEVELOPMENT_PROMPT.md` | The complete 2.0 specification. Requirement IDs in code and tests (`SCR-IN-1`, `HIS-5`, `JOB-5`, …) refer to it. |
| `UNIQUEIZER_INTEGRATION_PROMPT.md` | The specification of the site uniqueizer (2.1.0). It replaces the uniqueize parts of the other files. |
| `archive/01` to `04` | Analysis of the old Java app (1.4.3). Useful for why 2.0 behaves as it does. |
| `archive/05` to `11` | The proposal for 2.0, by topic. |

## Superseded parts of the 2.0 specification

| Specification says | Now | Decision (date) |
| --- | --- | --- |
| Two editions, Full and Uniqueizer (`APP_EDITION`) | One app | 2026-12-22 |
| Uniqueize takes `.html` and `.php` files, transforms T1–T11 | Whole sites: folders and `.zip` archives with an `index.html` | 2026-12-23 |
| AI text rewrite (INT-TR) and the Experimental settings | Removed | 2026-12-23 |
| One proxy in Settings → Network | A list of saved proxies, chosen per capture | 2026-12-22 |
| The save folder must exist (SCR-IN-2) | It is created | 2026-12-22 |
| Every address without a scheme gets `https://` (SCR-IN-1) | Loopback addresses get `http://` | 2026-12-21 |
| English only, texts in `renderer/lib/messages.ts` | 11 languages, catalogs in `packages/i18n` | 2026-12-26 |

This table lists the large changes, not every one.

## The uniqueizer specification

It was written as a prompt for another project, so its instructions to an AI assistant are not
instructions for this repository. The implementation differs where `docs/DECISIONS.md` says so
(rows from 2026-12-23): it also takes folders, reads archives more defensively, and saves results
as `<name>-unique`.
