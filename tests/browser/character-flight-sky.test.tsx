import { expect, test } from "vitest";
import { FIDGET_DURATION_MS } from "../../src/renderer/src/character/machine";
import { fakeBridge } from "./bridge";
import { characters, firstmateIdle } from "./crew";
import { freshHome, subscribed } from "./freshHome";
import { openWindow } from "./window";

/**
 * The approved Flight design draws each show's stars and trail round the flying bird on the crew's far
 * canvas. Promised result: they are there with nobody out, whose canvas is otherwise never painted, and
 * whole: the trail runs past the small canvas the crew keep while nothing plays. A tap on the idle first
 * mate draws the show, held to Orion by a fixed random number. Completion signal: the far canvas's own pixels.
 */

const PLAY_MS = FIDGET_DURATION_MS.orion + 10_000;

/** Half the crew canvases' width while nothing plays (`LEAST_PX`, src/renderer/src/character/crew/canvasFit.ts), CSS px. */
const RESTING_HALF_WIDTH = 160;

/** The far crew canvas's painted pixels, and how far left of the first mate they reach, CSS px. */
function sky(): { pixels: number; reach: number } {
  const far = document.querySelector<HTMLCanvasElement>('canvas[data-crew-layer="far"]');
  const ctx = far?.getContext("2d");
  if (!far || !ctx) throw new Error("The stage drew no far crew layer");
  if (!far.width || !far.height) return { pixels: 0, reach: 0 };
  const { data } = ctx.getImageData(0, 0, far.width, far.height);
  let pixels = 0;
  let left = far.width / 2;
  for (let k = 3; k < data.length; k += 4) {
    if ((data[k] as number) <= 40) continue;
    pixels++;
    left = Math.min(left, ((k - 3) / 4) % far.width);
  }
  return { pixels, reach: (far.width / 2 - left) * (far.clientWidth / far.width) };
}

test(
  "a Flight show draws its whole sky with nobody out",
  async () => {
    const bridge = fakeBridge(subscribed(freshHome()));
    const random = Math.random;
    const pool = Object.keys(FIDGET_DURATION_MS);
    Math.random = () => (pool.indexOf("orion") + 0.5) / pool.length;
    try {
      await openWindow(bridge);
      await firstmateIdle();
      expect(sky().pixels).toBe(0);
      const [character] = characters();
      character?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      await expect.poll(() => sky().pixels, { timeout: PLAY_MS }).toBeGreaterThan(500);
      await expect
        .poll(() => sky().reach, { timeout: PLAY_MS })
        .toBeGreaterThan(RESTING_HALF_WIDTH);
    } finally {
      Math.random = random;
    }
    expect([...new Set(bridge.unanswered)]).toEqual([]);
  },
  PLAY_MS + 30_000,
);
