// Glasswing: the first mate drawn as the little bird of the supplied picture, and the same silhouette
// the crew birds wear (docs/renderer.md, "The character"). The art is measured from that picture
// (./glasswingData); this module owns its geometry, its poses and its painter. There is no raster
// art, no eyes, no feet and no fill on the main bird: a dotted outline, a sparse mesh, an open
// crescent wing and a wake of separate flecks and small curved wisps.

import { filamentWaver } from "./flicker";
import {
  CRESCENT_KNOTS,
  DUST_STARTS,
  RIM_KNOTS,
  STARS as STAR_DATA,
  THREADS as THREAD_DATA,
  WISP_STARTS,
} from "./glasswingData";
import {
  type BirdCues,
  type BirdPlay,
  FLOCK_SCALE,
  flockWing,
  momentPose,
  paintEgg,
  paintMoment,
  paintSwan,
  SWAN,
} from "./glasswingMoments";
import {
  BIRD_TRICK_MS,
  bell,
  dot,
  FOLD_PILOTS,
  type FoldPoint,
  glint,
  haze,
  isBirdTrick,
  type Pt,
  paintFallingStar,
  paintPaperBird,
  paintRibbon,
  paperBird,
  rgb,
  ribbonBird,
  smooth,
  type TrickPlay,
  type TrickPose,
  trickPose,
} from "./glasswingTricks";

// The geometry test reads the easing it expects the poses to follow from here.
export { bell };

/** Where the body sits in the art, and the body's radius there: the stage maps these to 50 of its 300 units. */
export const GLASSWING = {
  center: [512, 233] as Pt,
  radius: 146,
  /** The body's radius in the 300-unit character frame, before the stage scales it. */
  stageRadius: 50,
  stageUnits: 300,
  /** In art units, leaving room inside the wing for perspective and the corner dots. */
  wingCenter: [558, 288] as Pt,
  wingSolid: 38,
  /** Seed of the bead and wisp scatter: the home stage and the card stage scatter alike because both read this one run. */
  seed: 7527,
} as const;

/** Art units to stage units. */
export const GLASSWING_UNIT = GLASSWING.stageRadius / GLASSWING.radius;

const dist = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const clamp = (n: number, a = 0, b = 1): number => Math.max(a, Math.min(b, n));
const mixN = (a: number, b: number, t: number): number => a + (b - a) * t;

function pairs(flat: readonly number[], n: number): number[][] {
  const out: number[][] = [];
  for (let i = 0; i < flat.length; i += n) out.push(flat.slice(i, i + n));
  return out;
}

/** A closed Catmull-Rom outline sampled once a unit along its length. */
function spline(knots: Pt[]): Pt[] {
  const pts: [number, number, number][] = [];
  const n = knots.length;
  let d = 0;
  for (let j = 0; j < n; j++) {
    const a = knots[(j + n - 1) % n] as Pt;
    const b = knots[j] as Pt;
    const c = knots[(j + 1) % n] as Pt;
    const e = knots[(j + 2) % n] as Pt;
    const steps = Math.ceil(dist(b, c) * 2.5);
    for (let h = 0; h < steps; h++) {
      const u = h / steps;
      const l = u * u;
      const m = l * u;
      const p = [0, 1].map(
        (i) =>
          0.5 *
          (2 * (b[i] as number) +
            (-(a[i] as number) + (c[i] as number)) * u +
            (2 * (a[i] as number) -
              5 * (b[i] as number) +
              4 * (c[i] as number) -
              (e[i] as number)) *
              l +
            (-(a[i] as number) + 3 * (b[i] as number) - 3 * (c[i] as number) + (e[i] as number)) *
              m),
      ) as Pt;
      const last = pts[pts.length - 1];
      if (last) d += Math.hypot(p[0] - last[0], p[1] - last[1]);
      pts.push([p[0], p[1], d]);
    }
  }
  const arr: Pt[] = [];
  let ix = 0;
  for (let i = 0; i < d; i++) {
    while (ix < pts.length - 1 && ((pts[ix] as number[])[2] as number) < i) ix++;
    const p = pts[ix] as number[];
    arr.push([p[0] as number, p[1] as number]);
  }
  return arr;
}

