---
paths:
  - 'apps/desktop/src/main/**'
  - 'apps/desktop/src/engine-host/**'
---

# Main process

- `index.ts` imports only what the first window needs. Everything else goes behind the lazy `import('./bootstrap')`; one static import of the core undoes the start-up work.
- Job status changes go through `transition()`; only `recover()` writes it directly. Do everything that can throw before `transition(id, 'running')`: a later failure leaves the job holding a slot until restart.
- A capture whose proxy was deleted fails. It never falls back to a direct connection, which would expose the user's address.
- The exit-region check runs by itself after a proxy is saved or tested, and always through that proxy. The owner chose this: ask before removing it.
- Failures that users see use `message('…')` keys, not English literals. Log lines are English.
- Every window and view keeps `sandbox`, `contextIsolation` and no `nodeIntegration`. Capture and preview page views have no preload, deny permissions and use in-memory partitions.
- Only modules that main or the engine host load at runtime belong in `dependencies`; Vite bundles the rest, and electron-builder ships `dependencies` only.
- `bootstrap.ts`, `windows.ts`, the capture and preview `window.ts` files and the preloads are excluded from coverage. Check changes there with `pnpm build`, then the E2E specs.
