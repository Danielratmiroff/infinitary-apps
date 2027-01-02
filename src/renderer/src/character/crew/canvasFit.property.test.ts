import { RUNS_ON_THIS_MAC } from "@shared/repos";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seededRandom } from "../../../../../tests/helpers/seededRandom";
import { flightFrame, writeStormHome } from "../flightSky";
import { birdPlace, birdPose } from "../glasswing";
import { type FlightShow, isFlight, LIGHTS } from "../glasswingFlight";
import { FIDGET_DURATION_MS } from "../machine";
import type { MeteorVariant } from "../meteors";
import { CanvasFit, drawnBox } from "./canvasFit";
import { ComputerOrbits } from "./computers";
import { type Layer, paintFrame, sceneBox } from "./crewCanvas";
import type { CrewMoveSaid } from "./crewMoves";
import type { CrewColors } from "./crewmate";
import { CrewMeteors } from "./meteors";
import type { OrbitFrame } from "./orbit";
import { CREW_FIT } from "./sceneFrame";
import { CrewSupernova } from "./supernova";
import { CrewWarp } from "./warp";

// The captain (INF-5726): crew can go anywhere and nothing is cut off. Since
// INF-21934's approved plan the crew canvases are only as large as what they
// draw, so the rule is held by the fit: whatever the crew do and whatever the
// first mate plays, every line, light and glow the painter puts down lies
// inside the canvases of its frame. The real model and the real painter run
// over made-up crews; a stand-in context notes how far each shape reaches.

const COLORS: CrewColors = {
  accent: [127, 220, 255],
  hot: [255, 162, 87],
  quiet: [148, 156, 168],
  bg: [5, 7, 13],
  boost: 1.15,
};

/** Ink too faint to change an 8-bit pixel is none. */
const FAINT = 1 / 512;
const alphaOf = (style: unknown): number =>
  typeof style === "string"
    ? Number(/,([\d.e-]+)\)$/.exec(style)?.[1] ?? 1)
    : Math.max(0, ...(style as { stops: number[] }).stops);

type Reach = { x: number; up: number; down: number };
/** Canvas's own six numbers: x' = a x + c y + e, y' = b x + d y + f. */
type Matrix = [a: number, b: number, c: number, d: number, e: number, f: number];
/** A round of radius `r` at a point; a corner is one of radius 0. */
type Mark = { x: number; y: number; r: number };

/** The marks a path is made of, in the space its calls name. */
class NotedPath {
  readonly marks: Mark[] = [];
  moveTo(x: number, y: number): void {
    this.marks.push({ x, y, r: 0 });
  }
  lineTo(x: number, y: number): void {
    this.marks.push({ x, y, r: 0 });
  }
  arc(x: number, y: number, r: number): void {
    this.marks.push({ x, y, r });
  }
  /** Four points of its box, so a flat ring counts no taller than it is. */
  ellipse(x: number, y: number, rx: number, ry: number, turn = 0): void {
    const wide = Math.hypot(rx * Math.cos(turn), ry * Math.sin(turn));
    const high = Math.hypot(rx * Math.sin(turn), ry * Math.cos(turn));
    for (const sx of [-1, 1])
      for (const sy of [-1, 1]) this.marks.push({ x: x + sx * wide, y: y + sy * high, r: 0 });
  }
  /** A curve stays inside its corners. */
  quadraticCurveTo(...at: [number, number, number, number]): void {
    this.lineTo(at[0], at[1]);
    this.lineTo(at[2], at[3]);
  }
  bezierCurveTo(...at: [number, number, number, number, number, number]): void {
    this.lineTo(at[0], at[1]);
    this.quadraticCurveTo(at[2], at[3], at[4], at[5]);
  }
  rect(x: number, y: number, w: number, h: number): void {
    this.lineTo(x, y);
    this.lineTo(x + w, y);
    this.lineTo(x, y + h);
    this.lineTo(x + w, y + h);
  }
  closePath(): void {}
}