/** The generator the art was measured with: a linear congruential stream, so the home stage and the card stage scatter alike. */
function rng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) | 0;
    return (s >>> 0) / 4294967296;
  };
}

/** The outline, and the open wing's contour: points a unit apart. */
export const SHELL: Pt[] = spline(pairs(RIM_KNOTS, 2) as Pt[]);
export const HOLE: Pt[] = spline(pairs(CRESCENT_KNOTS, 2) as Pt[]);
const BORDERS: Pt[][] = [SHELL, HOLE];

/** The mesh points (x, y, radius) and the threads between them. */
export const STARS: ReadonlyArray<readonly [number, number, number]> = pairs(STAR_DATA, 3) as [
  number,
  number,
  number,
][];
export const THREADS: ReadonlyArray<readonly [number, number]> = pairs(THREAD_DATA, 2) as [
  number,
  number,
][];

/** A bead of the dotted outline: x, y, radius, brightness band 0..5, its index along the contour, and the fold's vertex that gathers it. */
export type Bead = readonly [
  x: number,
  y: number,
  r: number,
  band: number,
  j: number,
  pilot: number,
];
/** A mesh point's fan to a contour: star index, border, contour index and how far along it reaches. */
type Facet = readonly [star: number, border: number, j: number, reach: number];
/** A wake mote: x, y, phase, radius, run length (1 fleck, more a wisp), brightness group, rank. */
type Mote = readonly [x: number, y: number, b: number, r: number, n: number, g: number, u: number];

function nearestIndex(p: Pt, P: readonly Pt[]): number {
  let chosen = 0;
  let best = Number.POSITIVE_INFINITY;
  for (let j = 0; j < P.length; j++) {
    const v = P[j] as Pt;
    const t = (p[0] - v[0]) ** 2 + (p[1] - v[1]) ** 2;
    if (t < best) {
      best = t;
      chosen = j;
    }
  }
  return chosen;
}

const rand = rng(GLASSWING.seed);
const normal = (): number => rand() + rand() + rand() + rand() - 2;

export const BEADS: Bead[][] = BORDERS.map((P) => {
  const a: Bead[] = [];
  for (let i = 0; i < P.length * 3.1; i++) {
    const j = Math.floor(rand() * P.length);
    const [x, y] = P[j] as Pt;
    const k = rand();
    const u = normal();
    const v = normal();
    const margin = k < 0.58 ? 1.51 : k < 0.85 ? 2.53 : 6.4;
    a.push([
      x + u * margin,
      y + v * margin,
      0.47 + rand() * 0.72,
      Math.floor(rand() * 6),
      j,
      nearestIndex(P[j] as Pt, FOLD_PILOTS),
    ]);
  }
  return a;
});

const FACETS: Facet[] = (() => {
  const out: Facet[] = [];
  for (const [n, P] of BORDERS.entries()) {
    for (const [i, p] of STARS.entries()) {
      const j = nearestIndex([p[0], p[1]], P);
      const d = dist([p[0], p[1]], P[j] as Pt);
      if (d > 22 || p[2] < 0.64) continue;
      out.push([i, n, j, Math.floor(Math.sqrt(22 * 22 - d * d))]);
    }
  }
  return out;
})();

const CLOUD: Mote[] = (() => {
  const out: Mote[] = [];
  for (const seed of [DUST_STARTS, WISP_STARTS]) {
    for (let i = 0; i < seed.length; i += 2) {
      const b = rand() * Math.PI * 2;
      const r = 0.66 + rand() * 0.36;
      const n = seed === WISP_STARTS ? 3 + Math.floor(rand() * 4) : 1;
      out.push([
        (seed[i] as number) + rand() - 0.5,
        (seed[i + 1] as number) + rand() - 0.5,
        b,
        r,
        n,
        Math.floor(rand() * 4),
        rand(),
      ]);
    }
  }
  return out;
})();

/** The outline's knots joined into a Path2D, in art units. */
function polygon(P: readonly Pt[], into?: Path2D): Path2D {
  const d = into ?? new Path2D();
  for (const [i, [x, y]] of P.entries()) {
    if (i) d.lineTo(x, y);
    else d.moveTo(x, y);
  }
  d.closePath();
  return d;
}

