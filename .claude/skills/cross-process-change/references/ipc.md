# IPC channel or event

## Channel

1. `packages/contracts/src/ipc.ts`: a bounded Zod input schema and the output type, in the right set: app, capture or preview.
2. `apps/desktop/src/main/ipc/handlers.ts` (app), or the capture or preview controller. **Silent** for capture: no test checks that every capture channel has a handler.
3. The service method. If it needs Electron, add it to `Platform` in `apps/desktop/src/main/platform.ts` so tests can fake it.
4. `apps/desktop/src/main/bootstrap.ts` if it needs a new dependency. **Silent** when that dependency is optional in `HandlerServices`.
5. Renderer: `call('area.name', input)` with a key from `keys` in `lib/queries.ts`.
6. Invalidate or update every cached query the call makes stale. **Silent.**
7. `apps/desktop/test/renderer/fake-api.ts`. **Silent:** an unknown channel returns `null`.
8. Tests: behaviour and refusal in `apps/desktop/test/main/ipc.test.ts`, and the screen's test.

The preloads are generic and need no change.

## Event

1. `packages/contracts/src/events.ts`.
2. Emit it from main. Batch or throttle anything frequent.
3. Subscribe in `apps/desktop/src/renderer/app/events.ts` and update the cache or store there. **Silent** if missed.
4. Events to the capture and preview toolbars are sent separately and are not type-checked. **Silent.**
