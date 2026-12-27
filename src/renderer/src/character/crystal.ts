import { clamp01, easeInOut } from "./face";

// The crystal parameter: the first mate asks a stronger model. On desktop the
// bird draws it as an egg (./glasswingMoments), which reads this module's
// climbing band and the length of its answer. The hidden rig still takes the
// crystal's pose below: the two hexagon rings stood up as a hexagonal
// bipyramid, the outer ring its equator, two vertices of the retired square
// its apexes and the other two sunk away.
//
// Crystal is a PARAMETER over the working state, like busy - never a state
// (the machine carries it and never acts on it). firstmatePainter.ts owns the
// easing (`k`). The light is cool white (accent mixed toward white) and the
// ember is banked, not mixed: the wires take the cool family outright and the
// eyes and cores keep half the heat, so the wires never pass through the gray
// midpoint of cyan and ember.
//
// Everything is DOM-free.

/** Projected vertex: screen x, screen y, depth scale, 4D w. */
export type CrPt = [number, number, number, number];

export type Rgb = [number, number, number];

/** The captain's tuning (the review board's `CR_DEFAULTS`). */
export const CR = {
  /** Turn of the whole form, rad/s. */
  turn: 0.45,
  /** The inner ring's counter-turn, as a multiple of the turn. */
  innerCounter: 0.6,
  /** Tilt toward the viewer about the screen x axis, rad. */
  tilt: 0.34,
  /** Apex height, in units of R. */
  apex: 1.18,
  /** Equator radius, in units of R. */
  equator: 0.98,
  /** Inner ring radius, in units of R. */
  inner: 0.5,
  /** One climbing band per period, s. */
  bandPeriod: 3.0,
  /** Gaussian band width, in units of R. */
  bandWidth: 0.28,
  bandGain: 1.1,
  /** How strongly the apexes carry the halo. */
  apexGlow: 1,
} as const;

/** How long the answer's descending band takes, ms. */
export const CRYSTAL_ANSWER_MS = 1100;
/** How much of the ember the eyes and cores keep while crystaling. */
export const CRYSTAL_EMBER_KEEP = 0.5;
/** Camera distance of the crystal's own perspective, in units of R. */
const PERSP = 3.4;

/**
 * The vertex layout the host hands over: which of the tesseract's 16
 * vertices form the equator and inner ring (in ring order), which two become
 * the apexes (upper, lower), and which two sink.
 */
export type CrLayout = {
  equator: readonly number[];
  inner: readonly number[];
  apexes: readonly [number, number];
  sinks: readonly number[];
};

/** The form's 24 edges: the equator and inner hexagons, and every equator vertex to both apexes. */
export function crystalEdges(layout: CrLayout): [number, number][] {
  const edges: [number, number][] = [];
  for (const ring of [layout.equator, layout.inner]) {
    ring.forEach((v, i) => {
      edges.push([v, ring[(i + 1) % ring.length] as number]);
    });
  }
  for (const v of layout.equator) {
    edges.push([v, layout.apexes[0]]);
    edges.push([v, layout.apexes[1]]);
  }
  return edges;
}

/**
 * The crystal pose of every vertex at `tSec`, in units of R around the
 * center before projection: x right, y down, z toward the viewer after the
 * tilt. Sinking vertices sit at the origin.
 */
export function crystalPose(layout: CrLayout, tSec: number): Map<number, [number, number, number]> {
  const out = new Map<number, [number, number, number]>();
  const turn = tSec * CR.turn;
  const ct = Math.cos(CR.tilt);
  const st = Math.sin(CR.tilt);
  const place = (v: number, x: number, y: number, z: number) => {
    // Tilt the top toward the viewer: we look at the form from a little above.
    out.set(v, [x, y * ct + z * st, -y * st + z * ct]);
  };
  const n = layout.equator.length;
  layout.equator.forEach((v, i) => {
    const a = turn + (i / n) * Math.PI * 2;
    place(v, Math.cos(a) * CR.equator, 0, Math.sin(a) * CR.equator);
  });
  const m = layout.inner.length;
  layout.inner.forEach((v, i) => {
    // Twisted half a step against the equator, counter-turning.
    const a = -turn * CR.innerCounter + ((i + 0.5) / m) * Math.PI * 2;
    place(v, Math.cos(a) * CR.inner, 0, Math.sin(a) * CR.inner);
  });
  place(layout.apexes[0], 0, -CR.apex, 0);
  place(layout.apexes[1], 0, CR.apex, 0);
  for (const v of layout.sinks) out.set(v, [0, 0, 0]);
  return out;
}