/** How the wing is carried: a shear and a lift of the hole against the body, by the wing's amount. */
function wingPoint(x: number, y: number, wing: number): Pt {
  return [x + wing * (y - 232) * 0.08, y - wing * (0.18 + (0.82 * (x - 458)) / 190) * 23];
}

/** What the painter takes of the pose each frame; every field is a number the machine and clock already own. */
export type BirdPose = {
  /** Seconds on the bird's own clock: it stops while listening so the mesh and wake hold still. */
  time: number;
  /** The wing's lift against the body, 0 at rest, about 1.3 at a hello's top. */
  wing: number;
  /** Rise (negative up), tilt and squash of the whole bird, in art units and radians. */
  ty: number;
  theta: number;
  sy: number;
  /** The listening light, 0..1, from calm.ts's bounded breath. */
  lit: number;
  /** The working posture, 0..1: lifting crescent and the lights that travel the rim. */
  work: number;
  /** The token flicker's strength, 0..1+: the mesh threads and beads waver white-hot on their own phases. */
  flick: number;
  /** The held clock and its share of the pose above, including the fade into listening. */
  moment: BirdPlay | null;
  motion: ReturnType<typeof momentPose>;
  cues?: BirdCues;
  play: TrickPlay | null;
  trick: TrickPose;
};

export const LISTEN_SETTLE_S = 0.35;

/**
 * The bird's pose from the machine's facts. `listen` is the 0..1 settle toward the listening tilt
 * (350 ms), `work` the 0..1 working posture, `hello` the seconds into a hello, or null.
 * Heat is not a pose: it tints the rim in any state and never moves the bird.
 */
export function birdPose(i: {
  time: number;
  listen: number;
  work: number;
  hello: number | null;
  lit: number;
  gaze: { x: number; y: number };
  clock: number;
  flick?: number;
  moment?: BirdPlay | null;
  cues?: BirdCues;
}): BirdPose {
  const { listen: L, hello, clock: t } = i;
  // Work motion ends by the listening deadline: whatever of the working posture is left fades
  // with the 350 ms settle, so the clock-driven lift and travelling lights never ride into listening.
  const puff = clamp(i.cues?.cinch ?? 0);
  const W = i.work * (1 - L) * (1 - puff) * (1 - (i.cues?.egg ?? 0));
  const breath = Math.sin((i.time * Math.PI * 2) / 4.8);
  const rest = 1 - L;
  let wing = breath * 0.11;
  let ty = -4 * breath + i.gaze.y * 2.4 * rest;
  let theta = 0.014 * breath + 0.066 * L + i.gaze.x * 0.035 * rest;
  let sy = 1 + 0.011 * breath;
  if (W > 0) {
    wing += W * (0.54 + 0.35 * Math.sin(t * 4.4));
    ty += W * (4 * Math.sin(t * 4.4) - 9);
    theta += 0.025 * W * Math.sin(t * 2.2);
  }
  if (hello !== null) {
    const jump = bell(0.17, 1.05, hello);
    const bow = bell(0.95, 1.89, hello);
    ty += -49 * jump + 14 * bow;
    theta += 0.102 * jump - 0.18 * bow;
    wing += jump * 1.26 - 0.26 * bow;
    sy -= 0.07 * bow;
  }
  const moment = i.moment ?? null;
  const motion = momentPose(moment, i.cues);
  const play =
    moment && isBirdTrick(moment.variant)
      ? {
          variant: moment.variant,
          t: (moment.p * BIRD_TRICK_MS[moment.variant]) / 1000,
          k: moment.k,
        }
      : null;
  const trick = trickPose(play, wing);
  return {
    time: i.time,
    motion,
    moment,
    cues: i.cues,
    wing: wing + trick.wing + motion.wing,
    ty: ty + trick.ty + motion.y,
    theta: theta + trick.theta + motion.theta,
    sy: sy * motion.stretch,
    lit: i.lit,
    work: W,
    flick: i.flick ?? 0,
    play,
    trick,
  };
}

