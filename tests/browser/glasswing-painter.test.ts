import { afterEach, expect, test, vi } from "vitest";
import {
  createSim,
  drawFrame,
  resolvePointerSetup,
} from "../../src/renderer/src/character/firstmatePainter";
import { onBird } from "../../src/renderer/src/character/flightSky";
import { SHELL } from "../../src/renderer/src/character/glasswing";
import {
  FIDGET_DURATION_MS,
  type FidgetVariant,
  type MachineSnapshot,
} from "../../src/renderer/src/character/machine";
import { simulateReducedMotion } from "../../src/renderer/src/character/reducedMotion";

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
  simulateReducedMotion(null);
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

// Glasswing's 350 ms limit counts stage time, not how many frames the window could paint.
test("a missed frame cannot extend listening motion past the deadline", () => {
  const { sim, canvas } = workThenListen([3]);
  const draw = (t: number) =>
    drawFrame(
      sim,
      canvas,
      t,
      t,
      { ...snap("listening"), busy: true },
      0,
      0,
      resolvePointerSetup(false),
    );
  draw(3370);
  expect(sim.bird.listen).toBe(1);
  const still = sim.bird.time;
  draw(3420);
  expect(sim.bird.time).toBe(still);
});

// A reduced-motion still may be the only frame: it needs the current heat even when work is heard in listening.
test("the reduced-motion still shows and clears work heat without leaving listening", () => {
  simulateReducedMotion(true);
  const { sim, canvas } = workThenListen([1]);
  expect(sim.bird.listen).toBe(1);
  expect(sim.heat).toBe(1);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No 2D canvas");
  const redOverBlue = () => {
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let warmth = 0;
    for (let i = 0; i < data.length; i += 4) {
      if ((data[i + 3] as number) > 160) warmth += (data[i] as number) - (data[i + 2] as number);
    }
    return warmth;
  };
  const busy = redOverBlue();
  drawFrame(
    sim,
    canvas,
    sim.last,
    sim.lastReal,
    snap("listening"),
    0,
    0,
    resolvePointerSetup(false),
  );
  expect(sim.heat).toBe(0);
  expect(busy).toBeGreaterThan(redOverBlue());
});

type Ink = { count: number; far: number; cx: number; cy: number; glow: number };

/** What the full canvas shows once composited over the stage's own ground. */
function inkOf(data: Uint8ClampedArray): Ink {
  const width = Math.sqrt(data.length / 4);
  const [gr, gg, gb] = [5, 7, 13];
  let count = 0;
  let far = 0;
  let glow = 0;
  let sx = 0;
  let sy = 0;
  for (let k = 0; k < data.length; k += 4) {
    const a = (data[k + 3] as number) / 255;
    const lit =
      (data[k] as number) * a +
      gr * (1 - a) +
      ((data[k + 1] as number) * a + gg * (1 - a)) +
      ((data[k + 2] as number) * a + gb * (1 - a));
    const x0 = (k / 4) % width;
    const y0 = Math.floor(k / 4 / width);
    if (Math.hypot(x0 - width / 2, y0 - width / 2) <= width * 0.2) glow += lit;
    if (lit < 150) continue;
    const x = (k / 4) % width;
    const y = Math.floor(k / 4 / width);
    count++;
    sx += x;
    sy += y;
    if (Math.hypot(x - width / 2, y - width / 2) > width * 0.2) far++;
  }
  return { count, far, cx: sx / count, cy: sy / count, glow };
}

