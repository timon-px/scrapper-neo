---
paths:
  - 'e2e/**'
  - 'packages/*/test/**'
  - 'apps/desktop/test/**'
  - 'vitest.config.ts'
---

# Tests

Tests are written on one OS and run on three. These all passed locally on Windows and failed on CI.

- Assert the end state, never an exact sequence of events or calls: CI runners are slower.
- Press `ControlOrMeta+…`, never `Control+…`. Compare temp paths with `realpathSync`, because macOS links `/var` to `/private/var`.
- CI screens are small: use `setViewport` and `scrollToTop` from `e2e/tests/support/app.ts`. Run axe with `scanA11y`, which waits for animations.
- A click that closes its own window can reject after it worked: see `clickClosingToolbar` in `interactive.spec.ts`.
- Clear timers on unmount and dispose services, or they fire inside the next test.
- Linux CI has no secret store, so `safeStorage` is unavailable and the proxy login test is skipped there.
- The fake API in `apps/desktop/test/renderer/fake-api.ts` returns `null` for unknown channels. Add new ones, or the screen test proves nothing.

Keep gates honest:

- `pnpm e2e` tests the built app in `out/`. Run `pnpm build` first or it checks old code.
- A missing screenshot baseline is created and passes. "Writing actual" in the output is not a pass. Baselines exist for Windows only, so visual changes are compared only there.
- Never make a check pass by lowering a coverage threshold, widening an exclusion or `maxDiffPixelRatio`, adding `.skip` or `eslint-disable`, or refreshing baselines in bulk. If one of these is right, say so and why.
- When a test fails on one OS only, add a diagnostic to its failure message before guessing at a fix.
