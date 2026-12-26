---
name: cross-process-change
description: Ordered recipes for Scrapper changes that cross process or storage boundaries, with the steps no test catches. Use when adding or changing an IPC channel or event, a settings field, a preset or job option, or the database schema.
---

# Cross-process change

Read only the recipe you need, then follow it in order:

- IPC channel or event: [references/ipc.md](references/ipc.md)
- Settings field, preset option or job option: [references/settings.md](references/settings.md)
- Database schema: [references/database.md](references/database.md)

For all three:

1. If the change adds a new area, table or trust boundary, run the `architect` agent first.
2. Work from the contract outwards: contracts, main, engine if needed, renderer, tests.
3. Each recipe marks steps as **silent** when lint, types and tests all pass without them. Check those by hand.
4. Text comes last: finish in English, then use the `translate` skill.
5. Finish with the `gates` skill and the `boundary-reviewer` agent.
