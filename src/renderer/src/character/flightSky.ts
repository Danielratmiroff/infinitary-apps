// What a Flight show draws around the bird, on the crew's far canvas (./crew/crewCanvas), so it
// reaches past the first mate's own square and lies behind the crew and the body. The figures keep
// their own star data, timing and math (./constellations, ./saturn, ./galaxy, ./algol, ./blackhole,
// ./warp, ./meteors); sixteen lights leave the bird's outline for them and come home to it.

import { ALGOL, algolAlignment, algolEye, algolPhase } from "./algol";
import {
  type BhPt,
  bhEnvelope,
  drawBlackholeOver,
  drawBlackholeUnder,
  placeBlackholeVertices,
} from "./blackhole";
import {
  BIG_DIPPER,
  type Constellation,
  drawConstellationOver,
  ORION,
  placeConstellationVertices,
} from "./constellations";
import { TAU } from "./face";
import { drawGalaxyUnder, placeGalaxyVertices } from "./galaxy";
import { type BirdPlace, GLASSWING, SHELL } from "./glasswing";
import { type ChartShow, type FlightShow, flightPhase, isFlight, LIGHTS } from "./glasswingFlight";
import type { BirdPlay } from "./glasswingMoments";
import { dot, FOLD_PILOTS, haze, type Pt, rgb, smooth, span } from "./glasswingTricks";
import { isMeteor, STORM_DIR, stormLanding } from "./meteors";
import { drawSaturnOver, drawSaturnUnder, placeSaturnVertices } from "./saturn";
import {
  Motes,
  type Rgb,
  type SkyColors,
  type SkyDots,
  type SkyPt,
  scatter,
  skyEnvelope,
} from "./sky";
import {
  drawWarpSphere,
  isWarp,
  placeSphereVertices,
  stripeAt,
  warpEnvelope,
  warpTravel,
} from "./warp";

/** One frame of a Flight show: the bird as it was drawn, held where an interruption stopped it. */
export type FlightFrame = {
  show: FlightShow;
  p: number;
  k: number;
  /** Stage time, s. */
  t: number;
  size: number;
  heat: number;
  ink: Rgb;
  at: BirdPlace;
};

// The first mate steps before the crew's canvases, so they read the pose of this same frame.
export const crewFlight: { current: FlightFrame | null } = { current: null };

export function flightFrame(
  play: BirdPlay | null,
  frame: Omit<FlightFrame, "show" | "p" | "k">,
): FlightFrame | null {
  return play && isFlight(play.variant)
    ? { ...frame, show: play.variant, p: play.p, k: play.k }
    : null;
}

/** An art point where the bird stands this frame, px from the first mate's center. */
export function onBird([x, y]: Pt, at: BirdPlace): Pt {
  const dx = (x - GLASSWING.center[0]) * at.z;
  const dy = (y - GLASSWING.center[1]) * at.z;
  const cos = Math.cos(at.theta);
  const sin = Math.sin(at.theta);
  return [at.x + dx * cos - dy * sin, at.y + dx * sin + dy * cos];
}

/** Where the storm's sixteen lights land: x, y pairs, px from the first mate's center. */
export function writeStormHome(at: BirdPlace, home: Float64Array): void {
  FOLD_PILOTS.forEach((pilot, i) => {
    [home[2 * i], home[2 * i + 1]] = onBird(pilot, at);
  });
}

/** The figure's middle off the first mate's, and its radius, in the 300-unit stage's units. */
type Subject = { x: number; y: number; r: number };
const SUBJECTS: Record<ChartShow, Subject> = {
  // A constellation adds its own offset, for the phones; x and y take it back out.
  orion: { x: -122 - 0.4 * 70, y: -0.24 * 70, r: 70 },
  dipper: { x: -116, y: -0.45 * 63, r: 63 },
  saturn: { x: -124, y: 4, r: 75 },
  galaxy: { x: -118, y: 0, r: 84 },
  algol: { x: -112, y: 0, r: 76 },
  blackhole: { x: -122, y: 13, r: 78 },
};
/** Algol's orbit leans so the pair's line points at the bird. */
const PAIR_LEAN = -0.32;

