# A home folder the crew's clients live in

A test that boots the core with a crew on real or stand-in client programs, and removes the home folder those programs live in, waits for them first.
A quit waits only for the crewmates it cuts mid-turn, never for an idle one's client (`docs/claude-client.md`, `QUIT_SETTLE_MS`).
A Claude client writes the last of its transcript as it exits,
and the app then copies it into the task's folder,
so a home removed as the core's `dispose` returns can come back and fail the run after every test passed.
The test mocks the core's session factories with `trackedSessionFactories` and awaits `sessionsClosed` between `dispose` and the removal (`tests/helpers/trackedSessions.ts`),
as `src/core/core.outsidePlaces.integration.test.ts` does.
