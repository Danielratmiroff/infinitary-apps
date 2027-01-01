# The budget of the prompts' load on its own

This row belongs to the table of budgets in `docs/test-cohorts.md`.

| File | Depends on | Budget |
| --- | --- | --- |
| `src/core/pi/piResources.isolation.test.ts` | the served prompts and everything they import, loaded from nothing in a worker of its own while other files load beside it | 30 s (GitHub's hosted Ubuntu over 5.2 s, where the 5 s default stopped it twice; Mac 1.2 s) |