const SATURN_LIGHTS = {
  belt: LIGHTS.order.slice(0, 4),
  inner: LIGHTS.order.slice(4, 10),
  outer: LIGHTS.order.slice(10),
};
/** The light the bird's stream runs to: Alnilam in the belt, the bowl's Dubhe, or an early arm star. */
const STREAM_TO: Partial<Record<FlightShow, number>> = { orion: 3, dipper: 0, algol: 5 };

const WAKE_MOTES = 206;
const SPARKS = 137;

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp = (n: number): number => Math.max(0, Math.min(1, n));
const fract = (n: number): number => n - Math.floor(n);
const isLight = (c: SkyColors): boolean => c.bg[0] + c.bg[1] + c.bg[2] > 380;

const freshDots = (): SkyDots => ({
  scale: new Float64Array(16).fill(1),
  fade: new Float64Array(16).fill(1),
  white: new Float64Array(16),
});

type Sky = {
  ctx: CanvasRenderingContext2D;
  f: FlightFrame;
  colors: SkyColors;
  /** Px per stage unit. */
  u: number;
  /** White-hot on a dark ground, deep ink on a light one. */
  core: Rgb;
};

/** A star of the figure: its glow, its body, a white core and, on the bright ones, two hairlines. */
function star(sky: Sky, x: number, y: number, r: number, alpha: number): void {
  if (alpha < 0.01) return;
  const { ctx, colors, core, u } = sky;
  const acc = colors.acc;
  haze(ctx, x, y, r * 6, acc, 0.3 * alpha);
  const body = new Path2D();
  dot(body, x, y, r);
  ctx.fillStyle = rgb(acc, 0.88 * alpha);
  ctx.fill(body);
  const heart = new Path2D();
  dot(heart, x, y, r * 0.54);
  ctx.fillStyle = rgb(core, alpha);
  ctx.fill(heart);
  if (r < 1.65 * u) return;
  ctx.lineWidth = 0.6 * u;
  ctx.strokeStyle = rgb(core, 0.6 * alpha);
  ctx.beginPath();
  ctx.moveTo(x - r * 3.2, y);
  ctx.lineTo(x + r * 3.2, y);
  ctx.moveTo(x, y - r * 4);
  ctx.lineTo(x, y + r * 4);
  ctx.stroke();
}

/** Draws the figure and returns the sixteen lights, px from the first mate's center. */
function chart(sky: Sky, show: ChartShow, lights: readonly Pt[]): Pt[] {
  const { ctx, f, colors, u } = sky;
  const at = SUBJECTS[show];
  const ox = at.x * u;
  const oy = at.y * u;
  const R = at.r * u;
  const { size, p: et, t: tSec } = f;
  const k = (show === "blackhole" ? bhEnvelope(et) : skyEnvelope(et)) * f.k;
  const pts = lights.map(([x, y]): SkyPt => [x - ox, y - oy, 1, 0]);
  const progress = new Float64Array(16);
  const dots = freshDots();
  let r = 1.7;
  let over: (() => void) | null = null;
  ctx.save();
  ctx.translate(ox, oy);
  const env = { ctx, k, c: 0, R, size, colors };
  if (show === "orion" || show === "dipper") {
    const con: Constellation = show === "orion" ? ORION : BIG_DIPPER;
    placeConstellationVertices(k, con, pts, 0, R, tSec, progress, dots);
    over = () => drawConstellationOver({ ...env, et, con });
    r = 2.4;
  } else if (show === "saturn") {
    placeSaturnVertices(k, SATURN_LIGHTS, pts, 0, R, tSec, progress, dots);
    drawSaturnUnder({ ...env, tSec });
    over = () => drawSaturnOver({ ...env, tSec });
  } else if (show === "galaxy") {
    placeGalaxyVertices(k, pts, 0, R, tSec, progress, dots);
    drawGalaxyUnder({ ...env, tSec });
  } else if (show === "blackhole") {
    placeBlackholeVertices(k, LIGHTS, pts as BhPt[], 0, R, tSec, progress);
    const bh = {
      ctx,
      bh: k,
      layout: LIGHTS,
      pts: pts as BhPt[],
      progress,
      c: 0,
      R,
      size,
      tSec,
      // The accent already carries the ember, so the disk adds none of its own.
      colors: { ...colors, heat: 0 },
    };
    drawBlackholeUnder(bh);
    over = () => drawBlackholeOver(bh);
  } else pair(sky, k, R, pts, progress);
  pts.forEach(([x, y], i) => {
    const lit = smooth(0, 0.35, progress[i] as number) * clamp(dots.fade[i] as number) * f.k;
    star(sky, x, y, r * u * (dots.scale[i] as number), lit * (show === "algol" ? 0.5 : 0.9));
  });
  over?.();
  ctx.restore();
  return pts.map(([x, y]): Pt => [x + ox, y + oy]);
}

