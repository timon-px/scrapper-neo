# Releasing

How to publish a new version of Scrapper (Full) and Uniqueizer. Releases are built, checked,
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

## 1a. Public update feed (once)

Installed apps check for updates without signing in, so they can only read the releases of a
**public** repository. While this source repository is private, releases go to a separate public
repository that holds nothing but releases:

1. Create a public repository, for example `scrapper-releases`, with a README (it needs one commit:
   a published release tags its default branch).
2. Create a fine-grained personal access token limited to that repository, with **Contents: Read
   and write**. Save it in this repository as the secret `RELEASES_TOKEN`.
3. Set the repository variable `RELEASES_REPO` to `owner/scrapper-releases`.

The release workflow then bakes that feed into every build (`app-update.yml`) and creates the
draft in the public repository, without the private commit history in its notes. Apps installed
from a build made before the feed was set keep checking the old feed and must be reinstalled once.

Without `RELEASES_REPO`, the draft goes to this repository with the workflow's own `GITHUB_TOKEN`;
that only works for updates if this repository is public. A `RELEASES_REPO` without the token
stops the release before anything is tagged.

## 2. Before releasing

1. On `main`, CI is green on Windows, macOS and Linux (lint, typecheck, format, tests with coverage
   thresholds, build, edition check, audit, engine performance, E2E, packaged smoke test).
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

1. runs lint, typecheck and the unit tests on the tagged commit;
2. for each OS and edition, builds and packages: NSIS on Windows (x64 + arm64), dmg + zip on macOS
   (x64 + arm64, hardened runtime; notarised when signed), deb + AppImage on Linux (x64);
3. reads the Electron fuses back from each packaged app and starts it once;
4. only when all six builds passed, creates **one draft** GitHub release with every installer and
   the update metadata (`latest*.yml` for Full, `uniqueizer*.yml` for Uniqueizer), release notes
   (downloads, unsigned warnings, the 1.x upgrade note for 2.0.0) and, in this repository, the
   generated changelog. With `RELEASES_REPO` set, the draft is in that public repository.
   Running the workflow again for the same tag replaces the files of the existing draft.

Only one release runs at a time.

## 4. Check the draft, then publish

- All installers are present: Scrapper and Uniqueizer for Windows (x64, arm64), macOS (x64, arm64;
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
3. Start N: within a few seconds the sidebar shows the update dot, and the "Update ready —
   Restart to install" toast appears once the download is done.
4. Click **Restart to install**. The app restarts as N+1 (Settings → About shows the new version);
   jobs, settings and presets are kept.
5. Record the result in `docs/VERIFICATION.md`.

Repeat steps 3–4 for Uniqueizer, which updates from its own channel.

## Local packaging (unsigned)

In `apps/desktop`, `pnpm dist` / `pnpm dist:uniqueizer` build unsigned installers for the current OS into
`apps/desktop/release/<edition>`; `pnpm dist:dir` builds only the unpacked app. Use
`pnpm verify:fuses` and `pnpm smoke:packaged` (with `full`, `uniqueizer` or a path) to
check a local package. Unsigned builds are for development only.
