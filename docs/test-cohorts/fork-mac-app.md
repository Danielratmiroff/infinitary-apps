# The budget of the fork's Mac app tests

This row belongs to the table of budgets in `docs/test-cohorts.md`.

| File | Depends on | Budget |
| --- | --- | --- |
| `tests/fork-mac-app.test.ts` | the fork's signing certificate made and restored by the system's `openssl`, and its Mac app's publish step in bash with a stand-in `gh` | 5 s default |
