# Settings field, preset option or job option

## Settings field

1. `packages/contracts/src/settings.ts`: the field, with `.default()`.
2. `defaultSettings()` in the same file if the default depends on the platform.
3. The code that uses it, and its side effect when it changes (`onChange` in `bootstrap.ts`, or the handler). Cover `settings.reset` and import as well as `settings.update`. **Silent.**
4. The section in `apps/desktop/src/renderer/features/settings/sections/`. Clearing an optional field sends `null`; `undefined` is dropped. **Silent.**
5. Tests in `packages/contracts/test/settings.test.ts` and `apps/desktop/test/main/services.test.ts`. Include loading JSON stored before the field existed.

Export and import carry whole sections, so an ordinary field needs nothing there.

**Changing or narrowing a field:** a stored section that no longer parses is replaced whole by its defaults, saved proxies included. Convert the old value in `load()` and test with old JSON. **Silent.**

**A secret:** it must be encrypted and absent from `settings.get`, exports and logs. The full list of places is in `.claude/rules/persistence.md`. **Silent.**

## Preset or job option

1. `ScrapeOptions` or `UniqueizeOptions` in `packages/contracts/src/jobs.ts`, with a default. Without one, stored presets fall back to the factory options and imports skip them. **Silent.**
2. The factory defaults in `packages/contracts/src/presets.ts`.
3. The option controls on the screen, which the preset editor shares.
4. The engine code that uses it.
5. Tests: a stored preset and a re-run of an old job, both without the field.

"If the result already exists" is a setting, not a preset option. Keep it that way (`docs/DECISIONS.md`, 2026-12-24).
