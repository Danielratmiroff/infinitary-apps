import { expect, test } from "vitest";
import { commands } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { characters, firstmateIdle } from "./crew";
import { freshHome, subscribed } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * Under reduced motion the first mate is one still picture that nothing
 * redraws on its own (docs/renderer.md, the character), so whatever it shows
 * must stay true until something draws it again: it opens at rest, holds
 * through a turn and its reply, and a still drawn mid-turn comes back to rest
 * when that turn ends.
 *
 * Data: a fresh home with a subscription, and the first mate events the core sends.
 * Completion signal: the character's label, recorded at each change, and its canvas.
 * Platform prerequisites: none. Shared resources: the one window this file draws.
 */

const firstmate = () => {
  const [canvas] = characters();
  if (!canvas) throw new Error("The home drew no first mate");
  return canvas;
};
const label = () => firstmate().getAttribute("aria-label");
const picture = () => firstmate().toDataURL();

/** After the paint that follows the last push. */
const painted = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );

/** Chromium's report of a window nobody can see, as a minimized or covered window's page reads it. */
function pageHidden(hidden: boolean): void {
  if (hidden) Object.defineProperty(document, "hidden", { value: true, configurable: true });
  else Reflect.deleteProperty(document, "hidden");
  document.dispatchEvent(new Event("visibilitychange"));
}

test("under reduced motion the first mate's still opens at rest, holds through a turn and its reply, and returns to rest after a turn it was drawn in", async () => {
  await commands.emulateReducedMotion("reduce");
  const labels: (string | null)[] = [];
  new MutationObserver((records) => {
    for (const { target } of records)
      if (target === characters()[0])
        labels.push(characters()[0]?.getAttribute("aria-label") ?? "");
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["aria-label"] });
  const bridge = fakeBridge(subscribed(freshHome()));
  const busy = (busy: boolean) => bridge.push("inf:events", [{ type: "firstmate_state", busy }]);
  const reply = () => bridge.push("inf:events", [{ type: "firstmate_emote", emote: "tick" }]);
  await openSize();
  await openWindow(bridge);

  // Section: the opening hello plays nothing, so no still is left mid-greet.
  await firstmateIdle(5_000);
  expect(labels, "states while the window opened").toEqual([]);
  const rest = picture();

  // Section: a whole turn that ends in a reply moves nothing.
  for (const step of [() => busy(true), reply, () => busy(false)]) {
    step();
    await painted();
  }
  expect(labels, "states through a turn and its reply").toEqual([]);
  expect(picture() === rest, "the still held through a turn and its reply").toBe(true);

  // Section: a window shown again mid-turn draws the work it finds, and rest
  // once that turn ends in a reply, with the reply itself never drawn.
  busy(true);
  pageHidden(true);
  await expect.poll(() => firstmate().width).toBe(0);
  pageHidden(false);
  await expect.poll(() => firstmate().width).toBeGreaterThan(0);
  expect(label()).toBe("First mate - working");
  expect(picture() === rest, "the still drawn mid-turn shows the work").toBe(false);
  reply();
  busy(false);
  await expect.poll(label).toBe("First mate - idle");
  expect(labels).toEqual(["First mate - working", "First mate - idle"]);
  await painted();
  expect(picture() === rest, "the still is back at rest").toBe(true);
});