// The approved card: the Glasswing bird is the whole body while listening, steady apart from the calm
// breath, and the old rings carry no light over it. The ring light the bird must not wear rises and falls
// over CALM.breathS (6 s) from when listening began, so the canvas is read at 0.5 s, at the 3 s peak and
// back at the trough after the full 6 s, while the turn stays busy.
test("the listening bird is visible and steady through a six-second breath with no ring light over it", () => {
  const { sim, frames } = workThenListen([30, 180, 360]);
  expect(sim.bird.show).toBeGreaterThan(0.99);
  const [trough, peak, back] = frames.map(inkOf) as [Ink, Ink, Ink];
  // A visible bird: well over a thousand lit pixels, centred in the stage.
  expect(trough.count).toBeGreaterThan(1200);
  expect(Math.abs(trough.cx - SIZE / 2)).toBeLessThan(5);
  // Stationary geometry: the calm breath moves the bird by under three pixels at its peak, and it comes home.
  expect(Math.hypot(peak.cx - trough.cx, peak.cy - trough.cy)).toBeLessThan(3);
  expect(Math.hypot(back.cx - trough.cx, back.cy - trough.cy)).toBeLessThan(1.5);
  // Old ring light brightened the stage around the bird at the peak; the bird's own breath adds at most 31 pixels outside its core.
  expect(peak.far - trough.far).toBeLessThanOrEqual(50);
  // Bounded light: after the full cycle the lit area is back within a few percent of the trough's.
  expect(Math.abs(back.count - trough.count)).toBeLessThan(trough.count * 0.05);
  expect(back.far - trough.far).toBeLessThanOrEqual(15);
  // The bird's own light breathes: brighter at the peak, back at the trough after the cycle.
  expect(peak.glow).toBeGreaterThan(trough.glow * 1.15);
  expect(Math.abs(back.glow - trough.glow)).toBeLessThan(trough.glow * 0.03);
});

// The first mate can start listening in the middle of a developed effect: the Glasswing body must
// still be whole when the 350 ms settle ends, not 23 % short because its return is exponential.
test("a developed fidget interrupted by listening leaves the bird whole at the 350 ms deadline", () => {
  vi.spyOn(Math, "random").mockImplementation(seeded(8768));
  const canvas = document.createElement("canvas");
  document.body.append(canvas);
  const sim = createSim(SIZE, canvas, 0, 0);
  sim.last = 0;
  sim.lastReal = 0;
  const pointer = resolvePointerSetup(false);
  let frame = 0;
  const draw = (state: MachineSnapshot["state"]) => {
    frame++;
    const t = frame * FRAME_MS;
    drawFrame(sim, canvas, t, t, { ...snap(state), busy: true }, 0, 0, pointer);
  };
  for (let i = 0; i < 240; i++) draw("fidget" as MachineSnapshot["state"]);
  expect(sim.bird.show).toBeLessThan(0.05);
  for (let i = 0; i < 10; i++) draw("listening");
  expect(sim.bird.show).toBeLessThan(0.7);
  for (let i = 0; i < 11; i++) draw("listening");
  expect(sim.bird.show).toBeGreaterThan(0.99);
});

// INA-4: after listening's 350 ms only brightness changes. A fold and a crystal developed in working must leave
// no stroke of their own, inside the bird or outside it, by the 21st 60 Hz step (350 ms) and after. Every run works
// for 240 frames; the control raises neither effect, so its listening frames are the bird alone.
type Effects = { cinch: boolean; crystal: boolean };

function workThenListenWith(effects: Effects, listenFrames: readonly number[]) {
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
    // The first mate's own loop feeds the cinch clock before each frame (Firstmate.tsx).
    if (effects.cinch) sim.cinch.update(t, true, 1);
    drawFrame(
      sim,
      canvas,
      t,
      t,
      { ...snap(state), busy: true, folding: effects.cinch, crystalActive: effects.crystal },
      0,
      0,
      pointer,
    );
  };
  for (let i = 0; i < 240; i++) draw("working");
  const read = () => ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const worked = read();
  const workingBody = sim.bird.show;
  const listened: Uint8ClampedArray[] = [];
  for (let i = 1; i <= Math.max(...listenFrames); i++) {
    draw("listening");
    if (listenFrames.includes(i)) listened.push(read());
  }
  return { sim, worked, workingBody, listened };
}

/** Pixels that differ clearly between two canvases of the same size, anywhere on the stage. */
function differing(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  let n = 0;
  for (let k = 0; k < a.length; k += 4) {
    const d =
      Math.abs((a[k] as number) - (b[k] as number)) +
      Math.abs((a[k + 1] as number) - (b[k + 1] as number)) +
      Math.abs((a[k + 2] as number) - (b[k + 2] as number)) +
      Math.abs((a[k + 3] as number) - (b[k + 3] as number));
    if (d > 96) n++;
  }
  return n;
}

