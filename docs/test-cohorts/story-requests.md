# One pull request per story

`src/core/orchestrator/storyChain.git.test.ts` has a budget of 20 s (Mac slowest of five runs about 3.7 s).
It runs real git for an approved plan's local sub-tasks and the last task starting from their commits, at the run's own priority.

`src/core/orchestrator/storyOpening.git.test.ts` keeps the 5 s default (Mac slowest case 0.2 s).
It runs real git for the branch a held request opens from.
