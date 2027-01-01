# A heavy run's lost stop signal

`src/core/placed/loadLostStop.integration.test.ts` starts the native supervisor and the real receipt worker and launcher,
with a small Node program that loses its first termination signal in place of one helper,
and compiles the supervisor's source once more with a fork of the test's own.
It runs in the integration cohort with the 5 s default budget; its slowest case took 0.5 s on a Mac.
It is on the Mac list (`scripts/mac-unit-tests.ts`), since only a Mac's bash 3.2 blocks a signal while its trap runs.
