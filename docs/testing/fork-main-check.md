# Main's check in a fork

In a fork, `main.yml` runs every lane it runs in the project, with its Mac lanes in five jobs instead of 23, and starts no alpha, whether a push or a person started it.
GitHub runs [five Mac jobs at once](https://docs.github.com/en/actions/reference/limits) for a personal account on any plan.
It leaves most of a list of 23 with no machine until it cancels them, 40 to 70 minutes on,
so a fork's main would read failed after every merge and hide a failure that is real.

The five jobs are the split the project's own Macs take ("Journey groups by measured time" in `docs/testing.md`):
the replay gate and package,
the unit files,
one parallel journeys job and two desktop groups.
They hold every test the 23 hold, the thirteenth desktop group's journeys included.
Each job installs and builds before its journeys, about seven minutes on GitHub's Mac, so five longer jobs also ask for far fewer minutes than 23 short ones.

## The Macs GitHub never gave it

Five is what GitHub allows at once,
not what it gives:
in the run the split was measured on,
two of the five jobs got a Mac and passed,
and GitHub cancelled the other three with no machine after about 50 minutes,
which ends a run failed.
So in a fork `unplaced-jobs.yml` reads main's own check too once it ends ("A job GitHub never placed" in `docs/testing.md`).
When every job that neither passed nor skipped is one GitHub never placed, it asks GitHub to rerun those jobs alone.
Every job that passed keeps its result, so each attempt asks for fewer Macs, and main turns green once the last of them passes.
Main reads failed for the moments between one attempt's end and the next one's start.

It asks until the run's sixth attempt,
twice the three attempts that two Macs each would take,
and only while main has no newer check:
a newer one covers the same files,
and a rerun would wait in its place.
A failed test, or a job a person or a newer run cancelled, reruns nothing, so a real failure stays red.
The project's own main check is never retried.

## How a run knows it is a fork's

`main.yml` reads GitHub's own `fork` mark on the repository and passes `few_mac_jobs` to `verify.yml`, which keeps that split though GitHub's Macs run the jobs.
A fork gets none of the project's signing keys, so its run starts no alpha.
The wait for the previous run's alpha still holds a check started within ten minutes of a passed one, since it cannot tell a fork's missing alpha from one about to start.

`tests/release-workflows-main-check.test.ts` holds which jobs a fork's run shows,
`tests/release-workflows-runners.test.ts` that its five Mac jobs run every journey once,
and `tests/unplaced-jobs.test.ts` when it asks for its missing Macs again.