export type BirdColors = {
  /** The bird's ink at rest (white on dark, a contrasting ink on light) and its warm ink under heat. */
  ink: readonly number[];
  warm: readonly number[];
  light: boolean;
  /** The theme's wire accent: the ink of the figures it gathers into. */
  accent: readonly number[];
};

const mixRgb = (
  a: readonly number[],
  b: readonly number[],
  t: number,
): [number, number, number] => {
  const at = (i: number): number => mixN(a[i] as number, b[i] as number, t);
  return [at(0), at(1), at(2)];
};

/** The ink under `heat` (0..1): the rest ink warming toward the ember. */
export function birdInk(c: BirdColors, heat: number): [number, number, number] {
  return mixRgb(c.ink, c.warm, clamp(heat));
}

/**
 * The bird's body in art units: the mesh clipped to the outline, the dotted outline and the lights
 * that travel it while working. `z` is pixels per art unit, which thins the scatter at small sizes.
 */
function paintBird(
  ctx: CanvasRenderingContext2D,
  pose: BirdPose,
  ink: readonly number[],
  z: number,
  clock: number,
  figure: readonly FoldPoint[] | null,
): void {
  const sw = pose.wing;
  const { cygnus, ruffle, preen, salute, gape } = pose.motion;
  const puff = clamp(pose.cues?.cinch ?? 0);
  const fold = Math.max(pose.trick.fold, cygnus);
  // The mesh and outline give way first; the beads stay until they have reached the figure's points.
  const dissolve = 1 - smooth(0.02, 0.84, fold);
  const t = pose.time;
  const compact = z < 0.46;
  // The clipped mesh, its edge fans and every bead must follow the same deformation.
  const turn = -2.55 * preen;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const rim = (x: number, y: number, j: number): Pt => {
    if (puff > 0) {
      const a = (j / SHELL.length) * Math.PI * 2 - 2.64;
      const radius = 73 + 3 * Math.sin(16 * a + t * 3) + 2 * Math.sin(25 * a);
      x = mixN(x, 512 + radius * Math.cos(a), puff);
      y = mixN(y, 233 + radius * Math.sin(a), puff);
    }
    if (preen > 0 && x < 424) {
      // Pivot the point towards the crescent; keep its base joined to the breast.
      const u = smooth(0, 26, 424 - x);
      const dx = (x - 420) * (1 - 0.32 * preen);
      const dy = (y - 206) * (1 - 0.32 * preen);
      x = mixN(x, 420 + cos * dx - sin * dy, u);
      y = mixN(y, 206 + sin * dx + cos * dy, u);
    }
    if (ruffle > 0) {
      x += ruffle * 8 * Math.sin(j * 0.16 + t * 9);
      y += ruffle * 7 * Math.cos(j * 0.12 + t * 7);
    }
    return [x, y];
  };
  const crescent = (x: number, y: number): Pt => {
    const [a, b] = wingPoint(x, y, sw);
    if (puff > 0)
      return [mixN(a, 512 + (a - 558) * 0.46, puff), mixN(b, 253 + (b - 288) * 0.46, puff)];
    if (salute > 0)
      return [
        mixN(a, 504 + (x - 558) * 0.55 + (y - 288) * 0.47, salute),
        mixN(b, 174 + (x - 558) * 0.58 - (y - 288) * 0.47, salute),
      ];
    return [a + (a - 558) * 0.21 * gape, b];
  };
  const changed = puff > 0 || ruffle > 0 || preen > 0;
  const ring: Pt[][] = [
    changed ? SHELL.map(([x, y], j) => rim(x, y, j)) : SHELL,
    sw || puff || salute || gape ? HOLE.map(([x, y]) => crescent(x, y)) : HOLE,
  ];
  const l = STARS.map(
    ([x, y], i): Pt => [
      x + (Math.sin(t * 0.84 + i * 3) - Math.sin(i * 3)) * 2.5,
      y +
        (Math.cos(t * 0.73 + i * 3) - Math.cos(i * 3)) * 2.8 -
        sw * clamp((y - 162) / 72) * clamp((259 - y) / 23) * 17 * clamp((x - 459) / 165),
    ],
  );
  const width = Math.max(0.56, 0.33 / z);
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const mask = polygon(ring[1] as Pt[], polygon(ring[0] as Pt[]));
  ctx.clip(mask, "evenodd");
  const flick = pose.flick;
  const hotInk = (g: number): { ink: number[]; boost: number } => {
    if (flick <= 0) return { ink: [...ink], boost: 1 };
    const w = flick * filamentWaver(g, clock * 1000);
    return { ink: mixRgb(ink, [255, 244, 216], Math.min(1, w * 0.7)), boost: 1 + 0.9 * w };
  };
  const meshes = [0, 1, 2].map(() => new Path2D());
  for (const [n, [i, j]] of THREADS.entries()) {
    const a = l[i] as Pt;
    const b = l[j] as Pt;
    const m = meshes[n % 3] as Path2D;
    m.moveTo(a[0], a[1]);
    m.lineTo(b[0], b[1]);
  }
  ctx.lineWidth = width;
  for (const [g, m] of meshes.entries()) {
    const h = hotInk(g);
    ctx.strokeStyle = rgb(h.ink, Math.min(1, 0.235 * h.boost) * dissolve);
    ctx.stroke(m);
  }
  if (z > 0.27) {
    const fan = new Path2D();
    for (const [i, n, j, b] of FACETS) {
      const P = ring[n] as Pt[];
      const p = l[i] as Pt;
      for (let m = -b; m <= b; m += compact ? 5 : 2) {
        const q = P[(j + m + P.length) % P.length] as Pt;
        if (dist(p, q) < 24) {
          fan.moveTo(p[0], p[1]);
          fan.lineTo(q[0], q[1]);
        }
      }
    }
    ctx.strokeStyle = rgb(ink, 0.116 * dissolve);
    ctx.lineWidth = width * 0.87;
    ctx.stroke(fan);
  }
  const byLight = [0, 1, 2, 3].map(() => new Path2D());
  for (const [i, p] of l.entries()) {
    const r = (STARS[i] as readonly number[])[2] as number;
    if (compact && i % 2) continue;
    const j = clamp(Math.floor((r - 0.4) * 3.9), 0, 3);
    dot(byLight[j] as Path2D, p[0], p[1], Math.max(r * 0.95, 0.57 / z));
  }
  byLight.forEach((d, i) => {
    ctx.fillStyle = rgb(ink, (0.5 + 0.18 * i) * dissolve);
    ctx.fill(d);
  });
  ctx.restore();
  ctx.strokeStyle = rgb(ink, (0.4 + 0.23 * clamp((0.9 - z) * 2)) * dissolve);
  ctx.lineWidth = Math.max(0.68, 0.46 / z);
  ctx.stroke(mask);

  const bands = [0, 1, 2, 3, 4, 5].map(() => new Path2D());
  const skip = z < 0.24 ? 5 : z < 0.39 ? 3 : z < 0.68 ? 2 : 1;
  for (const [n, group] of BEADS.entries()) {
    for (let i = 0; i < group.length; i += skip) {
      const bead = group[i] as Bead;
      let x = bead[0];
      let y = bead[1];
      if (n) [x, y] = crescent(x, y);
      else if (changed) [x, y] = rim(x, y, bead[4]);
      const b = bead[4] * 0.895 + i;
      x += (Math.sin(b + t * 1.5) - Math.sin(b)) * 0.61;
      y += (Math.cos(b + t * 2) - Math.cos(b)) * 0.69;
      if (figure) {
        const to = figure[bead[5]] as FoldPoint;
        const from = FOLD_PILOTS[bead[5]] as Pt;
        const u = smooth(0, 0.91, fold);
        // The sine turns each cluster as it travels, so the outline streams rather than slides.
        const swirl = Math.sin(Math.PI * u);
        const gx = mixN(x, to[0], u) + swirl * (y - from[1]) * 0.27;
        y = mixN(y, to[1], u) - swirl * (gx - from[0]) * 0.23;
        x = gx;
      }
      dot(
        bands[bead[3]] as Path2D,
        x,
        y,
        Math.max(0.48 / z, bead[2]) * (0.9 + 0.1 * Math.cos(t * 2 + b)),
      );
    }
  }
  bands.forEach((d, i) => {
    const h = hotInk(3 + i);
    ctx.fillStyle = rgb(
      h.ink,
      Math.min(1, (0.49 + 0.094 * i) * (1 + 0.12 * pose.lit) * h.boost) *
        (1 - smooth(0.38, 0.93, fold)),
    );
    ctx.fill(d);
  });

  if (pose.work > 0.01 && fold < 0.01) {
    for (let i = 0; i < 7; i++) {
      const j = Math.floor(((((i / 7 + clock * 0.18) % 1) + 1) % 1) * SHELL.length);
      const [x, y] = SHELL[j] as Pt;
      haze(ctx, x, y, 27, ink, 0.5 * pose.work);
      glint(ctx, x, y, 5, mixRgb(ink, [255, 244, 216], 0.55), pose.work);
    }
  }
}