/** A layer that draws nothing and notes how far its ink reaches from (0, 0), the first mate's center. */
function notingLayer(reach: Reach): Layer {
  let matrix: Matrix = [1, 0, 0, 1, 0, 0];
  const kept: Array<{ matrix: Matrix; alpha: number; over: unknown }> = [];
  // As a canvas does, a path of its own is placed as each call is made, and one handed over as it is drawn.
  let own: Mark[] = [];
  const placed = ({ x, y, r }: Mark): Mark => {
    const [a, b, c, d, e, f] = matrix;
    return { x: a * x + c * y + e, y: b * x + d * y + f, r: r * Math.hypot(a, b) };
  };
  const turned = (a: number, b: number, c: number, d: number, e: number, f: number) => {
    const [A, B, C, D, E, F] = matrix;
    matrix = [
      A * a + C * b,
      B * a + D * b,
      A * c + C * d,
      B * c + D * d,
      A * e + C * f + E,
      B * e + D * f + F,
    ];
  };
  const ink = (style: unknown, marks: readonly Mark[], line = 0) => {
    if (ctx.globalCompositeOperation === "destination-out") return;
    if (alphaOf(style) * (ctx.globalAlpha as number) < FAINT) return;
    const half = (line * Math.hypot(matrix[0], matrix[1])) / 2;
    for (const p of marks) {
      reach.x = Math.max(reach.x, Math.abs(p.x) + p.r + half);
      reach.up = Math.max(reach.up, -p.y + p.r + half);
      reach.down = Math.max(reach.down, p.y + p.r + half);
    }
  };
  const drawn = (path: unknown) =>
    path instanceof NotedPath ? path.marks.map((mark) => placed(mark)) : own;
  const boxed = (x: number, y: number, w: number, h: number) => {
    const path = new NotedPath();
    path.rect(x, y, w, h);
    return drawn(path);
  };
  const gradient = () => {
    const stops: number[] = [];
    return { stops, addColorStop: (_: number, color: string) => stops.push(alphaOf(color)) };
  };
  const calls = Object.fromEntries(
    (
      [
        "moveTo",
        "lineTo",
        "arc",
        "ellipse",
        "quadraticCurveTo",
        "bezierCurveTo",
        "rect",
        "closePath",
      ] as const
    ).map((name) => [
      name,
      (...at: number[]) => {
        const path = new NotedPath();
        (path[name] as (...at: number[]) => void)(...at);
        own.push(...path.marks.map(placed));
      },
    ]),
  );
  const ctx: Record<string, unknown> = {
    ...calls,
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    lineWidth: 1,
    save: () =>
      kept.push({
        matrix,
        alpha: ctx.globalAlpha as number,
        over: ctx.globalCompositeOperation,
      }),
    restore: () => {
      const back = kept.pop();
      if (!back) return;
      matrix = back.matrix;
      ctx.globalAlpha = back.alpha;
      ctx.globalCompositeOperation = back.over;
    },
    translate: (x: number, y: number) => turned(1, 0, 0, 1, x, y),
    scale: (x: number, y: number) => turned(x, 0, 0, y, 0, 0),
    rotate: (by: number) => turned(Math.cos(by), Math.sin(by), -Math.sin(by), Math.cos(by), 0, 0),
    clearRect: () => {},
    setLineDash: () => {},
    // What a clip leaves out is still counted, so a clipped drawing reads as reaching too far, never too little.
    clip: () => {},
    beginPath: () => {
      own = [];
    },
    fill: (path?: unknown) => ink(ctx.fillStyle, drawn(path)),
    stroke: (path?: unknown) => ink(ctx.strokeStyle, drawn(path), ctx.lineWidth as number),
    fillRect: (x: number, y: number, w: number, h: number) => ink(ctx.fillStyle, boxed(x, y, w, h)),
    drawImage: (_: unknown, x: number, y: number, w: number, h: number) =>
      ink("rgba(0,0,0,1)", boxed(x, y, w, h)),
    createLinearGradient: gradient,
    createRadialGradient: gradient,
  };
  return { canvas: {} as HTMLCanvasElement, ctx: ctx as unknown as CanvasRenderingContext2D };
}

