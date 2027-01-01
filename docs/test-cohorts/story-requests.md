# One pull request per story

`src/core/orchestrator/storyChain.git.test.ts` has a budget of 20 s (Mac slowest of five runs about 3.7 s).
It runs real git for an approved plan's sub-tasks merging into the story's local feature branch and the last task taking it up, at the run's own priority.

`src/core/orchestrator/storyOpening.git.test.ts` keeps the 5 s default (Mac slowest case 0.2 s).
It runs real git for the branch a held request opens from.
