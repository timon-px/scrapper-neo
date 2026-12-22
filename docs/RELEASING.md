# Releasing

How to publish a new version of Scrapper (Full) and Uniqueizer. Releases are built, signed and
uploaded by `.github/workflows/release.yml`; nothing is signed on a developer machine.

## 1. Secrets (once)

Signing credentials and tokens come from repository secrets only. Never commit them, and never
put them in `electron-builder.config.cjs` or `.env` files in the repository.

| Secret                                                     | Used for                                                               |
| ---------------------------------------------------------- | ---------------------------------------------------------------------- |
| `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD`                     | Windows Authenticode certificate (base64 .pfx or URL) and its password |
| `CSC_LINK`, `CSC_KEY_PASSWORD`                             | macOS Developer ID Application certificate (.p12) and its password     |
| `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` | Notarisation with an Apple ID, or…                                     |
| `APPLE_API_KEY`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`    | …notarisation with an App Store Connect API key                        |

`GH_TOKEN` is the workflow's own `GITHUB_TOKEN`. The repository variable `LINUX_MAINTAINER`
(`Name <email>`) sets the deb maintainer. The workflow builds with `RELEASE=true`, which makes
signing mandatory: a missing certificate fails the build instead of producing an unsigned
installer.

## 2. Before tagging

1. On `main`, CI is green on Windows, macOS and Linux (lint, typecheck, format, tests with coverage
   thresholds, build, edition check, audit, engine performance, E2E, packaged smoke test).
2. Run the app performance spec on the release machine and record the numbers in
   `docs/VERIFICATION.md`:
   ```sh
   pnpm build
   pnpm perf:e2e
   ```
3. Set the new version in `apps/desktop/package.json` (`X.Y.Z`) and commit it.

## 3. Tag and draft release

```sh
git tag vX.Y.Z
git push origin vX.Y.Z
```

The workflow then, for each OS and each edition:

1. checks that the tag matches `apps/desktop/package.json`, then runs the unit tests;
2. builds the edition and packages it: NSIS on Windows (x64 + arm64, signed), dmg + zip on macOS
   (x64 + arm64, signed, hardened runtime, notarised), deb + AppImage on Linux (x64);
3. uploads the installers and update metadata to a **draft** GitHub release (`latest*.yml` for
   Full, `uniqueizer*.yml` for Uniqueizer);
4. reads the Electron fuses back from the packaged app and starts it once.

## 4. Check the draft, then publish

- All installers are present: Scrapper and Uniqueizer for Windows (x64, arm64), macOS (x64, arm64;
  dmg and zip) and Linux (deb, AppImage), plus the `.yml` and `.blockmap` files.
- Windows installers are signed (file properties → Digital signatures). macOS apps pass
  `spctl -a -vv` and `xcrun stapler validate`.
- Write the release notes. **2.0.0 on macOS:** tell users of 1.x to delete the old app
  (`com.timonpx.scrapper`) themselves; it has a different bundle ID, so 2.0 installs beside it.
  On Windows, the installer offers to uninstall 1.x; the Linux package upgrades it.
- Publish the release. Installed apps find it at their next check (at start-up and every 6 hours).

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
