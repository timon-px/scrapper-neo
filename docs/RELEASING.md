# Releasing

How to publish a new version of Scrapper. Releases are built, checked,
signed and uploaded by `.github/workflows/release.yml`; nothing is signed on a developer machine.

## 1. Secrets (optional, but needed for trusted installers)

Signing credentials and tokens come from repository secrets only (Settings → Secrets and
variables → Actions). Never commit them, and never put them in `electron-builder.config.cjs` or
`.env` files in the repository.

| Secret                                                     | Used for                                                               |
| ---------------------------------------------------------- | ---------------------------------------------------------------------- |
| `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD`                     | Windows Authenticode certificate (base64 .pfx or URL) and its password |
| `CSC_LINK`, `CSC_KEY_PASSWORD`                             | macOS Developer ID Application certificate (.p12) and its password     |
| `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` | Notarisation with an Apple ID, or…                                     |
| `APPLE_API_KEY`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`    | …notarisation with an App Store Connect API key                        |

Each OS is signed when its certificate secrets exist. Then the build runs with `RELEASE=true`,
which makes signing mandatory: a broken certificate fails the build instead of producing an
unsigned installer. Without them the OS's builds are **unsigned** and the release notes say so:

- Windows: SmartScreen warns on first run; automatic updates still work.
- macOS: Gatekeeper blocks the first open (right-click → Open); automatic updates do not work
  until builds are signed, because the updater requires a signed app.

The repository variable `LINUX_MAINTAINER` (`Name <email>`) sets the deb maintainer.

## 1a. Update feed

Installed apps check for updates without signing in, so they read the releases of a **public**
repository: this one. The release workflow bakes this repository into every build
(`app-update.yml`) and creates the draft here with its own `GITHUB_TOKEN`; no token or variable
is needed.

Versions 2.0.0 and 2.0.1 were released, while this repository was private, from a separate public
repository (`scrapper-releases`), which has been deleted. Those builds check that repository for
updates and find nothing: replace them by installing 2.0.2 or later by hand.

## 2. Before releasing

1. On `main`, CI is green on Windows, macOS and Linux (lint, typecheck, format, tests with coverage
   thresholds, build, audit, engine performance, E2E, packaged smoke test). The release workflow
   runs the same checks again on the commit it releases and stops if any fails. CI also runs
   every Monday at 06:00 UTC, so a newly published advisory turns it red without a push. It is one
   job per OS that runs every check even after an earlier one failed; commits that change only
   `.md` files start no run, and a newer push to the same branch cancels the older run.
2. Run the app performance spec on the release machine and record the numbers in
   `docs/VERIFICATION.md`:
   ```sh
   pnpm build
   pnpm perf:e2e
   ```

## 3. Start the release

**From GitHub (usual):** Actions → **Release** → Run workflow, on `main`. Enter `patch`, `minor`,
`major` or an exact version such as `2.1.0-beta.1`. The workflow sets the version in
`apps/desktop/package.json`, commits `chore(release): vX.Y.Z` to `main` and tags it. A version
with a suffix (`-beta.1`) becomes a pre-release.

With the GitHub CLI: `gh workflow run release.yml -f version=minor`.

**By tag:** set the version in `apps/desktop/package.json` yourself, commit, then

```sh
git tag vX.Y.Z
git push origin vX.Y.Z
```

The tag must match the version in `apps/desktop/package.json`.

The workflow then:

1. runs the full CI (`ci.yml`) on the tagged commit, on every OS: lint, typecheck, format, tests
   with coverage thresholds, build, audit, engine performance and E2E (CI's own packaging is
   skipped: steps 2 and 3 package, check and start the real installers). Nothing is built until all
   of it passes; when a macOS job only lacked a runner,
   `gh run rerun <id> --failed` retries it and keeps the tag;
2. on each OS, builds and packages: NSIS on Windows (x64 + arm64), dmg + zip on macOS
   (x64 + arm64, hardened runtime; notarised when signed), deb + AppImage on Linux (x64);
3. reads the Electron fuses back from each packaged app and starts it once;
4. only when the builds on all three OSes passed, creates **one draft** GitHub release with every installer and
   the update metadata (`latest*.yml`), release notes
   (downloads, unsigned warnings, the 1.x upgrade note for 2.0.0) and the generated changelog.
   Running the workflow again for the same tag replaces the files of the existing draft.

Only one release runs at a time.

## 4. Check the draft, then publish

- All installers are present: Windows (x64, arm64), macOS (x64, arm64;
  dmg and zip) and Linux (deb, AppImage), plus the `.yml` and `.blockmap` files.
- When signed: Windows installers show a signature (file properties → Digital signatures); macOS
  apps pass `spctl -a -vv` and `xcrun stapler validate`.
- Edit the release notes if needed, then **Publish release**. Installed apps find it at their next
  check (at start-up and every 6 hours). A draft is invisible to the updater.

## 5. Verify the update from N to N+1 (manual, once per release line)

Locally, `pnpm verify:update` in `apps/desktop` (Windows) builds 2.0.0 and 2.0.1 against a local
feed and checks that 2.0.0 finds, downloads and verifies 2.0.1. It installs nothing.

The full check is manual, because it installs software:

1. Install version N from the previous release.
2. Publish version N+1 as above.
3. Start N: within a few seconds the sidebar's version row shows "Downloading N%". Once the
   download is done, a "Restart to install" card appears above Settings, with a one-time toast.
4. Click **Restart to install**. The app restarts as N+1 (Settings → About shows the new version);
   jobs, settings and presets are kept.
5. Record the result in `docs/VERIFICATION.md`.

## Local packaging (unsigned)

In `apps/desktop`, `pnpm dist` builds unsigned installers for the current OS into
`apps/desktop/release`; `pnpm dist:dir` builds only the unpacked app. Use
`pnpm verify:fuses` and `pnpm smoke:packaged` (optionally with a path) to
check a local package. Unsigned builds are for development only.
