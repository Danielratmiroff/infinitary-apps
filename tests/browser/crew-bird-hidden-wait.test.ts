import { expect, test } from "vitest";
import { commands } from "vitest/browser";
import { stageClock } from "../../src/renderer/src/character/stageClock";
import { openCrewWindow, ringSize } from "./crewOrbit";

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

/** What the crew layers' contexts were asked to do inside one animation frame. */
type Strokes = { draws: number; rotates: number; dashed: number; time: number };
const now: Strokes = { draws: 0, rotates: 0, dashed: 0, time: 0 };
const proto = CanvasRenderingContext2D.prototype;
const rotate = proto.rotate;
const setLineDash = proto.setLineDash;
const onCrew = (ctx: CanvasRenderingContext2D) =>
  (ctx.canvas as HTMLCanvasElement).hasAttribute("data-crew-layer");
const setTransform = proto.setTransform;
// The crew painter sets each layer's transform once before it draws a frame.
proto.setTransform = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
  if (onCrew(this)) now.draws += 1;
  return Reflect.apply(setTransform, this, args);
} as typeof setTransform;
proto.rotate = function (this: CanvasRenderingContext2D, angle: number) {
  if (onCrew(this)) now.rotates += 1;
  return rotate.call(this, angle);
};
proto.setLineDash = function (this: CanvasRenderingContext2D, segments: Iterable<number>) {
  if (onCrew(this) && [...segments].length > 0) now.dashed += 1;
  return setLineDash.call(this, segments);
};
/** One reading per animation frame the page runs, taken after the frame's callbacks. */
const readings: Strokes[] = [];
let hideOnLift = false;
const requestFrame = window.requestAnimationFrame.bind(window);
window.requestAnimationFrame = (callback) =>
  requestFrame((time) => {
    now.draws = 0;
    now.rotates = 0;
    now.dashed = 0;
    callback(time);
    now.time = time;
    readings.push({ ...now });
    // Hidden in the very frame that drew a lift, so the stage stops with the wing up.
    if (hideOnLift && now.draws > 0 && now.rotates > 0) {
      hideOnLift = false;
      pageHidden(true);
    }
  });
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Chromium's report of a window nobody can see, as a minimized or covered window's page reads it. */
function pageHidden(hidden: boolean): void {
  if (hidden) Object.defineProperty(document, "hidden", { value: true, configurable: true });
  else Reflect.deleteProperty(document, "hidden");
  document.dispatchEvent(new Event("visibilitychange"));
}

test("a worker that turns into a checks wait while hidden returns already in its dashed ring, with no wing lift", async () => {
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
  await pause(2000);
  // Working: the crew layers are drawn every frame, never with a dashed ring, and the wing lifts on a beat.
  // The stage is hidden inside the first frame that drew a lift.
  const from = readings.length;
  hideOnLift = true;
  await expect
    .poll(() => document.hidden, { timeout: 15_000, message: "a lifted frame to hide in" })
    .toBe(true);
  const worked = readings.slice(from).filter((r) => r.draws > 0);
  expect((worked.at(-1) as Strokes).rotates, "hidden on a lifted frame").toBeGreaterThan(0);
  expect(
    worked.every((r) => r.dashed === 0),
    "no dashed ring while working",
  ).toBe(true);

  await pause(500);
  posture({ state: "active", reason: "checks" });
  // The change steps the hidden model once, so the catch-up replays only the time since then; it stays hidden
  // for longer than the catch-up's 2.5 s span, so the wait has fully eased in whatever the host's pace.
  await pause(3000);
  const hiddenAt = readings.length;
  pageHidden(false);
  // Drawings are counted, and a whole 900 ms beat is covered by the frames' own timestamps: no throughput deadline.
  const shown = () => readings.slice(hiddenAt).filter((r) => r.draws > 0);
  await expect
    .poll(
      () => {
        const frames = shown();
        const first = frames[0];
        const last = frames.at(-1);
        return frames.length >= 30 && !!first && !!last && last.time - first.time >= 900;
      },
      { timeout: 30_000, interval: 50, message: "a beat of frames after the stage returned" },
    )
    .toBe(true);

  // From the first drawing shown through a whole 900 ms beat: the ring is dashed on every crew frame and
  // the wing never lifts.
  const resumed = shown();
  expect((resumed[0] as Strokes).dashed, "the first frame shown").toBeGreaterThan(0);
  expect(
    resumed.every((r) => r.dashed > 0),
    "a dashed ring on every frame",
  ).toBe(true);
  expect(
    resumed.every((r) => r.rotates === 0),
    `no wing lift (first at ${resumed.findIndex((r) => r.rotates > 0)} of ${resumed.length}; stage rate ${stageClock.rate}/${stageClock.target})`,
  ).toBe(true);
});