/**
 * The wake: separate flecks and small curved wisps drifting away to the left. Drawn in art units
 * under the body. `edge` is the left edge of the canvas in art units, where the wake fades out.
 */
function paintWake(
  ctx: CanvasRenderingContext2D,
  t: number,
  ink: readonly number[],
  z: number,
  edge: number,
  strength: number,
): void {
  if (strength <= 0.003) return;
  const paths = [0, 1, 2, 3].map(() => new Path2D());
  for (const [x, y, b, r, n, g, u] of CLOUD) {
    if (z < 0.4 && u > 0.58) continue;
    const v = 1 - (Math.cos(b) - Math.cos(b + t * 0.8)) * 0.2;
    const dx = -(9 + u * 19) * t;
    let X = x + dx;
    const Y = y + (Math.sin(t * 1.6 + b) - Math.sin(b)) * (2 + u * 8);
    // Drifting motes re-enter from the right of the run, as the picture's own wake does.
    if (X < -70) X += 550 * Math.ceil((-70 - X) / 550);
    let f = x > 500 ? 1 : clamp((480 - X) / 58) * clamp((X + 69) / 50);
    f *= smooth(edge, edge + 96, X);
    if (f <= 0) continue;
    const theta = b * 0.38 - 1.4 + Math.sin(t * 0.71 + b) * 0.35;
    for (let m = 0; m < n; m++) {
      const offset = m - (n - 1) * 0.5;
      const p = offset * (1.4 + 0.73 * (1 - u));
      const q = (0.1 + 0.32 * u) * offset * offset;
      dot(
        paths[g] as Path2D,
        X + Math.sin(theta) * p - Math.cos(theta) * q,
        Y + Math.cos(theta) * p + Math.sin(theta) * q,
        r * (n > 1 ? 0.92 : 1) * v * f * Math.max(1, 0.38 / z),
      );
    }
  }
  paths.forEach((d, i) => {
    ctx.fillStyle = rgb(ink, ([0.53, 0.61, 0.72, 0.82][i] as number) * strength);
    ctx.fill(d);
  });
}