/** The home first mate at its largest: the canvas's size and the radius its shows are given (../Firstmate.tsx). */
const SIZE = 300;
const RADIUS = SIZE * 0.27;
const EFFECTS = [
  "tunnel",
  "sphere",
  "corkscrew",
  "supernova",
  "shower",
  "storm",
  "fireball",
  "orion",
  "dipper",
  "saturn",
  "galaxy",
  "algol",
  "blackhole",
  "murmuration",
] as const;
type Effect = (typeof EFFECTS)[number];

/** The effect's frames at `now`, as the first mate's loop hands them to the crew's (../Firstmate.tsx, ./CrewOrbit.tsx). */
function player(effect: Effect | null, startAt: number) {
  const warp = new CrewWarp();
  const supernova = new CrewSupernova();
  const meteors = new CrewMeteors();
  const home = new Float64Array(32);
  if (effect === "tunnel" || effect === "sphere" || effect === "corkscrew")
    warp.playing(effect, startAt, RADIUS, 0.5);
  else if (effect === "supernova") supernova.playing(startAt, RADIUS, 0.5);
  else if (effect === "shower" || effect === "storm" || effect === "fireball")
    meteors.playing(effect as MeteorVariant, startAt, RADIUS, 0.5, home, LIGHTS.rank);
  return (now: number) => {
    const p = effect ? (now - startAt) / FIDGET_DURATION_MS[effect] : 1;
    const play = effect && p < 1 ? { variant: effect, p, k: 1 } : null;
    const t = now / 1000;
    const pose = birdPose({
      time: t,
      listen: 0,
      work: 0,
      hello: null,
      lit: 0,
      gaze: { x: 0, y: 0 },
      clock: t,
      moment: play,
    });
    const flight = flightFrame(play, {
      t,
      size: SIZE,
      heat: 0.5,
      ink: [255, 255, 255],
      at: birdPlace(pose, SIZE),
    });
    if (flight) writeStormHome(flight.at, home);
    return {
      warp: warp.frame(now),
      supernova: supernova.frame(now),
      meteors: meteors.frame(now),
      flight,
      flock: play?.variant === "murmuration" ? { p, k: 1, size: SIZE } : null,
    };
  };
}

/** A made-up crew on a stage: `next` paints its next frame and says how far the ink and the canvases reach. */
function stageOf(random: () => number, viewport: { width: number; height: number }) {
  let now = 1_000;
  let playing = player(null, 0);
  const model = new ComputerOrbits(now, random);
  const fit = new CanvasFit();
  return {
    model,
    /** The moves the crew were told of, by crewmate. */
    moves: new Map<string, CrewMoveSaid>(),
    now: () => now,
    /** The first mate starts `effect`, already `et` of the way through it. */
    play: (effect: Effect, et: number) => {
      playing = player(effect, now - et * FIDGET_DURATION_MS[effect]);
    },
    next: (ms: number, inspected: string | null = null, rush = 0) => {
      now += ms;
      const { warp, supernova, meteors, flight, flock } = playing(now);
      const frame = model.update(now, false, rush, warp, supernova, meteors, flock);
      const stage = sceneBox(frame.scene, viewport, CREW_FIT.extentPx);
      const effect = Boolean(warp || supernova || meteors || flight);
      const box = fit.next(drawnBox(frame, stage, effect), now);
      const ink: Reach = { x: 0, up: 0, down: 0 };
      // On a sheet of no size its middle is (0, 0), so a shape's place is its reach.
      paintFrame(
        notingLayer(ink),
        notingLayer(ink),
        { width: 0, height: 0 },
        frame,
        COLORS,
        now,
        inspected,
        warp,
        supernova,
        meteors,
        flight,
      );
      return { ink, box };
    },
  };
}

