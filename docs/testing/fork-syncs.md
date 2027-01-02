# A fork's branch that brings upstream in

Repo rule: this is how this repository's forks check their changes, and no app behavior reads it.

A fork takes upstream's changes through a branch that merges upstream's `main` and repairs what clashes.
Measured from the fork's own `main`,
that branch answers for every change upstream merged since the last one:
each test file upstream edited repeats three times and fails when it comes near its time limit (`docs/testing/near-limit-tests.md`),
and a few weeks of upstream select most of the test files and journeys there are.

So the branch check measures such a branch from the newest commit of upstream's `main` it holds.
What differs from that version is what the fork adds to upstream,
its earlier changes and the branch's own repairs alike,
so each of them is checked again over upstream's new code.
A test or journey that only upstream edited, and that none of the fork's files reach, is not selected, since upstream's own batch run passed it at that version.
The typecheck and `pnpm check` read the whole branch.
The check of work nothing can wait for passes on the branch that first brings it in, since the fork's `main` has no list yet (`docs/background-work.md`, "A new start").
The browser tests, the build and the critical path run when the fork's own files call for them, as on any branch.

The trade: a test only upstream edited that fails on the fork's machines alone shows after the merge,
in the fork's check of its `main`,
which runs every test and journey (`docs/testing/fork-main-check.md`).

## How the check finds the version

In a repository GitHub marks as a fork,
the shared base step (`.github/actions/change-base`) asks GitHub for the repository it was forked from and the newest commit the branch shares with that one's default branch (`upstream-version.py`).
It uses the commit only when the fork's `main` does not hold it yet,
so the fork's other branches start where they left `main`.
A pushed branch that adds no merge commit asks nothing, and so does one built on a batch's or practice version.

The `Measured from upstream` notice names the version,
the jobs that choose tests and journeys read it as `CHANGE_BASE`,
and the journeys request repeats only the journeys edited since it.
The code checks keep `CHANGE_BASE` where the branch left the fork's `main`,
since the release notes, the migration order and `pnpm check` read the fork's own records,
and take only two things from the version: their count of test parts, through the step's `upstream` output, and the size headroom's base, `SIZE_BASE`.
A file upstream grew past the warning line passes, and one the fork's own lines take past it still fails.
A pull request's checkout holds two commits,
so the step fetches upstream's version alone and links it to the merge commit there (`git replace --graft`).

When GitHub gives no answer in three tries the step fails with an `Upstream version unread` error, so the check is run again:
a job that fell back to `main` would split the tests into other parts than the rest and leave some unrun.
Where the run's token sees no upstream, as with a private one, every job measures from `main` with an `Upstream version unknown` warning.

## Working on such a branch

- Name the version the notice names as the base of a local run, such as `pnpm test:repeats --base <version>`.
- To run failed journeys again, rerun the branch check's failed jobs.
  A journeys request by hand reads the change from `main`, so it proves the list only when it names every journey upstream's changes reach.

`tests/release-workflows-fork-sync.test.ts` holds which version each kind of branch is measured from,
and `tests/journey-status-git.test.ts` when an earlier version's journeys still count.
