import { BATCH_GATE } from "@shared/batchGate";
import { describe, expect, it } from "vitest";
import { drawCrewMove } from "./crewMovePaint";
import { CREW_MOVE, type CrewMove } from "./crewMoves";
import {
  type CrewColors,
  crewmateLight,
  drawCrewmate,
  drawDependencyLink,
  solidFor,
  TIER_SOLIDS,
} from "./crewmate";
import type { CrewmateFrame } from "./orbit";

const colors: CrewColors = { accent: [127, 220, 255], hot: [255, 162, 87], boost: 1 };

describe("crewmateLight", () => {
  it("keeps an idle crewmate a dim ice cyan and heats a working one to ember, like the rig", () => {
    const idle = crewmateLight(colors, 0);
    const working = crewmateLight(colors, 1);
    expect(idle.color).toEqual(colors.accent);
    expect(working.color).toEqual(colors.hot);
    // Idle recedes by strength, never by a second hue.
    expect(idle.strength).toBeLessThan(working.strength);
    expect(working.strength).toBe(1);
  });
});

// INF-676, the captain's direction A, and INF-1777, the captain's approved
// plan: a background wait banks the crewmate to idle strength inside a dashed
// cyan ring - "when waiting for checks, the crewmate should become blue ...
// when crewmate is waiting for a background command, it should be orange" -
// and the ring is never the beacon's full one ("perhaps it's the 'ring' that
// needs to look different from a full ring").
describe("a crewmate on a background wait", () => {
  it("banks to idle strength, ember for a background command and ice cyan for checks", () => {
    const local = crewmateLight(colors, 0, 1, 0, 1);
    const checks = crewmateLight(colors, 0, 1, 0, 0);
    expect(local.color).toEqual(colors.hot);
    expect(checks.color).toEqual(colors.accent);
    expect(local.strength).toBeCloseTo(0.6, 5);
    expect(checks.strength).toBeCloseTo(0.6, 5);
    expect(local.strength).toBeLessThan(crewmateLight(colors, 1).strength);
  });

  it("draws a dashed ring, ember for a local job and cyan for checks, with a travelling arc round the bird, and no lift or halo", () => {
    for (const [job, hue] of [
      [1, colors.hot],
      [undefined, colors.accent],
    ] as const) {
      const rec = recordingContext();
      drawCrewmate(rec.ctx, { ...settled, wait: 1, job, waitArc: 2 }, 0, 0, colors, 5_000);
      const ring = rec.log.filter((line) => line.startsWith("A120,0,24"));
      expect(ring).toHaveLength(2);
      // The faint ring is broken into twelve even dashes; the arc is whole.
      const dash = (2 * Math.PI * 24) / 12;
      expect(rec.dashes[0]?.[0]).toBeCloseTo(dash * 0.55, 5);
      expect(rec.dashes[0]?.[1]).toBeCloseTo(dash * 0.45, 5);
      const [faint, arc] = rec.strokes;
      expect(faint?.dash).toHaveLength(2);
      expect(arc?.dash).toHaveLength(0);
      expect(channels(faint?.style ?? "")).toEqual(hue);
      expect(channels(arc?.style ?? "")).not.toEqual(hue);
      // The bird itself takes the wait's hue and rests: no lit wing edge.
      expect(channels(rec.fills[0]?.style ?? "")).toEqual(hue);
      expect(rec.strokes.some((s) => whiteHot(s.style))).toBe(false);
    }
  });

  it("holds the dashed ring whole and still on a settled frame, and draws none when not waiting", () => {
    const still = recordingContext();
    drawCrewmate(still.ctx, { ...settled, wait: 1 }, 0, 0, colors, 5_000);
    expect(still.log.filter((line) => line.startsWith("A120,0,24"))).toHaveLength(1);
    expect(still.strokes[0]?.dash).toHaveLength(2);
    const plain = recordingContext();
    drawCrewmate(plain.ctx, settled, 0, 0, colors, 5_000);
    expect(plain.log.filter((line) => line.startsWith("A120,0,24"))).toHaveLength(0);
  });
});

