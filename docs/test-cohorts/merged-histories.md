# The budgets of the checks on a change that merges another history

These rows belong to the table of budgets in `docs/test-cohorts.md`.

| File | Depends on | Budget |
| --- | --- | --- |
| `src/core/orchestrator/changeMerge.histories.git.test.ts` | real git: a project folder, a bare host that merges the way it is asked and a clone that pushes to it, at the run's own priority | 15 s (Mac slowest case 0.8 s) |
| `src/core/batches/combine.histories.test.ts` | real git against a bare host, at the run's own priority | 10 s (Mac slowest 1.3 s) |
| `src/core/workspace/mergedHistories.git.test.ts` | real git, at the run's own priority | 5 s default |