/** Algol's two stars on their leaning orbit: the lights ring it, and the one behind dims at each eclipse. */
function pair(sky: Sky, k: number, R: number, pts: SkyPt[], progress: Float64Array): void {
  const { ctx, f, colors, u } = sky;
  const phase = algolPhase(f.p);
  const e = smooth(0, 1, k);
  const cos = Math.cos(PAIR_LEAN);
  const sin = Math.sin(PAIR_LEAN);
  const lean = (x: number, y: number): Pt => [x * cos - y * sin, x * sin + y * cos];
  // algolEye's orbit is `ALGOL.sep` of the radius it is given, so this one opens it to the whole of R.
  const wide = R / ALGOL.sep;
  ctx.lineWidth = 0.7 * u;
  for (let j = 0; j < 3; j++) {
    ctx.strokeStyle = rgb(colors.acc, (j ? 0.15 : 0.7) * e * colors.boost);
    ctx.beginPath();
    ctx.ellipse(0, 0, R, R * ALGOL.flatten + j * 3.6 * u, PAIR_LEAN, 0, TAU);
    ctx.stroke();
  }
  pts.forEach((p, i) => {
    const a = (i / 16) * TAU + phase;
    const [x, y] = lean(R * Math.cos(a), R * ALGOL.flatten * Math.sin(a));
    p[0] += (x - p[0]) * e;
    p[1] += (y - p[1]) * e;
    progress[i] = e * 0.45;
  });
  const trail = new Motes();
  const stars = [-1, 1].map((side) => ({
    side,
    ...algolEye(1, side, [0, 0], 0, wide, f.p),
  }));
  for (const s of stars.sort((a, b) => a.z - b.z)) {
    const [x, y] = lean(s.x, s.y + ALGOL.eyeRise * wide);
    haze(ctx, x, y, 34 * u, colors.acc, 0.5 * s.alpha * e);
    star(sky, x, y, (s.side > 0 ? 5.6 : 3.8) * u * s.depthMul, s.alpha * e);
    for (let j = 0; j < 40; j++) {
      const back = phase + (s.side < 0 ? Math.PI : 0) - fract(j / 40 + f.t * 0.24) * 0.9;
      const [tx, ty] = lean(R * Math.cos(back), R * ALGOL.flatten * Math.sin(back));
      trail.add(tx, ty, 0.9 * u, s.alpha * (1 - fract(j / 40 + f.t * 0.24)));
    }
  }
  trail.fill(ctx, sky.core, 0.9 * e);
}