// INF-1543, the captain's direction A, the beacon: the Tasks row's Waiting on
// you ring round the solid, in the accent, breathing at the captain's settings.
describe("a crewmate waiting on the captain", () => {
  const ringAt = (log: string[], r: number) =>
    log.filter((line) => line.startsWith("A120,0,") && Number(line.split(",")[2]) === r);
  const alphaOf = (style: string) => Number(style.split(",")[3]?.replace(")", ""));

  it("draws an accent ring at 0.9 of the glyph breathing between 0.25 and 0.85", () => {
    const faint = recordingContext();
    drawCrewmate(faint.ctx, { ...settled, captain: 1, captainBreath: 0 }, 0, 0, colors, 5_000);
    const bright = recordingContext();
    drawCrewmate(bright.ctx, { ...settled, captain: 1, captainBreath: 1 }, 0, 0, colors, 5_000);
    // 30 px glyph: 27 px ring, swelling 6% across the breath.
    expect(ringAt(faint.log, 27 * 0.97)).toHaveLength(1);
    expect(ringAt(bright.log, 27 * 1.03)).toHaveLength(1);
    const [lo, hi] = [faint.strokes[0], bright.strokes[0]];
    expect(channels(lo?.style ?? "")).toEqual(colors.accent);
    expect(channels(hi?.style ?? "")).toEqual(colors.accent);
    expect(alphaOf(lo?.style ?? "")).toBeCloseTo(0.25, 5);
    expect(alphaOf(hi?.style ?? "")).toBeCloseTo(0.85, 5);
  });

  it("holds the ring whole at mid light on a settled frame, and draws none when not waiting", () => {
    const still = recordingContext();
    drawCrewmate(still.ctx, { ...settled, captain: 1 }, 0, 0, colors, 5_000);
    expect(ringAt(still.log, 27)).toHaveLength(1);
    expect(alphaOf(still.strokes[0]?.style ?? "")).toBeCloseTo(0.55, 5);
    const plain = recordingContext();
    drawCrewmate(plain.ctx, settled, 0, 0, colors, 5_000);
    expect(ringAt(plain.log, 27)).toHaveLength(0);
  });

  it("keeps the solid's own hue and holds its wires at idle strength", () => {
    expect(crewmateLight(colors, 0, 0, 1)).toEqual(crewmateLight(colors, 0));
    expect(crewmateLight(colors, 1, 0, 1).color).toEqual(colors.hot);
    expect(crewmateLight(colors, 1, 0, 1).strength).toBeCloseTo(0.55, 5);
  });
});

/** A 2D context that records what each stroke and fill would paint, and nothing else. */
function recordingContext() {
  const arcs: { x: number; y: number; r: number; start: number; end: number }[] = [];
  const strokes: { style: string; alpha: number; dash: number[]; width: number }[] = [];
  const dashes: number[][] = [];
  let dash: number[] = [];
  const fills: { style: string; alpha: number }[] = [];
  /** Every call in order, with its arguments: two identical logs paint identical pixels. */
  const log: string[] = [];
  const ctx = {
    strokeStyle: "" as unknown,
    fillStyle: "" as unknown,
    globalAlpha: 1,
    lineWidth: 1,
    lineCap: "butt",
    createRadialGradient: () => ({ addColorStop: () => {} }),
    save: () => {},
    restore: () => {},
    translate: () => {},
    scale: () => {},
    rotate: () => {},
    closePath: () => {},
    quadraticCurveTo: () => {},
    beginPath: () => {},
    moveTo: (x: number, y: number) => log.push(`M${x},${y}`),
    lineTo: (x: number, y: number) => log.push(`L${x},${y}`),
    arc: (x: number, y: number, r: number, start: number, end: number) => {
      log.push(`A${x},${y},${r}`);
      arcs.push({ x, y, r, start, end });
    },
    fill: () => {
      fills.push({ style: String(ctx.fillStyle), alpha: ctx.globalAlpha });
      log.push(`F${String(ctx.fillStyle)}@${ctx.globalAlpha}`);
    },
    setLineDash: (segments: number[]) => {
      dash = [...segments];
      if (dash.length) dashes.push(dash);
      log.push(`D${dash.join(",")}`);
    },
    stroke: () => {
      strokes.push({
        style: String(ctx.strokeStyle),
        alpha: ctx.globalAlpha,
        dash,
        width: ctx.lineWidth,
      });
      log.push(`S${String(ctx.strokeStyle)}@${ctx.globalAlpha}/${ctx.lineWidth}`);
    },
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, strokes, fills, log, dashes, arcs };
}

