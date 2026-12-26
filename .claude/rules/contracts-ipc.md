---
paths:
  - 'packages/contracts/**'
  - 'apps/desktop/src/main/ipc/**'
  - 'apps/desktop/src/main/*/controller.ts'
  - 'apps/desktop/src/preload/**'
---

# Contracts and IPC

- A type or rule that two processes share is defined once, in `packages/contracts`. It stays platform-free: no Node, Electron or React.
- Every channel has a Zod input schema that bounds strings and arrays, and an output type. Never trust a renderer value that skipped the schema.
- Choose the channel's set (app, capture or preview) deliberately. A toolbar never gains an app channel, and a page view has no bridge at all.
- Never return a secret. The renderer may send a password once; it gets back `hasPassword`. Copying a proxy string happens in main (`proxies.copy`).
- Paths from the renderer go through `PathGuard` before anything opens them.
- Zod messages are lookup keys: `issueText` finds the translation by the exact English sentence. When you add or reword one, change `validation.*` or `issues.*` in `packages/i18n/locales/en.json` to match. `pnpm i18n:check` cannot see a mismatch.
- Many of these schemas also read stored data: check `.claude/rules/persistence.md` before tightening one.
- `ipc.test.ts` and `preview.test.ts` fail on a missing handler for app and preview channels. Nothing checks capture channels.