/** Project a crystal-space point (units of R) to the screen. */
export function projectCrystal(
  p: readonly [number, number, number],
  c: number,
  R: number,
): { x: number; y: number; scale: number } {
  const scale = PERSP / (PERSP - p[2]);
  return { x: c + p[0] * R * scale, y: c + p[1] * R * scale, scale };
}

/**
 * Move the vertices into the crystal by the eased crystal amount `k`. Runs
 * after the flat listening morph and before the emote pose, so the halo
 * mask and the crisp pass see the same points. `depthOut` receives each
 * vertex's crystal depth (0 far .. 1 near), which grades the form's edges.
 */
export function placeCrystalVertices(
  k: number,
  layout: CrLayout,
  pts: CrPt[],
  c: number,
  R: number,
  tSec: number,
  depthOut: Float64Array,
): void {
  if (k <= 0.001) return;
  const e = easeInOut(clamp01(k));
  for (const [v, p] of crystalPose(layout, tSec)) {
    const pt = pts[v] as CrPt;
    const s = projectCrystal(p, c, R);
    pt[0] += (s.x - pt[0]) * e;
    pt[1] += (s.y - pt[1]) * e;
    pt[2] += (s.scale - pt[2]) * e;
    // Near vertices read as the inner (bright) family.
    pt[3] += (p[2] * 0.6 - pt[3]) * e;
    depthOut[v] = clamp01(0.5 + p[2] / (2 * CR.apex));
  }
}

export function crystalColors(acc: Rgb): { cool: Rgb; coolCore: Rgb } {
  const toward = (t: number): Rgb => [
    acc[0] + (255 - acc[0]) * t,
    acc[1] + (255 - acc[1]) * t,
    acc[2] + (255 - acc[2]) * t,
  ];
  return { cool: toward(0.55), coolCore: toward(0.85) };
}

/**
 * The banked ember: the wires lose the heat as the crystal forms; the eyes
 * and cores keep CRYSTAL_EMBER_KEEP of it.
 */
export function bankedHeat(heat: number, k: number): { wire: number; core: number } {
  return { wire: heat * (1 - k), core: heat * (1 - k * (1 - CRYSTAL_EMBER_KEEP)) };
}

/** The climbing band's height at crystal age `ageSec`: 0 = lower apex, 1 = upper, overshooting both ends so it enters and leaves dark. */
export function climbingBand(ageSec: number): number {
  const phase = (((ageSec % CR.bandPeriod) + CR.bandPeriod) % CR.bandPeriod) / CR.bandPeriod;
  const pad = CR.bandWidth / (2 * CR.apex);
  return -pad * 2 + phase * (1 + pad * 4);
}

/** The answer band's height `sinceAnswerMs` after the crystal ended (1 = upper apex, falling), or null once it has landed. */
export function answerBand(sinceAnswerMs: number): number | null {
  if (sinceAnswerMs < 0 || sinceAnswerMs >= CRYSTAL_ANSWER_MS) return null;
  const pad = CR.bandWidth / (2 * CR.apex);
  return 1 + pad * 2 - (sinceAnswerMs / CRYSTAL_ANSWER_MS) * (1 + pad * 4);
}

/** Band light at a height `h` (0 lower apex .. 1 upper) for a band centered at `band`. */
export function bandLight(h: number, band: number): number {
  const d = ((h - band) * 2 * CR.apex) / CR.bandWidth;
  return Math.exp(-d * d);
}