type Stage = ReturnType<typeof stageOf>;
const outside = ({ ink, box }: ReturnType<Stage["next"]>): boolean =>
  ink.x > box.width / 2 || Math.max(ink.up, ink.down) > box.height / 2;

/** Seats a crew as the shell feeds one: states, waits, pins, arrows, circling pairs, tasks with parts, groups and moves. */
function seat(stage: Stage, random: () => number, size: number): string[] {
  const { model } = stage;
  const now = stage.now();
  const some = (most: number) => Math.floor(random() * (most + 1));
  const ids = Array.from({ length: size }, (_, i) => `c${i}`);
  const any = () => ids[some(size - 1)] as string;
  for (const id of ids) {
    const working = random() < 0.5;
    const wait = working && random() < 0.4 ? (random() < 0.5 ? "checks" : "job") : null;
    // The crew sit in groups only once every one is placed.
    model.setPlacement(id, null);
    model.spawn(id, working ? "working" : "idle", now, random() < 0.9, undefined, wait);
  }
  if (size === 0) return ids;
  model.setCaptainWaits(ids.filter(() => random() < 0.1));
  model.setPinned(ids.slice(0, some(Math.min(13, size))));
  model.setProjectOf(new Map(ids.map((id, i) => [id, `p${i % 5}`])));
  const waiters = [...new Set(Array.from({ length: some(12) }, any))];
  model.setDependencies(
    waiters.flatMap((waiterId) => {
      const blockerId = any();
      if (blockerId === waiterId || waiters.includes(blockerId)) return [];
      const mode = random() < 0.5 ? ("satellite" as const) : ("tether" as const);
      return [{ waiterId, mode, blockerId, index: 0, count: 1, arrows: [blockerId] }];
    }),
  );
  model.setPrograms(
    Array.from({ length: some(3) }, (_, i) => ({
      id: `program-${i}`,
      state: "live" as const,
      parts: [...new Set(Array.from({ length: 1 + some(14) }, any))].map((id) => ({
        id,
        state: random() < 0.8 ? ("live" as const) : ("done" as const),
      })),
    })),
    now,
  );
  const grouped = random();
  if (grouped < 0.3) {
    const count = 1 + some(4);
    const devices = Array.from({ length: count }, (_, i) => ({ id: `d${i}`, name: `Studio ${i}` }));
    model.configure(
      devices.map((d) => ({
        ...d,
        deviceId: d.id,
        kind: "work",
        role: "work",
        inReach: true,
      })) as never,
      "Home",
    );
    for (const id of ids) {
      const at = random() < 0.7 ? `d${some(count - 1)}` : null;
      model.setPlacement(id, at);
      const to = `d${some(count - 1)}`;
      if (random() < 0.5 || to === at) continue;
      const state = random() < 0.6 ? "waiting" : "moving";
      stage.moves.set(id, { from: at ?? RUNS_ON_THIS_MAC, to, state });
      model.setMove(id, stage.moves.get(id) ?? null, random() < 0.5);
    }
  } else if (grouped < 0.5) {
    const count = 2 + some(5);
    model.setGrouping({
      grouping: "project",
      projects: Array.from({ length: count }, (_, i) => ({ id: `p${i}`, name: `Project ${i}` })),
      projectOf: (id: string) => `p${Number(id.slice(1)) % count}`,
      focus: null,
    } as never);
  }
  return ids;
}

/** One thing the shell can tell the crew mid-scene. */
function happen(stage: Stage, random: () => number, ids: readonly string[], step: number): void {
  const id = ids[Math.floor(random() * ids.length)];
  const { model } = stage;
  const now = stage.now();
  const roll = random();
  if (roll < 0.15) {
    model.setPlacement(`new-${step}`, null);
    model.spawn(`new-${step}`, "working", now);
  } else if (id === undefined) return;
  else if (roll < 0.3) model.leave(id, random() < 0.5 ? "home" : "away", now);
  else if (roll < 0.45) model.nudge(id, now);
  else if (roll < 0.6) model.flicker(id, 1.4, now);
  else if (roll < 0.75) model.signal(id, random() < 0.5 ? "report" : "steer", now);
  else if (roll < 0.85) model.setStatus(id, random() < 0.5 ? "working" : "idle");
  else {
    // Its work starts across, so its hopping wires ease home from where they are.
    const move = stage.moves.get(id);
    if (move) model.setMove(id, { ...move, state: "moving" });
  }
}

