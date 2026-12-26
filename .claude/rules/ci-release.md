---
paths:
  - '.github/**'
  - 'apps/desktop/scripts/**'
  - 'apps/desktop/build/**'
  - 'apps/desktop/electron-builder.config.cjs'
  - 'pnpm-workspace.yaml'
  - 'patches/**'
---

# CI, packaging and dependencies

- Actions are pinned to a commit SHA with a `# vX.Y.Z` comment. To update one, resolve the tag with `gh api repos/<owner>/<repo>/commits/<tag> --jq .sha`.
- Workflow flags are off by default. On push and schedule there are no inputs, and a missing one equals false; a default-true flag once skipped packaging without a sign. After changing a workflow, look for unexpectedly skipped steps: they show green.
- An unset secret arrives as an empty string, and electron-builder reads an empty `CSC_LINK` as a path. Unset it first.
- Jobs without a checkout must pass `--repo` to `gh`.
- CI packages an unpacked app; only a release builds the installers. After a packaging change, build the real one locally (`pnpm dist` in `apps/desktop`), then run `pnpm smoke:packaged`.
- "Not acquired by Runner" on macOS is GitHub capacity, not a bug: `gh run rerun <id> --failed` keeps the tag. After two tries, report it instead of retrying.
- Do not change without reading its row in `docs/DECISIONS.md`: `appId`, the deb name `scrapper`, `mac.executableName`, the AppImage runtime, the Linux icon sizes, `npmRebuild: false`, the fuses. Each keeps old installs updating or fixes a shipped bug.
- The `domutils` pin, its patch and the overrides belong together. Dropping the pin brings back a denial-of-service advisory; dropping only the patch breaks css-select.
- TypeScript 6.0 and ESLint 9 are held back for plugin support. A new package with an install script must be listed in `allowBuilds`, or CI's frozen install fails.
- The repository must stay public: installed apps read its releases to update.