/** The art's frame for a canvas of `size` px: pixels per art unit. */
export function birdScale(size: number): number {
  return (size / GLASSWING.stageUnits) * GLASSWING_UNIT;
}

/** Where a bird that is neither folded nor flocking stands: px from its perch, its turn and its px per art unit. */
export type BirdPlace = { x: number; y: number; theta: number; z: number };

export function birdPlace(pose: BirdPose, size: number): BirdPlace {
  const z = birdScale(size);
  return {
    x: pose.motion.x * z,
    y: pose.ty * z,
    theta: pose.theta,
    z: z * pose.trick.scale * pose.motion.scale,
  };
}

/**
 * Paint the whole first mate: wake, warm light behind, then the bird, centered on (cx, cy).
 * `alpha` is how much of the bird shows (below 1 the tesseract behind it shows through).
 */
export function paintGlasswing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  pose: BirdPose,
  colors: BirdColors,
  heat: number,
  alpha: number,
  clock: number,
): void {
  if (alpha <= 0.003) return;
  const z = birdScale(size);
  const ink = birdInk(colors, heat);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(cx, cy);
  ctx.scale(z, z);
  ctx.translate(-GLASSWING.center[0], -GLASSWING.center[1]);
  const { travel, phase, star } = pose.trick;
  const { cygnus, hide, flock, flight } = pose.motion;
  const fold = Math.max(pose.trick.fold, cygnus);
  const scale = pose.trick.scale * pose.motion.scale;
  const puff = clamp(pose.cues?.cinch ?? 0);
  const egg = pose.cues?.egg ?? 0;
  const accent = mixRgb(colors.accent, colors.warm, clamp(heat));
  const play = pose.play;
  paintWake(
    ctx,
    pose.time,
    ink,
    z,
    GLASSWING.center[0] - cx / z,
    (1 - fold) * (1 - travel) * (1 - flight) * (1 - puff) * (1 - egg) * (1 - hide) * (1 - flock),
  );
  if (egg > 0.001 && pose.cues) {
    ctx.globalAlpha = alpha * egg;
    paintEgg(ctx, pose.cues, ink, colors.accent);
  }
  ctx.globalAlpha = alpha * (1 - egg) * (1 - hide);
  if (flock > 0 && pose.moment) paintFlock(ctx, pose.moment.p, flock, ink, accent);
  let at: Pt = GLASSWING.center;
  if (play?.variant === "ribbon") {
    paintRibbon(ctx, play, phase, ink, colors.light, z);
    at = ribbonBird(travel, phase);
  }
  // Hold the figure steady where its moving lights and riders meet it.
  const still = (1 - fold) * (1 - flock) * (1 - puff);
  ctx.translate(at[0] + pose.motion.x, at[1] + pose.ty * still);
  ctx.rotate(pose.theta * still);
  ctx.scale(scale, scale * mixN(1, pose.sy, still));
  ctx.translate(-GLASSWING.center[0], -GLASSWING.center[1]);
  const paper = play?.variant === "fold" && fold > 0 ? paperBird(play.t) : null;
  if (fold < 0.999) {
    // Heat can stay on while listening, without replacing the independent breath.
    const glow = 0.1 * pose.work + 0.08 * pose.lit + 0.05 * heat;
    haze(ctx, 546, 211, 247, colors.light ? colors.warm : ink, glow * still);
    paintBird(ctx, pose, ink, z * scale, clock, cygnus > 0 ? SWAN : paper);
  }
  if (paper) paintPaperBird(ctx, paper, fold, accent, z);
  if (cygnus > 0) paintSwan(ctx, cygnus, accent, colors.light);
  if (pose.moment || pose.cues) paintMoment(ctx, pose.moment, pose.cues, ink, accent);
  if (play?.variant === "catchstar") paintFallingStar(ctx, play, star, colors.light);
  ctx.restore();
}