/** Where the sixteen lights are in a warp or a meteor show, whose own backdrops are already painted. */
function company(sky: Sky, lights: readonly Pt[]): Pt[] {
  const { ctx, f, colors, u } = sky;
  const { show, p, k } = f;
  const R = f.size * 0.27;
  const phase = flightPhase(p);
  if (show === "sphere") {
    const pts = lights.map(([x, y]): SkyPt => [x, y, 1, 0]);
    ctx.save();
    ctx.globalAlpha = k;
    drawWarpSphere(ctx, p, 0, R, f.t, { bright: colors.acc, bg: colors.bg, boost: colors.boost });
    ctx.restore();
    placeSphereVertices(p, LIGHTS.rank, pts, 0, R, f.t, new Float64Array(16));
    return finish(
      sky,
      pts.map(([x, y]) => [x, y]),
      warpEnvelope(p) * k,
    );
  }
  if (isWarp(show)) {
    const e = warpEnvelope(p) * k;
    const tv = warpTravel(p);
    return finish(
      sky,
      lights.map(([x, y], i): Pt => {
        const a = (TAU * i) / 16 + phase;
        const ring = (83 + 13 * Math.sin(3 * a)) * u;
        const [tx, ty] =
          show === "tunnel"
            ? [ring * Math.cos(a), ring * Math.sin(a)]
            : stripeAt((382 * fract(i / 16 + p * 0.87) - 191) * u, tv, R);
        return [mix(x, tx, e), mix(y, ty, e)];
      }),
      e,
    );
  }
  // The meteors' dust lifts off up the storm's stream; the storm's own lights ride it home.
  return lights.map(([x, y], i): Pt => {
    const up =
      show === "storm" ? 166 * (1 - clamp(stormLanding(LIGHTS.rank[i] as number, p).dn)) : 74;
    return [x - STORM_DIR[0] * up * u, y - STORM_DIR[1] * up * u];
  });
}

function finish(sky: Sky, pts: Pt[], e: number): Pt[] {
  pts.forEach(([x, y], i) => {
    star(sky, x, y, (i % 4 ? 1.3 : 2.1) * sky.u, 0.9 * smooth(0, 0.4, e));
  });
  return pts;
}

/** The storm's lights stay lit on the outline a moment after each lands. */
function landed(sky: Sky, lights: readonly Pt[]): void {
  const { f, u } = sky;
  const go = (1 - smooth(0.84, 0.92, f.p)) * f.k;
  lights.forEach(([x, y], i) => {
    const { dn } = stormLanding(LIGHTS.rank[i] as number, f.p);
    if (dn >= 1) star(sky, x, y, 1.8 * u, go);
  });
}

/** The bird's own dust, from the outline to the lights and back. */
function sparks(sky: Sky, targets: readonly Pt[]): void {
  const { ctx, f, colors, u } = sky;
  const amount = span(0.03, 0.37, 0.66, 0.97, f.p) * f.k;
  if (amount <= 0) return;
  const cool = new Motes();
  const pale = new Motes();
  for (let i = 0; i < SPARKS; i++) {
    const to = targets[i % targets.length] as Pt;
    const q = clamp(amount * 1.4 - scatter(i) * 0.4);
    const from = onBird(SHELL[Math.floor(scatter(i + 312) * SHELL.length)] as Pt, f.at);
    const arch = Math.sin(q * Math.PI);
    const x = mix(from[0], to[0], q) - arch * (scatter(i + 211) - 0.5) * 53 * u;
    const y = mix(from[1], to[1], q) - arch * (29 + 56 * scatter(i + 374)) * u;
    (i % 4 ? cool : pale).add(
      x + q * (scatter(i + 123) - 0.5) * 12 * u,
      y + q * (scatter(i + 5) - 0.5) * 10 * u,
      (0.5 + 0.55 * scatter(i)) * u,
      0.16 + 0.62 * arch,
    );
  }
  const fade = smooth(0, 0.3, amount);
  cool.fill(ctx, colors.acc, fade);
  pale.fill(ctx, f.ink, fade);
}

/** The bright thread from the raised tip to one of the figure's lights. */
function stream(sky: Sky, to: Pt, amount: number): void {
  const { ctx, f, colors, u } = sky;
  const strength = 0.76 * amount;
  if (strength < 0.01) return;
  const [x0, y0] = onBird(SHELL[0] as Pt, f.at);
  const phase = flightPhase(f.p);
  const lift = (25 + 11 * Math.cos(phase)) * u;
  const line = new Path2D();
  const motes = new Motes();
  for (let i = 0; i < 94; i++) {
    const q = i / 93;
    const x = mix(x0, to[0], q);
    const y = mix(y0, to[1], q) - lift * Math.sin(Math.PI * q);
    line.lineTo(x, y);
    const pulse = (0.5 + 0.5 * Math.cos(q * 12 - f.t * 5)) ** 5;
    motes.add(
      x + (scatter(i + 219) - 0.5) * 6 * u,
      y + (scatter(i + 120) - 0.5) * 10 * u,
      (0.42 + 0.55 * pulse) * u,
      (0.27 + 0.68 * pulse) * (1 - q * 0.78),
    );
  }
  const ink = ctx.createLinearGradient(x0, y0, to[0], to[1]);
  ink.addColorStop(0, rgb(colors.acc, 0.26 * strength));
  ink.addColorStop(1, rgb(colors.acc, 0.06 * strength));
  ctx.lineWidth = 0.6 * u;
  ctx.strokeStyle = ink;
  ctx.stroke(line);
  motes.fill(ctx, colors.acc, strength);
  haze(ctx, x0, y0, 10 * u, colors.acc, 0.55 * strength);
}

