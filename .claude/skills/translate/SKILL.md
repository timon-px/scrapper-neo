---
name: translate
description: Bring all 10 non-English catalogs in step with English once a feature's English text is final. Use after adding, changing or removing user-visible text, a validation message or an engine warning, and before committing it.
---

# Translate

Start only when the English wording is final. Rules and plural categories are in `docs/I18N.md`.

1. **Find what changed.** `git diff HEAD -- packages/i18n/locales/en.json`, or against the last commit where the catalogs matched. A reworded English string needs new translations although no check says so.
2. **Look for text outside the catalog.** Search the changed `.tsx` and `.ts` files for literals in JSX, `aria-label`, `placeholder`, `title`, toasts and dialogs. `i18n:check` does not see them.
3. **Check text that is matched by its English sentence:**
   - Zod messages against `validation.*` and `issues.*` in `en.json`, character for character;
   - engine warnings against `WARNINGS` in `apps/desktop/src/renderer/lib/i18n.ts` and `warnings.*`.
4. **Translate in this session, one language after another.** Before choosing a term, search that catalog for how it already names the thing and reuse it.
   - Register: German Sie, French vous, Spanish tú, Portuguese (Brazil) você, Italian tu, Dutch je, Polish ty, Turkish polite imperative, Ukrainian ви, Russian вы.
   - Keep `{{placeholders}}` and `<tags>`. Give each plural key the categories of its language. In Ukrainian and Russian, `one` also covers 21 and 31, so it must include `{{count}}`.
   - Never translate the product name, URLs, file names, log text or error codes.
   - Buttons and table headers are narrow: prefer a short natural word to a literal one.
5. **Remove keys** that English no longer has.
6. **Run** `pnpm i18n:check` and `pnpm exec prettier --check packages/i18n`.
7. **Look for copied English:** list changed keys whose value equals the English one. Each must be right as it is, such as a product name or "Status" in German.
8. For new layouts, look at German and Russian at 900 px.

Report the keys changed, anything left in English and why, and phrases you are unsure of. The translations are AI-written and not reviewed by native speakers; do not describe them as reviewed.