const settled: CrewmateFrame = {
  id: "a",
  status: "idle",
  phase: "orbiting",
  leaveMode: null,
  x: 120,
  y: 0,
  depth: 1,
  size: 30,
  alpha: 1,
  unfold: 1,
  spark: 0,
  trail: [],
  work: 0,
  spin: 0.7,
  nudge: 0,
  flash: 0,
  flicker: 0,
  seed: 0.3,
};

const channels = (style: string) => (style.match(/\d+/g) ?? []).slice(0, 3).map(Number);
/** The filament's white-hot (255, 244, 224), give or take rounding. */
const whiteHot = (style: string) => {
  const [r = 0, g = 0, b = 0] = channels(style);
  return r >= 250 && g >= 238 && b >= 218;
};

describe("drawCrewmate's speed streak", () => {
  // The arc a racing crewmate just swept: from its own position, backwards.
  const streak = Array.from({ length: 13 }, (_, i) => ({ x: 120 + i * 4, y: -i * 2 }));
  const alphaOf = (style: string) => Number(style.split(",")[3]?.replace(")", ""));

  it("draws the streak under the solid and leaves the solid exactly as it was", () => {
    const plain = recordingContext();
    drawCrewmate(plain.ctx, settled, 0, 0, colors, 5_000);
    const racing = recordingContext();
    drawCrewmate(racing.ctx, { ...settled, streak }, 0, 0, colors, 5_000);
    const segments = racing.log.slice(0, 12 * 3);
    expect(segments.filter((line) => line.startsWith("S"))).toHaveLength(12);
    expect(segments[0]).toBe("M120,0");
    expect(racing.log.slice(12 * 3)).toEqual(plain.log);
  });

  it("is the crewmate's own light lifted toward white, fading and thinning away from it", () => {
    const working = { ...settled, work: 1, streak };
    const rec = recordingContext();
    drawCrewmate(rec.ctx, working, 0, 0, colors, 5_000);
    const lines = rec.log.slice(0, 12 * 3).filter((line) => line.startsWith("S"));
    const styles = rec.strokes.slice(0, 12).map((s) => s.style);
    // Ember (the working light) a quarter of the way to white-hot.
    expect(channels(styles[0] ?? "")).toEqual([255, 183, 121]);
    const alphas = styles.map(alphaOf);
    const widths = lines.map((line) => Number(line.split("/")[1]));
    for (let i = 1; i < 12; i++) {
      expect(alphas[i]).toBeLessThan(alphas[i - 1] ?? 0);
      expect(widths[i]).toBeLessThanOrEqual(widths[i - 1] ?? 0);
    }
    expect(alphas[0]).toBeCloseTo(0.42, 6);
  });

  it("draws nothing while the crewmate is folded to a point", () => {
    const rec = recordingContext();
    drawCrewmate(rec.ctx, { ...settled, streak, unfold: 0 }, 0, 0, colors, 5_000);
    expect(rec.strokes).toEqual([]);
  });
});

