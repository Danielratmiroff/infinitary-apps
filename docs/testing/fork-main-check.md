# Main's check in a fork

In a fork, `main.yml` runs the Linux lanes and the startup fixtures alone, runs no Mac lane and starts no alpha, whether a push or a person started it.
GitHub's shared Macs leave most of a fork's Mac jobs with no machine until they are cancelled,
and a fork gets none of the project's signing keys,
so its main would read failed after every merge and hide a failure that is real.

The `sort` job reads GitHub's own `fork` mark on the repository and names every lane of main's full check but `MAC_LANES` (`scripts/check-lanes.mjs`), so a new Linux lane runs in a fork too.
When the `sort` job itself fails, the run falls back to the full check with its Mac lanes, as in the project.

A fork's merges leave the code only a Mac runs unchecked,
so run the tests that need one on a Mac before relying on that code ("Main's desktop release check" in `docs/testing.md` names what those lanes hold).
The wait for the previous run's alpha still holds a check started within ten minutes of a passed one, since it cannot tell a fork's missing alpha from one about to start.

`tests/release-workflows-main-check.test.ts` holds which jobs a fork's run shows.