const SEED = 5726;
const CASES = 40;
const FRAMES = 24;

describe("the crew canvases hold everything drawn on them", () => {
  // The web's glows are copies of a sprite canvas; a sprite with no context draws nothing and is placed the same.
  beforeEach(() => {
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => null }) });
    vi.stubGlobal("Path2D", NotedPath);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("in every frame of made-up crews, whatever they do and whatever the first mate plays", () => {
    const random = seededRandom(SEED);
    const cut: string[] = [];
    for (let k = 0; k < CASES; k++) {
      const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)] as T;
      const viewport = pick([
        { width: 1492, height: 922 },
        { width: 960, height: 640 },
        { width: 2560, height: 1400 },
      ]);
      const size = pick([0, 1, 5, 16, 24, 60, 97, 150, 238]);
      const stage = stageOf(random, viewport);
      const ids = seat(stage, random, size);
      const effect = random() < 0.6 ? pick(EFFECTS) : null;
      const rush = random() < 0.2 ? random() : 0;
      if (random() < 0.5) stage.next(3_000);
      if (effect) stage.play(effect, random() * 0.8);
      for (let f = 0; f < FRAMES; f++) {
        if (random() < 0.4) happen(stage, random, ids, f);
        const inspected = random() < 0.1 ? (ids[0] ?? null) : null;
        const drawn = stage.next(pick([8, 17, 50, 250]), inspected, rush);
        if (outside(drawn))
          cut.push(`case ${k}: ${size} crew, ${effect}, frame ${f}: ${JSON.stringify(drawn)}`);
      }
    }
    expect(cut.slice(0, 5)).toEqual([]);
  });

  // INF-25090: a waiting crewmate's wires hop out of its glyph. The canvases' steps hide a reach a few px
  // short at most places, so the real frames' crewmate is also put at every px of one step.
  it.each(["low", "medium", "high", "premium"] as const)(
    "through the hops of a %s crewmate that waits, wherever it sits",
    (tier) => {
      const model = new ComputerOrbits(0, seededRandom(SEED));
      model.configure([{ id: "d0", name: "Studio", kind: "work", pairedAt: 1, inReach: true }]);
      model.setPlacement("mover", null);
      model.spawn("mover", "working", 0, true, tier);
      model.setMove("mover", { from: RUNS_ON_THIS_MAC, to: "d0", state: "waiting" }, true);
      const cut: string[] = [];
      for (let now = 16; now < 24_000; now += 48) {
        const frame = model.update(now);
        const mover = frame.crew[0];
        if (!mover?.hop) throw new Error("Nothing hops");
        const x = 400 + ((now / 16) % 32);
        const alone: OrbitFrame = {
          ...frame,
          crew: [{ ...mover, x, y: 0, hop: { ...mover.hop, ux: 1, uy: 0 } }],
          orbits: [],
        };
        const ink: Reach = { x: 0, up: 0, down: 0 };
        const layer = notingLayer(ink);
        paintFrame(
          layer,
          layer,
          { width: 0, height: 0 },
          alone,
          COLORS,
          now,
          null,
          null,
          null,
          null,
          null,
        );
        const box = drawnBox(alone, { width: 0, height: 0 }, false);
        if (ink.x > box.width / 2) cut.push(`${now} ms: ${ink.x} past ${box.width / 2}`);
      }
      expect(cut).toEqual([]);
    },
  );

  // INF-25090: a crossing crewmate is drawn at both seats and its wires fly between them. Nobody else is
  // out, as another crewmate at the far seat would make the room by itself.
  it.each([
    { from: RUNS_ON_THIS_MAC, to: "d0" },
    { from: "d0", to: RUNS_ON_THIS_MAC },
    { from: "d0", to: "d1" },
  ])("through a crossing from $from to $to with nobody else out", (way) => {
    const stage = stageOf(seededRandom(SEED), { width: 1492, height: 922 });
    const { model } = stage;
    model.configure(
      ["d0", "d1"].map((id) => ({ id, name: id, kind: "work", pairedAt: 1, inReach: true })),
    );
    model.setPlacement("mover", way.from === RUNS_ON_THIS_MAC ? null : way.from);
    model.spawn("mover", "working", stage.now());
    model.setMove("mover", { ...way, state: "moving" }, true);
    const cut: string[] = [];
    for (let f = 0; f < 240; f++) {
      const drawn = stage.next(48);
      if (outside(drawn)) cut.push(`frame ${f}: ${JSON.stringify(drawn)}`);
    }
    expect(cut.slice(0, 5)).toEqual([]);
  });

  // INF-22044: the canvases reached 352 px above the first mate in a 1492 x
  // 922 window, and the storm's light trails higher.
  it.each([
    { width: 1492, height: 922 },
    { width: 960, height: 640 },
  ])("through a whole meteor storm in a $width x $height window", (viewport) => {
    const stage = stageOf(seededRandom(SEED), viewport);
    seat(stage, seededRandom(SEED), 5);
    stage.next(3_000);
    stage.play("storm", 0);
    let highest = 0;
    let cut = 0;
    for (let f = 0; f < 390; f++) {
      const drawn = stage.next(1000 / 60);
      highest = Math.max(highest, drawn.ink.up);
      if (outside(drawn)) cut++;
    }
    expect(highest, "the storm's top").toBeGreaterThan(352);
    expect(cut, "frames cut off").toBe(0);
  });

  // The approved Flight design: the bird flies beside a figure whose stars and trail reach past the
  // first mate's own square, whether or not any crew are out.
  it.each(EFFECTS.filter(isFlight))("through a whole %s with nobody out", (show: FlightShow) => {
    const stage = stageOf(seededRandom(SEED), { width: 1492, height: 922 });
    stage.play(show, 0);
    let widest = 0;
    let cut = 0;
    for (let f = 0; f < FIDGET_DURATION_MS[show] / (1000 / 60); f++) {
      const drawn = stage.next(1000 / 60);
      widest = Math.max(widest, drawn.ink.x);
      if (outside(drawn)) cut++;
    }
    expect(widest, "the show's farthest ink").toBeGreaterThan(SIZE / 2);
    expect(cut, "frames cut off").toBe(0);
  });
});