const FROM_WORK: [string, Effects][] = [
  ["a fold", { cinch: true, crystal: false }],
  ["a crystal", { cinch: false, crystal: true }],
];

for (const [name, effects] of FROM_WORK) {
  test(`${name} developed in work leaves no stroke by the 350 ms listening deadline`, () => {
    const control = workThenListenWith({ cinch: false, crystal: false }, [21, 40]);
    const held = workThenListenWith(effects, [21, 40]);
    // The effect is drawn in work: its rig covers the stage differently from the plain bird.
    expect(differing(held.worked, control.worked), `${name} drawn in work`).toBeGreaterThan(400);
    // At the 21st step and after, the stage is the bird alone again, with the selected effect still requested.
    for (const [i, step] of [21, 40].entries()) {
      const left = differing(
        held.listened[i] as Uint8ClampedArray,
        control.listened[i] as Uint8ClampedArray,
      );
      expect(left, `${name} left at step ${step}`).toBeLessThan(40);
    }
    expect(held.sim.cinchGate).toBeLessThan(0.001);
    expect(held.sim.crystal).toBeLessThan(0.001);
    expect(held.sim.bird.show).toBeGreaterThan(0.99);
  });
}

// The accepted Glasswing tricks: a fidget draws them on the bird, listening has an interrupted one gone by its
// 350 ms, and reduced motion draws none.
const folding: MachineSnapshot = { ...snap("fidget"), variant: "fold", emoteT: 0.5 };

function foldThenListen(listenFrames: number, fold: MachineSnapshot = folding) {
  vi.spyOn(Math, "random").mockImplementation(seeded(8768));
  const canvas = document.createElement("canvas");
  canvas.style.setProperty("--accent", "#7fdcff");
  canvas.style.setProperty("--bg-0", "#05070d");
  document.body.append(canvas);
  const sim = createSim(SIZE, canvas, 0, 0);
  sim.last = 0;
  sim.lastReal = 0;
  const pointer = resolvePointerSetup(false);
  let frame = 0;
  const draw = (s: MachineSnapshot) => {
    frame++;
    const t = frame * FRAME_MS;
    drawFrame(sim, canvas, t, t, s, 0, 0, pointer);
  };
  for (let i = 0; i < 120; i++) draw(fold);
  const held = sim.bird.trick;
  for (let i = 0; i < listenFrames; i++) draw(snap("listening"));
  return { sim, held };
}

test("an interrupted trick fades out by the 350 ms listening deadline", () => {
  const started = foldThenListen(10);
  expect(started.held).toMatchObject({ variant: "fold", k: 1 });
  expect(started.sim.bird.show).toBeGreaterThan(0.99);
  expect(started.sim.bird.trick?.k).toBeLessThan(0.6);
  expect(foldThenListen(21).sim.bird.trick).toBeNull();
});

test("reduced motion draws no trick", () => {
  simulateReducedMotion(true);
  expect(foldThenListen(0).held).toBeNull();
});

// The desktop bird designs keep the dotted bird through every reply and all 22 idle slots, the twelve
// Flight shows included: "The existing face must not flash on entry, interruption or exit."
const FLIGHTS = [
  "orion",
  "dipper",
  "saturn",
  "galaxy",
  "algol",
  "blackhole",
  "tunnel",
  "sphere",
  "corkscrew",
  "shower",
  "storm",
  "fireball",
] as const;

type Play = Pick<MachineSnapshot, "state" | "variant">;

