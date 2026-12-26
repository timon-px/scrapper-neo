---
paths:
  - 'apps/desktop/src/renderer/**'
---

# Renderer

- No user-visible literal: text, `aria-label`, placeholder, toast. Use `t('section.key')`. Nothing detects a hardcoded string. Format numbers, sizes and dates with `lib/format.ts`.
- Show errors with `errorText`, validation with `issueText` and job warnings with `warningText`, not `error.message`.
- Talk to main through `call` and `subscribe`, and take query keys from `keys` (`lib/queries.ts`). After a mutation, check which cached queries it makes stale.
- Never import `@scrapper/engine`; shared rules come from `@scrapper/contracts`.
- Build with `components/ui` and the design tokens. New layout uses logical properties (`ps-*`, `me-*`, `start-*`, `text-start`).
- Cut-off text uses `TruncatedText`, not a `title` attribute.
- Tooltips, popovers, menus and dialogs come from `components/ui`, which reports them through `LayerContext`. An overlay that does not is clipped in the 48 px capture toolbar.
- Initial focus never lands on a Close button: its tooltip opens and swallows the first Esc.
- Look at the result at 900 and 1280 px, in both themes, and with a long language such as German.