/** The cloud and the crew share a perch on the measured outline or its moving crescent. */
export function flockPoint(u: number, wing: boolean, p: number): Pt {
  const border = wing ? HOLE : SHELL;
  const point = border[Math.floor(u * border.length)] as Pt;
  const [x, y] = wing ? wingPoint(...point, flockWing(p)) : point;
  return [(x - 512) * FLOCK_SCALE, (y - 233) * FLOCK_SCALE];
}

function paintFlock(
  ctx: CanvasRenderingContext2D,
  p: number,
  k: number,
  ink: readonly number[],
  accent: readonly number[],
) {
  const motes = [new Path2D(), new Path2D()];
  for (let i = 0; i < 320; i++) {
    const [x, y] = flockPoint((i * 0.618034) % 1, i % 4 === 0, p);
    const q = smooth(0.06, 0.94, k + ((i % 7) - 3) * 0.055);
    const a = 2.4 * i + 3 * q;
    const r = (1 - q) * (330 + 72 * Math.cos(8 * i));
    const dx = Math.cos(a) * r + 8 * Math.sin(i * 42 + p * 14);
    const dy = Math.sin(a) * r + 9 * Math.sin(i * 13 + p * 16);
    dot(motes[i % 3 === 0 ? 1 : 0] as Path2D, 512 + x * q + dx, 233 + y * q + dy, 1.8 + (i % 4));
  }
  motes.forEach((path, i) => {
    ctx.fillStyle = rgb(i ? accent : ink, k * 0.82);
    ctx.fill(path);
  });
}
