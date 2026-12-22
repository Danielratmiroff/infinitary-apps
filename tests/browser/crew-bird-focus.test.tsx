import { SMALLEST_WINDOW } from "@shared/smallestWindow";
import { expect, onTestFinished, test, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { crewPlaneCounts, nearCrew, pointAtCrewmate } from "./crew";
import { paint } from "./crewOrbit";
import { seededHome, subscribed } from "./freshHome";
import { openWindow } from "./window";

/**
 * The approved Glasswing card: the bird the pointer or keyboard inspects shows its full tier solid, and
 * under reduced motion, where no frame would redraw it, the one still follows the inspected bird.
 *
 * Data: 48 idle crew seeded through the core's own task store at the smallest window, both orbits crowded.
 * Completion signal: the formation's `data-crew-inspecting` and the crew canvases' painted ink.
 * Platform prerequisites: none. Shared resources: none beyond the page this file draws its one window in.
 */

const CREW = 48;
const nextFrame = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );
const inspecting = () =>
  document.querySelector("[data-crew-formation]")?.getAttribute("data-crew-inspecting") ?? null;

test("under reduced motion the crowded orbit's still follows the inspected bird and lets go of it", async () => {
  await commands.emulateReducedMotion("reduce");
  const bridge = fakeBridge(subscribed(await seededHome({ crew: CREW })));
  await page.viewport(SMALLEST_WINDOW.width, SMALLEST_WINDOW.height);
  await openWindow(bridge);
  await expect
    .poll(async () => (await crewPlaneCounts()).reduce((sum, n) => sum + n, 0))
    .toBe(CREW);
  await expect
    .poll(() => nearCrew().getAttribute("data-plane-blend"), { timeout: 30_000 })
    .toBe("1");
  await userEvent.hover(document.documentElement, { position: { x: 2, y: 2 }, force: true });
  await nextFrame();
  expect(inspecting()).toBeNull();
  const rest = paint();

  // React commits the inspection before its effect schedules the one still. Both layers paint
  // synchronously after this clear, so a frame count from the pointer event is not a paint signal.
  const context = nearCrew().getContext("2d");
  if (!context) throw new Error("The near crew layer has no 2D context");
  let painted: string | null | undefined;
  const clear = context.clearRect.bind(context);
  const draw = vi.spyOn(context, "clearRect").mockImplementation((...args) => {
    painted = inspecting();
    clear(...args);
  });
  onTestFinished(() => {
    draw.mockRestore();
  });

  const first = await pointAtCrewmate();
  await expect.poll(() => painted).toBe(first.id);
  const onFirst = paint();
  expect(inspecting()).toBe(first.id);
  // Inspecting a bird draws its tier solid larger, so the still differs from the one at rest.
  expect(onFirst.digest).not.toBe(rest.digest);

  // Another bird, found by sweeping the pointer across the stage, takes the enlarged solid and the first is let go.
  const formation = document.querySelector<HTMLElement>("[data-crew-formation]");
  if (!formation) throw new Error("The stage drew no crew formation");
  const box = formation.getBoundingClientRect();
  let second: string | null = null;
  for (let x = box.left; x < box.right && second === null; x += 3) {
    await userEvent.hover(document.documentElement, { position: { x, y: first.y }, force: true });
    await nextFrame();
    const now = inspecting();
    if (now && now !== first.id) second = now;
  }
  expect(second, "the pointer found a second bird").not.toBeNull();
  await expect.poll(() => painted).toBe(second);
  expect(inspecting()).toBe(second);
  const onSecond = paint();
  expect(onSecond.digest).not.toBe(onFirst.digest);
  expect(onSecond.digest).not.toBe(rest.digest);

  await userEvent.hover(document.documentElement, { position: { x: 2, y: 2 }, force: true });
  await expect.poll(() => painted).toBeNull();
  expect(inspecting()).toBeNull();
  const after = paint();
  // Released: the still is redrawn without the second bird's enlarged solid, not left as it was.
  expect(after.digest).not.toBe(onSecond.digest);
});
