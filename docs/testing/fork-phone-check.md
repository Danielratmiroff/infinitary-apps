# The phone check in a fork

The project's phone Macs serve only the project, so a fork's `phone.yml` takes GitHub's free Mac instead: the hosted label `xcode-27`, which a public repository pays nothing for.
It needs no signing, no sign-in and no setting in the fork.
A fork that names its own queues in `MAC_QUEUES` keeps them, and the project's own routing stays as it was ("Each Mac job's kind and size" in `docs/testing.md`).

Request it for the parts you need, on your branch's pushed version:

```sh
gh workflow run phone.yml --ref <branch> -f parts="rest join-activity"
```

With no `device`, short parts of the iPhone and the iPad share one job, so one Mac from GitHub is enough for both.
Adding `-f recording=true` keeps each journey's clips at real speed beside its pictures and logs ("The phone check on request" in `docs/testing.md`).
Recording takes about a third of that Mac's pace from the journey it films, so ask for the clips in a request of their own and judge the check by the one without.
Once it ends, a second request with `evidence_run=<the run's id>` exports the Home pictures and clips into the small `native-scene-evidence` artifact.

## What GitHub's Mac needs

GitHub's Mac has 3 processors and 7 GB of memory, less than the phone Macs the check's limits were measured on.
At those limits its app build and its package tests were ended while they were still compiling.
So on that Mac alone:

- each job builds the app for itself, in a step of its own before any simulator starts;
- `INFINITARY_PHONE_MAC_SLOWDOWN` in `phone.yml` makes each limit in `scripts/phone-deadlines.ts` and `scripts/phone-simulator.ts` eight times as long,
  and the steps' own limits are longer too,
  so raise it there when that Mac still ends a command that was working;
- the same number makes the Swift package's tests run one at a time, since all at once each waited behind the others past its own 20 seconds,
  makes the checks that count what Home draws wait eight seconds, not one, for it to come to rest,
  makes a call on the test home wait that much longer for the next words (`QUIET_TURN_MS`) and for the phone to say what a move came to (`MOVE_WAIT_MS`),
  through `INFINITARY_LIVE_VOICE_SLOWDOWN` (`src/core/standIns.ts`),
  and lets a tap on an orbiting crewmate be made again, since that Mac's touch can land where the crewmate no longer is;
- a step selects the Xcode `scripts/phone-pin.json` names, since the image's default moves on with each new Xcode;
- a step fetches the pinned iOS 27.0 simulator again, since image `20261216.0451` [hangs the one it came with](https://github.com/actions/runner-images/issues/15609).

The first check that passed there took 41 minutes for one short iPhone part:
3 minutes to fetch the simulator again,
11 to build the app,
9 for the package tests and 10 for the part itself,
five times its recorded time.

## When GitHub gives no Mac

GitHub cancels a job it finds no Mac for after 15 to 25 minutes,
with no runner,
no step and the annotation "The job was not acquired by Runner of type hosted even after multiple attempts" ([actions/runner-images#15616](https://github.com/actions/runner-images/issues/15616)).
No test ran, so rerun the run's failed jobs until one is placed.
Each job builds and runs on its own, so the ones GitHub placed keep their results while the others are asked for again.

`tests/phone-ci.test.ts` holds where a fork's job runs and what it does first, and `tests/phone-deadlines.test.ts` that one setting lengthens every limit.
