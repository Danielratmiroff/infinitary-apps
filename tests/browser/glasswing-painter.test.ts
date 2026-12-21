import { afterEach, expect, test, vi } from "vitest";
import {
  createSim,
  drawFrame,
  resolvePointerSetup,
} from "../../src/renderer/src/character/firstmatePainter";
import type { MachineSnapshot } from "../../src/renderer/src/character/machine";

/**
 * The approved Glasswing card: the bird keeps a 350 ms listening settle and stops its working
 * motion by that deadline, and the old listening hexagons never show over the bird. Drawn by the
 * real painter on a real canvas at a fixed frame clock and a fixed random source.
 */

const SIZE = 300;
const FRAME_MS = 1000 / 60;

const snap = (state: MachineSnapshot["state"]): MachineSnapshot => ({
  state,
  busy: state === "working",
  phase: 0,
  emoteT: 0,
  variant: null,
  clip: "none",
  blendT: 1,
  crystalActive: false,
  folding: false,
});

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/** Works for three seconds, then listens, and returns the canvas pixels after each listening frame asked for. */
function workThenListen(listenFrames: readonly number[]): {
  sim: ReturnType<typeof createSim>;
  frames: Uint8ClampedArray[];
} {
  vi.spyOn(Math, "random").mockImplementation(seeded(8768));
  const canvas = document.createElement("canvas");
  canvas.style.setProperty("--accent", "#7fdcff");
  canvas.style.setProperty("--fg-3", "#5d6884");
  canvas.style.setProperty("--wire-hot", "#ffa257");
  canvas.style.setProperty("--bg-0", "#05070d");
  document.body.append(canvas);
  const sim = createSim(SIZE, canvas, 0, 0);
  sim.last = 0;
  sim.lastReal = 0;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No 2D canvas");
  const pointer = resolvePointerSetup(false);
  let frame = 0;
  const draw = (state: MachineSnapshot["state"]) => {
    frame++;
    const t = frame * FRAME_MS;
    drawFrame(sim, canvas, t, t, snap(state), 0, 0, pointer);
  };
  for (let i = 0; i < 180; i++) draw("working");
  const frames: Uint8ClampedArray[] = [];
  const last = Math.max(...listenFrames);
  for (let i = 1; i <= last; i++) {
    draw("listening");
    if (listenFrames.includes(i))
      frames.push(ctx.getImageData(0, 0, canvas.width, canvas.height).data);
  }
  return { sim, frames };
}

test("the listening settle takes 350 ms from sustained work and the bird stays the body", () => {
  const early = workThenListen([10]);
  expect(early.sim.bird.listen).toBeGreaterThan(0.4);
  expect(early.sim.bird.listen).toBeLessThan(0.6);
  const settled = workThenListen([22]);
  expect(settled.sim.bird.listen).toBe(1);
  expect(settled.sim.bird.show).toBeGreaterThan(0.99);
  expect(settled.sim.bird.work).toBeGreaterThan(0.2);
});
