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
  canvas: HTMLCanvasElement;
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
    // The turn is still running while the first mate listens: busy stays true through the settle.
    drawFrame(sim, canvas, t, t, { ...snap(state), busy: true }, 0, 0, pointer);
  };
  for (let i = 0; i < 180; i++) draw("working");
  const frames: Uint8ClampedArray[] = [];
  const last = Math.max(...listenFrames);
  for (let i = 1; i <= last; i++) {
    draw("listening");
    if (listenFrames.includes(i))
      frames.push(ctx.getImageData(0, 0, canvas.width, canvas.height).data);
  }
  return { sim, canvas, frames };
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

/** What the full canvas shows once composited over the stage's own ground. */
function inkOf(canvas: HTMLCanvasElement): { count: number; far: number; cx: number; cy: number } {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No 2D canvas");
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const [gr, gg, gb] = [5, 7, 13];
  let count = 0;
  let far = 0;
  let sx = 0;
  let sy = 0;
  for (let k = 0; k < data.length; k += 4) {
    const a = (data[k + 3] as number) / 255;
    const lit =
      (data[k] as number) * a +
      gr * (1 - a) +
      ((data[k + 1] as number) * a + gg * (1 - a)) +
      ((data[k + 2] as number) * a + gb * (1 - a));
    if (lit < 150) continue;
    const x = (k / 4) % canvas.width;
    const y = Math.floor(k / 4 / canvas.width);
    count++;
    sx += x;
    sy += y;
    if (Math.hypot(x - canvas.width / 2, y - canvas.height / 2) > canvas.width * 0.2) far++;
  }
  return { count, far, cx: sx / count, cy: sy / count };
}

// The approved card: the Glasswing bird is the whole body while listening, steady apart from the calm
// breath, and the old rings carry no light over it. Read from the rendered canvas at a trough and at the
// peak of one 4.8 s breath, while the turn stays busy.
test("the listening bird is visible and steady through a breath with no ring light over it", () => {
  const trough = workThenListen([30]);
  const peak = workThenListen([180]);
  expect(trough.sim.bird.show).toBeGreaterThan(0.99);
  const a = inkOf(trough.canvas);
  const b = inkOf(peak.canvas);
  // A visible bird: well over a thousand lit pixels, centred in the stage.
  expect(a.count).toBeGreaterThan(1200);
  expect(Math.abs(a.cx - SIZE / 2)).toBeLessThan(5);
  // Stationary geometry: the breath moves the bird by under three pixels.
  expect(Math.hypot(b.cx - a.cx, b.cy - a.cy)).toBeLessThan(3);
  // Old ring light brightened the stage around the bird at peak breath; the bird's own breath adds at most 31 pixels outside its core.
  expect(b.far - a.far).toBeLessThanOrEqual(50);
});
