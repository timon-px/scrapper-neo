# Scrapper 2.0

Electron + TypeScript + React pnpm monorepo. Overview and scripts: `README.md`; architecture: `docs/ARCHITECTURE.md`; dated gap-filling decisions: `docs/DECISIONS.md`.

## Localization

Always develop new features in English first. Never hardcode user-facing strings. After functionality is complete, update the translation files for every supported language and run `pnpm i18n:check`.

How it works, plural categories per language and what is never translated: `docs/I18N.md`.

## Before committing

`pnpm lint` (zero warnings), `pnpm typecheck`, `pnpm test:coverage`, `pnpm i18n:check`, `pnpm exec prettier --check .`, then `pnpm build` and `pnpm e2e`.

## Releases

Before starting a release, add its user-facing changes to `CHANGELOG.md` (newest first; pre-releases marked). The Release workflow in `docs/RELEASING.md` bumps the version and tags it.

## Never

- Commit secrets. Signing credentials and tokens come from CI secrets only.
- Send proxy passwords to the renderer.
- Move a published release tag.