/** The trail behind the raised tip, at the accepted full length: a body's width and an eighth. */
function wake(sky: Sky, strength: number): void {
  const { ctx, f, colors, u } = sky;
  if (strength < 0.01) return;
  const width = 458 * f.at.z;
  const cool = new Motes();
  const pale = new Motes();
  ctx.save();
  ctx.translate(f.at.x, f.at.y);
  ctx.rotate(f.at.theta);
  for (let i = 0; i < WAKE_MOTES; i++) {
    const q = fract(scatter(i) + f.p * (0.93 + scatter(i + 51) * 0.65));
    const j = scatter(i + 96);
    const x = -0.49 * width - (0.01 + 1.12 * q) * width + (0.3 - j) * q * 32 * u;
    const y =
      -0.21 * width +
      (47 * (1 - Math.cos(q * Math.PI * 1.16)) * 0.54 +
        (j - 0.48) * (8 + 43 * q) +
        Math.sin(i * 3 + f.p * 8 + q * 6) * q * 13) *
        u;
    (i % 3 ? pale : cool).add(x, y, (0.4 + j * 0.5) * u, (1 - q) * (0.36 + 0.62 * scatter(i + 23)));
  }
  cool.fill(ctx, colors.acc, strength);
  pale.fill(ctx, f.ink, strength);
  ctx.restore();
}

let outline: Path2D | null = null;

/** The sky behind the bird, so no streak or line runs through its open body. */
function clearBody(sky: Sky, amount: number): void {
  const { ctx, f } = sky;
  if (!outline) {
    outline = new Path2D();
    for (const [x, y] of SHELL) outline.lineTo(x, y);
    outline.closePath();
  }
  ctx.save();
  ctx.translate(f.at.x, f.at.y);
  ctx.rotate(f.at.theta);
  ctx.scale(f.at.z, f.at.z);
  ctx.translate(-GLASSWING.center[0], -GLASSWING.center[1]);
  ctx.globalCompositeOperation = "destination-out";
  ctx.fillStyle = `rgba(0,0,0,${0.85 * amount})`;
  ctx.fill(outline);
  ctx.restore();
}

/** Painted over a warp's or a meteor show's backdrop and under every crewmate, centered at (cx, cy). */
export function drawFlightSky(
  ctx: CanvasRenderingContext2D,
  f: FlightFrame,
  cx: number,
  cy: number,
  colors: SkyColors,
): void {
  const amount = span(0, 0.26, 0.74, 1, f.p) * f.k;
  if (amount <= 0.003) return;
  const sky: Sky = {
    ctx,
    f,
    colors,
    u: f.size / GLASSWING.stageUnits,
    core: isLight(colors) ? [22, 57, 88] : [244, 252, 255],
  };
  const lights = FOLD_PILOTS.map((pilot) => onBird(pilot, f.at));
  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const open = isWarp(f.show) || isMeteor(f.show);
  const targets = open ? company(sky, lights) : chart(sky, f.show as ChartShow, lights);
  if (!open) stream(sky, targets[STREAM_TO[f.show] ?? 1] as Pt, amount);
  sparks(sky, targets);
  if (open) clearBody(sky, amount);
  if (f.show === "storm") landed(sky, lights);
  const eclipse = f.show === "algol" ? 1 - ALGOL.dip * algolAlignment(algolPhase(f.p)) : 1;
  wake(sky, amount * (1 - 0.18 * amount) * eclipse);
  ctx.restore();
}