// Captain (INF-304): "the arrows that mark a blocked or review relationshop should be
// present at all times to make it more clear there's a relationship".
describe("the arrow from a waiting crewmate or a reviewer", () => {
  /** The arrow's line and head as drawn from (0, 0) to (`apart`, 0). */
  const arrow = (apart: number) => {
    const rec = recordingContext();
    drawDependencyLink(rec.ctx, { x: 0, y: 0 }, { x: apart, y: 0 }, 0, 0, colors, false);
    const points = rec.log.map((line) => line.match(/^[ML](-?[\d.]+),(-?[\d.]+)$/));
    const xs = points.flatMap((m) => (m ? [Number(m[1])] : []));
    return { strokes: rec.strokes.length, start: xs[0] ?? Number.NaN, tip: xs[1] ?? Number.NaN };
  };

  it("stays off both glyphs when they are far apart", () => {
    const { strokes, start, tip } = arrow(120);
    expect(strokes).toBe(2);
    expect(start).toBeGreaterThan(settled.size / 2);
    expect(tip).toBeLessThan(120 - settled.size / 2);
  });

  // Captain (INF-556): "the gray color is okay", and "for a reviewer relationship, it
  // should use the orange color that we use as active".
  it("draws a wait in the quiet gray and a review in the working ember, at rest and lit", () => {
    const quiet: CrewColors = { ...colors, quiet: [148, 156, 168] };
    const paint = (lit: boolean, kind: "wait" | "review") => {
      const rec = recordingContext();
      drawDependencyLink(rec.ctx, { x: 0, y: 0 }, { x: 120, y: 0 }, 0, 0, quiet, lit, kind);
      const line = rec.log.find((entry) => entry.startsWith("S")) ?? "";
      const style = line.slice(1).split("@")[0] ?? "";
      const alpha = Number(style.split(",")[3]?.replace(")", ""));
      return { color: channels(style), alpha, width: line.split("/")[1] };
    };
    expect(paint(false, "wait")).toEqual({ color: [148, 156, 168], alpha: 0.28, width: "1" });
    expect(paint(true, "wait")).toEqual({ color: colors.accent, alpha: 0.7, width: "1.4" });
    expect(paint(false, "review")).toEqual({ color: colors.hot, alpha: 0.28, width: "1" });
    expect(paint(true, "review")).toEqual({ color: colors.hot, alpha: 0.7, width: "1.4" });
  });

  it("is drawn however close the two crewmates come on screen, pointing at the one waited on", () => {
    for (const apart of [44, 30, 18, 8, 3]) {
      const { strokes, start, tip } = arrow(apart);
      expect(strokes, `${apart} px apart`).toBe(2);
      expect(start, `${apart} px apart`).toBeGreaterThanOrEqual(0);
      expect(tip, `${apart} px apart`).toBeGreaterThan(start);
      expect(tip, `${apart} px apart`).toBeLessThanOrEqual(apart);
    }
  });
});