// INF-21934's approved plan: the canvases grow at once and shrink after two
// calm seconds, and an effect takes at least 832 px of width and the stage's
// full height.
describe("the crew canvases' size over time", () => {
  const box = (width: number, height = 320) => ({ width, height });

  it("grows in the frame that needs it and shrinks to the most needed over two calm seconds", () => {
    const fit = new CanvasFit();
    expect(fit.next(box(320), 0).width).toBe(320);
    expect(fit.next(box(640), 16).width).toBe(640);
    expect(fit.next(box(320), 1_000).width).toBe(640);
    expect(fit.next(box(480), 1_500).width).toBe(640);
    expect(fit.next(box(320), 2_015).width).toBe(640);
    expect(fit.next(box(320), 2_016).width).toBe(480);
  });

  it("starts the two seconds again when the room is needed once more", () => {
    const fit = new CanvasFit();
    fit.next(box(640), 0);
    fit.next(box(320), 1_900);
    fit.next(box(640), 1_950);
    expect(fit.next(box(320), 3_900).width).toBe(640);
    expect(fit.next(box(320), 3_950).width).toBe(320);
  });

  it("gives an effect 832 px of width and the stage's full height", () => {
    const frame = new ComputerOrbits(0).update(16);
    expect(drawnBox(frame, box(2560, 1184), true)).toEqual({ width: 832, height: 1184 });
  });
});
