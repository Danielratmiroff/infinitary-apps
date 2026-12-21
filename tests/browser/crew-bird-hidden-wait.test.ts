import { expect, test } from "vitest";
import { commands } from "vitest/browser";
import { openCrewWindow, paint, ringSize } from "./crewOrbit";

/**
 * The approved Glasswing card: a working bird lifts its wing, and a bird that rests in a wait rings dashed.
 * Home stops drawing while the page is hidden and catches the crew model up when it shows again (docs/renderer.md,
 * "When the figures can be seen"), so a worker that turned into a wait while hidden must come back already in its
 * ring, not lifting and not easing into it on screen.
 *
 * Data: the story's one crewmate, moved between postures by the same task_changed events the core sends.
 * Completion signal: the painted ink of the crew layers, one reading per animation frame.
 * Platform prerequisites: none. Shared resources: the one window this file draws.
 */

const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Chromium's report of a window nobody can see, as a minimized or covered window's page reads it. */
function pageHidden(hidden: boolean): void {
  if (hidden) Object.defineProperty(document, "hidden", { value: true, configurable: true });
  else Reflect.deleteProperty(document, "hidden");
  document.dispatchEvent(new Event("visibilitychange"));
}

async function inkOverFrames(count: number): Promise<number[]> {
  const ink: number[] = [];
  for (let i = 0; i < count; i++) {
    await frame();
    ink.push(paint().count);
  }
  return ink;
}

test("a worker that turns into a checks wait while hidden returns already in its ring, with no lift", async () => {
  await commands.emulateReducedMotion("no-preference");
  const crew = await openCrewWindow();
  await expect.poll(ringSize).toBe(0);
  crew.arrive();
  await expect.poll(ringSize).toBe(1);
  let seq = 100_000;
  const posture = (workPosture: object) =>
    crew.bridge.push("inf:event", {
      type: "task_changed",
      taskId: "crew-story",
      key: "",
      kind: "work",
      status: "active",
      from: "active",
      activity: "running",
      workPosture,
      closedReason: null,
      seq: seq++,
    } as never);

  posture({ state: "active", reason: "guidance" });
  await pause(3000);
  const working = await inkOverFrames(90);
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  const worked = mean(working);

  pageHidden(true);
  await pause(500);
  posture({ state: "active", reason: "checks" });
  await pause(1000);
  pageHidden(false);
  const resumed = await inkOverFrames(90);

  // The dashed ring adds ink the working bird lacks, from the first frame shown after the stage returns.
  expect(resumed[0] as number, "the first frame shown").toBeGreaterThan(worked + 25);
  expect(Math.min(...resumed), "no frame falls back to the working bird").toBeGreaterThan(
    Math.max(...working),
  );
});