describe("a crewmate's solid follows the slot it is served on", () => {
  const TIERS = ["low", "medium", "high", "premium"] as const;
  /** At rest, so every stroke is a wire of the solid, the first fill the bird's body and the rest its nodes. */
  const paint = (frame: CrewmateFrame) => {
    const rec = recordingContext();
    drawCrewmate(rec.ctx, frame, 0, 0, colors, 5_000);
    return rec;
  };

  it("draws a richer solid for a stronger slot: tetrahedron, octahedron, icosahedron, geodesic", () => {
    const counts = Object.fromEntries(
      TIERS.map((tier) => {
        const { strokes, fills } = paint({ ...settled, tier });
        return [tier, [strokes.length, fills.length]];
      }),
    );
    // Wires, then the body and its nodes: the geodesic sphere keeps a node only on the
    // icosahedron's own twelve corners.
    expect(counts).toEqual({
      low: [6, 5],
      medium: [12, 7],
      high: [30, 13],
      premium: [120, 13],
    });
  });

  it("paints a crewmate whose slot is unknown exactly as a low one: today's tetrahedron", () => {
    const unknown = paint(settled);
    expect(unknown.log).toEqual(paint({ ...settled, tier: "low" }).log);
    expect(unknown.strokes).toHaveLength(6);
    expect(solidFor(undefined)).toBe(TIER_SOLIDS.low);
  });

  it("keeps the status color on every bird: white idle on a dark stage, ember working, ink on a light one", () => {
    for (const tier of TIERS) {
      const idle = paint({ ...settled, tier });
      expect(idle.fills[0]?.style).toBe("rgba(255,255,255,1)");
      expect(new Set(idle.strokes.map((s) => s.style)).size).toBe(1);
      const working = paint({ ...settled, tier, work: 1, status: "working" });
      expect(working.fills.find((fill) => fill.style.startsWith("rgba"))?.style).toBe(
        "rgba(255,162,87,1)",
      );
      const onLight = recordingContext();
      drawCrewmate(
        onLight.ctx,
        { ...settled, tier },
        0,
        0,
        { ...colors, bg: [238, 241, 247] },
        5_000,
      );
      expect(onLight.fills[0]?.style).toBe("rgba(34,71,97,1)");
    }
  });

  // Each wire's colour is typed by hand: the bird's ink pulled a fifth of the way to the filament's
  // white-hot (255, 244, 224) on a dark stage, so a uniformly wrong wire colour cannot pass.
  it("colours every wire of every solid for idle, working, a checks wait and a local-job wait", () => {
    const wires = (frame: CrewmateFrame) =>
      new Set(paint(frame).strokes.map((stroke) => channels(stroke.style).join(",")));
    for (const tier of TIERS) {
      expect(wires({ ...settled, tier })).toEqual(new Set(["255,253,249"]));
      expect(wires({ ...settled, tier, work: 1, status: "working" })).toEqual(
        new Set(["255,178,114"]),
      );
      // A wait's dashes and arc are not wires: the ring strokes come first and carry no tier wire count.
      const checks = paint({ ...settled, tier, wait: 1 });
      const wireCount = TIER_SOLIDS[tier].e.length;
      expect(
        new Set(checks.strokes.slice(-wireCount).map((s) => channels(s.style).join(","))),
      ).toEqual(new Set(["153,225,249"]));
      const local = paint({ ...settled, tier, wait: 1, job: 1 });
      expect(
        new Set(local.strokes.slice(-wireCount).map((s) => channels(s.style).join(","))),
      ).toEqual(new Set(["255,178,114"]));
      const onLight = recordingContext();
      drawCrewmate(
        onLight.ctx,
        { ...settled, tier },
        0,
        0,
        { ...colors, bg: [238, 241, 247] },
        5_000,
      );
      expect(new Set(onLight.strokes.map((s) => channels(s.style).join(",")))).toEqual(
        new Set(["34,71,97"]),
      );
    }
  });

  // Glasswing: the wait blend comes from the orbit already eased. Halfway to checks
  // the white body must be halfway to cyan, not just a quarter of the way there.
  it("uses the wait share once when a bird banks for checks", () => {
    const bird = paint({ ...settled, status: "working", wait: 0.5 });
    expect(channels(bird.fills[0]?.style ?? "")).toEqual([191, 238, 255]);
  });

  it("blends the bird between a checks wait and a local job instead of switching at the half", () => {
    const body = (job: number) =>
      channels(
        paint({ ...settled, wait: 1, job }).fills.find((f) => f.style.startsWith("rgba"))?.style ??
          "",
      );
    expect(body(0)).toEqual([127, 220, 255]);
    expect(body(1)).toEqual([255, 162, 87]);
    expect(body(0.45)[0]).toBeLessThan(body(0.55)[0] as number);
    expect(Math.abs((body(0.55)[0] as number) - (body(0.45)[0] as number))).toBeLessThan(30);
  });

  it("moves every flickering wire toward white-hot and never away from it", () => {
    for (const tier of TIERS) {
      const rest = paint({ ...settled, tier, work: 1, status: "working" });
      const lit = paint({ ...settled, tier, work: 1, status: "working", flicker: 2 });
      const blue = (rec: typeof rest) => rec.strokes.map((s) => channels(s.style)[2] as number);
      const base = blue(rest)[0] as number;
      expect(blue(lit).every((b) => b >= base)).toBe(true);
      expect(Math.max(...blue(lit))).toBeGreaterThan(base + 40);
    }
  });

  // Glasswing keeps the full tier mark inside the open wing, including on focus.
  it("opens the focused wing far enough for the highest and lowest tier wires", () => {
    for (const lift of [0, 1]) {
      const rec = recordingContext();
      drawCrewmate(
        rec.ctx,
        { ...settled, tier: "premium", lift, work: 1 },
        0,
        0,
        colors,
        5000,
        true,
      );
      const body = rec.log.findIndex((entry) => entry.startsWith("Frgba"));
      const wing = rec.log.slice(0, body);
      const ys = (entries: string[]) =>
        entries.filter((entry) => /^[ML]/.test(entry)).map((entry) => Number(entry.split(",")[1]));
      const opening = ys(wing.slice(wing.findLastIndex((entry) => entry.startsWith("M"))));
      const wires = ys(rec.log.slice(body + 1)).slice(-2 * TIER_SOLIDS.premium.e.length);
      expect(wires).toHaveLength(240);
      expect(Math.min(...wires)).toBeGreaterThan(Math.min(...opening));
      expect(Math.max(...wires)).toBeLessThan(Math.max(...opening));
    }
  });

  it("grows the tier solid on the focused crewmate so tiers read apart at a small glyph", () => {
    const spread = (focused: boolean) => {
      const rec = recordingContext();
      drawCrewmate(rec.ctx, { ...settled, tier: "premium" }, 0, 0, colors, 5_000, focused);
      const xs = rec.log
        .slice(-240)
        .filter((line) => line.startsWith("M") || line.startsWith("L"))
        .map((line) => Number(line.slice(1).split(",")[0]));
      return Math.max(...xs) - Math.min(...xs);
    };
    expect(spread(true)).toBeGreaterThan(spread(false) * 1.5);
  });

  it("flickers every solid on its own wires and lifts the bird's light, never changing one at rest", () => {
    const sum = (xs: { alpha: number }[]) => xs.reduce((a, s) => a + s.alpha, 0);
    for (const tier of TIERS) {
      const rest = paint({ ...settled, tier });
      expect(new Set(rest.strokes.map((s) => s.style)).size).toBe(1);
      const lit = paint({ ...settled, tier, flicker: 2 });
      expect(new Set(lit.strokes.map((s) => s.style)).size).toBeGreaterThan(2);
      expect(sum(lit.strokes)).toBeGreaterThan(sum(rest.strokes) * 1.5);
      expect(lit.fills[0]?.alpha).toBeGreaterThan(rest.fills[0]?.alpha ?? 1);
    }
  });
});

