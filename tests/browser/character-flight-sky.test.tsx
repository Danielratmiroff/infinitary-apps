import { expect, test } from "vitest";
import { FIDGET_DURATION_MS } from "../../src/renderer/src/character/machine";
import { fakeBridge } from "./bridge";
import { characters, firstmateIdle } from "./crew";
import { freshHome, subscribed } from "./freshHome";
import { openWindow } from "./window";

/**
 * The approved Flight design draws each show's stars and trail round the flying bird on the crew's far
 * canvas. Promised result: they are there with nobody out, whose canvas is otherwise never painted, and
 * gone when the show ends. A tap on the idle first mate draws the show, held to Orion by a fixed random
 * number. Completion signal: the far canvas's own pixels, and the first mate idle again.
 */

const PLAY_MS = FIDGET_DURATION_MS.orion + 10_000;

/** The far crew canvas's painted pixels. */
function skyPixels(): number {
  const far = document.querySelector<HTMLCanvasElement>('canvas[data-crew-layer="far"]');
  const ctx = far?.getContext("2d");
  if (!far || !ctx) throw new Error("The stage drew no far crew layer");
  if (!far.width || !far.height) return 0;
  const { data } = ctx.getImageData(0, 0, far.width, far.height);
  let painted = 0;
  for (let k = 3; k < data.length; k += 4) if ((data[k] as number) > 40) painted++;
  return painted;
}

test(
  "a Flight show draws its sky with nobody out and takes it away when it ends",
  async () => {
    const bridge = fakeBridge(subscribed(freshHome()));
    const random = Math.random;
    const pool = Object.keys(FIDGET_DURATION_MS);
    Math.random = () => (pool.indexOf("orion") + 0.5) / pool.length;
    try {
      await openWindow(bridge);
      await firstmateIdle();
      expect(skyPixels()).toBe(0);
      const [character] = characters();
      character?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      await expect.poll(skyPixels, { timeout: PLAY_MS }).toBeGreaterThan(500);
      await firstmateIdle(PLAY_MS);
      await expect.poll(skyPixels).toBe(0);
    } finally {
      Math.random = random;
    }
    expect([...new Set(bridge.unanswered)]).toEqual([]);
  },
  PLAY_MS + 30_000,
);
