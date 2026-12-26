---
name: prepare-release
description: Prepare and start a Scrapper release, then check its draft. Started only by the owner.
disable-model-invocation: true
argument-hint: '<patch | minor | major | exact version>'
---

# Release

Requested version: $ARGUMENTS

`docs/RELEASING.md` is the reference. This is the working order. Never move or delete a tag, and never publish the draft: the owner does that.

## 1. Check

- On `main`, clean, and level with `origin/main` after `git fetch`.
- CI is green on Windows, macOS and Linux for the last commit that changed code. Commits that change only Markdown start no run.
- `git log <last tag>..HEAD` gives what is being released. Compare it with the changelog.
- If the range adds a migration or changes a stored schema, confirm it was tested against data from the previous release.
- `pnpm build`, then `pnpm perf:e2e`; record the numbers in `docs/VERIFICATION.md`.

## 2. Check the project knowledge

- `docs/ARCHITECTURE.md` still matches what the range changed.
- The paths, commands and test names in `CLAUDE.md` and `.claude/` still exist. Correct what does not.

## 3. Changelog

Add the version at the top of `CHANGELOG.md`: user-facing changes only, in the user's terms, including removals, with pre-releases marked. Follow the entries already there.

## 4. Confirm

Show the exact version, the commit, the changelog entry and any failed or skipped check. Ask for approval to push and to start the release, and wait. A version with a suffix (`-beta.1`) becomes a pre-release.

## 5. Start and watch

- Push, then `gh workflow run release.yml -f version=<version>`. The workflow changes the version and creates the tag; do neither by hand.
- Watch the run in the background with `gh run watch <id>`.
- If a macOS job got no runner, `gh run rerun <id> --failed` keeps the tag. After two tries, report and ask.
- For a real failure, stop and report. The version commit and the tag already exist by then, so the fix ships as a new version.

## 6. Check the draft

- Compare its files with those of the previous release: same kinds and count.
- Installers for Windows (x64, arm64), macOS (x64, arm64; dmg and zip) and Linux (deb, AppImage), with `latest*.yml` and `.blockmap` files.
- The notes say which builds are unsigned, and the pre-release mark is right.

Report the run, the draft link, and what the owner should check before publishing.