// Approved batch gate: two banked accent arcs replace the checks dashes, without a tick or halo.
it("draws the approved paired gate arcs at the frame's turn, never the checks ring", () => {
  for (const turn of [0, 1]) {
    const rec = recordingContext();
    drawCrewmate(
      rec.ctx,
      { ...settled, wait: 1, batch: true, batchTurn: turn },
      0,
      0,
      colors,
      5000,
    );
    const arcs = rec.arcs.filter((arc) => arc.r === settled.size * BATCH_GATE.ring);
    expect(arcs).toHaveLength(2);
    const half = (BATCH_GATE.arcDeg * Math.PI) / 360;
    for (const [i, arc] of arcs.entries()) {
      expect(arc.start).toBeCloseTo(i * Math.PI - half + turn, 5);
      expect(arc.end).toBeCloseTo(i * Math.PI + half + turn, 5);
    }
    expect(rec.dashes).toEqual([]);
    expect(
      rec.strokes
        .slice(0, 2)
        .every((stroke) => channels(stroke.style).join() === colors.accent.join()),
    ).toBe(true);
    expect(rec.strokes.some((stroke) => whiteHot(stroke.style))).toBe(false);
  }
});

describe("a crewmate whose work crosses to another computer", () => {
  const crossing: CrewMove = {
    id: "a",
    from: "home",
    to: "studio",
    phase: "crossing",
    askedAt: null,
    crossAt: 0,
    endAt: 0,
    ending: null,
  };
  /** How lit the bird is at the old seat and the new one, 0 for none. */
  const birds = (now: number, change: Partial<CrewMove> = {}) => {
    const near = recordingContext();
    const far = recordingContext();
    const draw = {
      move: { ...crossing, ...change },
      way: { shared: 0, thin: 0 },
      spin: 0.7,
      from: { x: 0, y: 0, home: true },
      to: { x: 400, y: 0, home: false },
      now,
      still: false,
    };
    // The far layer holds the seat behind the first mate, so each seat's bird is told apart.
    const move = { id: "a", src: settled, dst: { ...settled, x: 400, depth: 0 }, draw };
    drawCrewMove(near.ctx, far.ctx, move, 0, 0, colors);
    const lit = ({ fills }: typeof near) =>
      Math.max(0, ...fills.filter((f) => f.style === "rgba(255,255,255,1)").map((f) => f.alpha));
    return [lit(near), lit(far)];
  };

  it("leaves its bird half lit at each seat, and whole only where its work is", () => {
    const whole = recordingContext();
    drawCrewmate(whole.ctx, settled, 0, 0, colors, 0);
    const full = whole.fills[0]?.alpha ?? 0;
    const [left = 0, none] = birds(0);
    expect(left).toBeCloseTo(full, 5);
    expect(none).toBe(0);
    const [here = 0, there = 0] = birds(20_000);
    expect(here).toBeCloseTo(there, 5);
    expect(here).toBeLessThan(full / 2);
    expect(here).toBeGreaterThan(0.2);
    const [gone, landed = 0] = birds(20_000 + CREW_MOVE.landMs, {
      phase: "landing",
      endAt: 20_000,
    });
    expect(gone).toBe(0);
    expect(landed).toBeCloseTo(full, 5);
  });
});
