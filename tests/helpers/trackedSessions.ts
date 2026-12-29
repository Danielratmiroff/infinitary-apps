import type * as HomeSessionFactories from "../../src/core/session/homeSessionFactories";
import type { SessionFactories, SessionFactory } from "../../src/core/session/session";

/**
 * `src/core/session/homeSessionFactories.ts` that keeps each model session a
 * booted core opens until it has closed, for the `vi.mock` of a test file
 * whose crew runs on client programs that live in a home folder it removes:
 *
 * ```ts
 * vi.mock("./session/homeSessionFactories", async (importOriginal) =>
 *   (await import("../../tests/helpers/trackedSessions")).trackedSessionFactories(importOriginal),
 * );
 * ```
 *
 * A quit waits only for the crewmates it cuts mid-turn, never for an idle
 * one's client (docs/claude-client.md, `QUIT_SETTLE_MS`). A Claude client
 * writes the last of its transcript as it exits, and the app then copies it
 * into the task's folder; each makes the folders it needs, so a home removed
 * as the quit returns comes back. It goes only after `sessionsClosed`.
 */
export async function trackedSessionFactories(
  importOriginal: <T>() => Promise<T>,
): Promise<typeof HomeSessionFactories> {
  const real = await importOriginal<typeof HomeSessionFactories>();
  tracked = true;
  return {
    ...real,
    startHomeSessionFactories: (options) => {
      const { pi, claude, antigravity } = real.startHomeSessionFactories(options);
      return {
        pi: tracking(pi),
        ...(claude ? { claude: tracking(claude) } : {}),
        ...(antigravity ? { antigravity: tracking(antigravity) } : {}),
      } satisfies SessionFactories;
    },
  };
}

/** The end of each session the core opened, or is opening, that has not closed. */
const open = new Set<Promise<void>>();
let tracked = false;

function tracking(factory: SessionFactory): SessionFactory {
  return {
    ...factory,
    open: (spec) => {
      const opening = factory.open(spec);
      const closed: Promise<void> = opening
        .then(
          (session) => session.closed(),
          () => undefined,
        )
        .finally(() => open.delete(closed));
      open.add(closed);
      return opening;
    },
  };
}

/**
 * Resolves once every session the core opened has closed: its client has
 * exited and the app's copy of its record is written. Call it after the
 * core's `dispose`, which lets go of each; before it, an idle session never
 * closes.
 */
export async function sessionsClosed(): Promise<void> {
  if (!tracked) {
    throw new Error(
      "sessionsClosed waits on the core's model sessions: mock ./session/homeSessionFactories with trackedSessionFactories in this test file.",
    );
  }
  while (open.size > 0) await Promise.allSettled([...open]);
}