/** Plays `play` to `until`, then listens: the least the bird showed and the farthest its outline reached. */
function playThrough(play: Play, until: number, listenFrames: number) {
  vi.spyOn(Math, "random").mockImplementation(seeded(8768));
  const canvas = document.createElement("canvas");
  canvas.style.setProperty("--accent", "#7fdcff");
  canvas.style.setProperty("--bg-0", "#05070d");
  document.body.append(canvas);
  const sim = createSim(SIZE, canvas, 0, 0);
  sim.last = 0;
  sim.lastReal = 0;
  const pointer = resolvePointerSetup(false);
  let least = 1;
  let reach = 0;
  let frame = 0;
  const draw = (s: MachineSnapshot) => {
    frame++;
    const t = frame * FRAME_MS;
    drawFrame(sim, canvas, t, t, s, 0, 0, pointer);
    least = Math.min(least, sim.bird.show);
    for (const point of SHELL)
      reach = Math.max(reach, ...onBird(point, sim.bird.place).map(Math.abs));
  };
  const steps = 60;
  for (let i = 0; i <= steps; i++) {
    draw({ ...snap(play.state), variant: play.variant, emoteT: (until * i) / steps });
  }
  const held = sim.bird.trick;
  for (let i = 0; i < listenFrames; i++) draw(snap("listening"));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No 2D canvas");
  return {
    sim,
    canvas,
    held,
    least,
    reach,
    drawn: ctx.getImageData(0, 0, canvas.width, canvas.height).data,
  };
}

test("the bird owns every reply and all 22 idle slots from entry to exit", () => {
  const slots = Object.keys(FIDGET_DURATION_MS) as FidgetVariant[];
  expect(slots).toHaveLength(22);
  const plays: Play[] = [
    ...(["celebrate", "ponder", "confused", "nod", "salute", "tick", "tuck", "aww"] as const).map(
      (state) => ({ state, variant: null }),
    ),
    ...slots.map((variant) => ({ state: "fidget" as const, variant })),
  ];
  for (const play of plays) {
    const name = play.variant ?? play.state;
    const { held, least } = playThrough(play, 1, 0);
    expect(least, name).toBeGreaterThan(0.99);
    expect(held, name).toMatchObject({ variant: name, k: 1 });
  }
});

// The stage gives the character one 300 px canvas and its tap area, which the shows must not grow.
test("the flying bird stays whole inside its own canvas through every Flight show", () => {
  for (const variant of FLIGHTS) {
    const { reach } = playThrough({ state: "fidget", variant }, 1, 0);
    // At rest it already reaches 78 px from the middle.
    expect(reach, variant).toBeGreaterThan(75);
    expect(reach, variant).toBeLessThan(SIZE / 2);
  }
});

test("listening has an interrupted Flight show back to the resting bird by its 350 ms deadline", () => {
  const rested = playThrough({ state: "idle", variant: null }, 1, 21);
  for (const variant of FLIGHTS) {
    const cut = playThrough({ state: "fidget", variant }, 0.5, 21);
    expect(cut.least, variant).toBeGreaterThan(0.99);
    expect(cut.sim.bird.trick, variant).toBeNull();
    expect(differing(cut.drawn, rested.drawn), variant).toBeLessThan(40);
  }
});

// The careful review's case for the approved shows: a card covers the stage during one and is put away, and no sky is
// left over. Nothing draws under a card, so the first frame back carries the whole time covered.
test("a Flight show that ended while nothing was drawn does not come back, and one cut short on screen fades", () => {
  const backAfter = (gapMs: number) => {
    const { sim, canvas } = playThrough({ state: "fidget", variant: "saturn" }, 0.5, 0);
    const t = sim.last + gapMs;
    drawFrame(sim, canvas, t, t, snap("idle"), 0, 0, resolvePointerSetup(false));
    return sim.bird.trick;
  };
  expect(backAfter(4000)).toBeNull();
  const onScreen = backAfter(FRAME_MS)?.k;
  expect(onScreen).toBeGreaterThan(0.9);
  expect(onScreen).toBeLessThan(1);
});

// Shortening and consultation draw the puffball and the egg on the bird, not on the wire-frame rig.
test("the bird painter keeps both work forms through the working hold", () => {
  for (const [name, effects] of FROM_WORK) {
    expect(workThenListenWith(effects, []).workingBody, name).toBeGreaterThan(0.99);
  }
});
