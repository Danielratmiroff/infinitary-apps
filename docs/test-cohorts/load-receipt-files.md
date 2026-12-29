# The launch receipt's temporary files

`src/core/placed/loadReceiptFiles.integration.test.ts` starts the real receipt worker, launcher and curl in a process group that the test cancels or kills,
with an `mktemp` that signals the group and a local port that takes the request and never answers.
It runs in the integration cohort with the 5 s default budget; its slowest case took 0.2 s on a Mac.
