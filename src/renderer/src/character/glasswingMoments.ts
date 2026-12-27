import { isReplyEmote, type ReplyEmote } from "@shared/emotes";
import { CRYSTAL_ANSWER_MS, climbingBand } from "./crystal";
import { clamp01, TAU } from "./face";
import {
  type BirdTrick,
  bell,
  type CubePoint,
  dot,
  foldVertices,
  glint,
  haze,
  isBirdTrick,
  type Pt,
  rgb,
  smooth,
  span,
} from "./glasswingTricks";
import type { MachineSnapshot } from "./machine";
import { drawReplyGarnish, nodBeat, saluteSnap, saluteWind } from "./replies";
import { drawFeather, SN_SCHEDULE } from "./supernova";

// Only the desktop-only tricks belong in isBirdTrick: the phone generator filters by it.
type Moment =
  | BirdTrick
  | ReplyEmote
  | "celebrate"
  | "ponder"
  | "confused"
  | "roll"
  | "yawn"
  | "orbit"
  | "supernova";
export type BirdPlay = { variant: Moment; p: number; k: number };
export type BirdCues = {
  send: number;
  direction: { dx: number; dy: number };
  strength: number;
  receive: number;
  egg: number;
  eggAge: number;
  answerMs: number;
  cinch: number;
};

export function birdMoment({ state, variant }: MachineSnapshot): Moment | null {
  if (state === "fidget") {
    return isBirdTrick(variant) ||
      variant === "roll" ||
      variant === "yawn" ||
      variant === "orbit" ||
      variant === "supernova"
      ? variant
      : null;
  }
  return isReplyEmote(state) || state === "celebrate" || state === "ponder" || state === "confused"
    ? state
    : null;
}

export const FLOCK_SCALE = 1.66;
/** A single wingbeat, shared by the motes and the riders on the outline. */
export const flockWing = (p: number) => 4 * bell(0.4, 0.64, p);
export const flockGather = (p: number) => span(0.04, 0.39, 0.66, 0.98, p);

/** Offsets in the measured art's coordinates. The raised tip faces left. */
export function momentPose(play: BirdPlay | null, cues?: BirdCues) {
  let x = 0;
  let y = 0;
  let theta = 0;
  let scale = 1;
  let stretch = 1;
  let wing = 0;
  let salute = 0;
  let gape = 0;
  let preen = 0;
  let ruffle = 0;
  let hide = 0;
  let flock = 0;
  let cygnus = 0;
  let flight = 0;
  const { p, k, variant } = play ?? { p: 0, k: 0 };
  const hold = k * span(0, 0.18, 0.8, 1, p);
  switch (variant) {
    case "celebrate":
    case "orbit": {
      const loop = variant === "celebrate";
      flight = k * span(0, 0.18, 0.78, 1, p);
      const a = TAU * smooth(0.08, 0.86, p);
      x = -(loop ? 146 : 248) * Math.sin(a) * flight;
      y = (loop ? -116 * (1 - Math.cos(a)) : 119 * Math.cos(a)) * flight;
      scale -= flight * (loop ? 0.43 : 0.46 - 0.12 * Math.cos(a));
      theta = loop ? shortestTurn(a) * k : -0.46 * Math.sin(a) * flight;
      wing = flight * (1.1 + Math.sin(p * TAU * 5));
      break;
    }
    case "ponder":
      theta = 0.28 * hold;
      wing = 2.1 * hold;
      y = -14 * hold;
      break;
    case "confused":
      ruffle = hold;
      theta = 0.19 * Math.sin(p * TAU * 5) * bell(0.04, 0.7, p) * k;
      wing = hold * (1 + Math.sin(p * TAU * 7));
      break;
    case "nod": {
      const beat = nodBeat(p) * k;
      theta = -0.27 * beat;
      y = 28 * beat;
      stretch -= 0.08 * beat;
      break;
    }
    case "salute":
      salute = k * saluteSnap(p) * (1 - smooth(0.71, 0.96, p));
      theta = 0.14 * salute - 0.16 * saluteWind(p) * k;
      y = -20 * salute;
      break;
    case "tick":
      theta = -0.17 * k * bell(0.02, 0.42, p);
      y = 17 * k * bell(0.4, 0.62, p);
      break;
    case "tuck":
      wing = 2.8 * k * bell(0.18, 0.75, p);
      theta = 0.14 * hold * Math.cos(p * Math.PI);
      break;
    case "aww":
      theta = (-0.14 + 0.12 * Math.sin(2 * TAU * p)) * hold;
      x = 22 * Math.sin(2 * TAU * p) * hold;
      scale -= 0.09 * hold;
      break;
    case "roll":
      theta = -shortestTurn(TAU * smooth(0.1, 0.81, p)) * k;
      y = -84 * k * bell(0.04, 0.88, p);
      stretch -= 0.12 * k * bell(0.78, 0.97, p);
      break;
    case "yawn":
      gape = k * bell(0.06, 0.77, p);
      wing = 3.4 * gape;
      stretch += 0.14 * gape;
      theta = 0.26 * gape + 0.07 * Math.sin(p * TAU * 12) * k * bell(0.72, 0.97, p);
      break;
    case "preen":
      preen = hold * (0.91 + 0.09 * Math.cos(p * TAU * 5));
      theta = -0.31 * preen;
      wing = hold * (2.1 + Math.sin(p * TAU * 8));
      break;
    case "cygnus":
      cygnus = k * span(0.05, 0.42, 0.73, 0.98, p);
      break;
    case "murmuration":
      flock = k * flockGather(p);
      wing = flock * flockWing(p);
      scale += (FLOCK_SCALE - 1) * flock;
      break;
    case "supernova": {
      const { bounceAt, returnAt, returnFor } = SN_SCHEDULE;
      const puff = k * span(0, bounceAt, bounceAt, bounceAt + 0.05, p);
      scale += 0.23 * puff;
      ruffle = puff;
      hide = k * span(bounceAt - 0.02, bounceAt + 0.035, returnAt, returnAt + returnFor, p);
      wing = 2 * k * bell(returnAt, 1, p);
      break;
    }
  }
  if (cues) {
    const fling = bell(0.03, 0.54, cues.send) * cues.strength;
    const catchLight = bell(0.1, 0.88, cues.receive);
    wing += 3 * fling + catchLight;
    theta += 0.13 * fling * cues.direction.dx - 0.16 * catchLight;
    y += 14 * catchLight;
    scale += Math.max(0, -cues.cinch);
  }
  return {
    x,
    y,
    theta,
    scale,
    stretch,
    wing,
    salute,
    gape,
    preen,
    ruffle,
    hide,
    flock,
    cygnus,
    flight,
  };
}

// If listening cuts a loop short, take the shorter arc back to the perch.
const shortestTurn = (a: number) => (a > Math.PI ? a - TAU : a);

// The Swan in degrees about RA 20h06m, Dec +40. Deneb takes the pointed tail's
// cluster and the raised tip splits into the gold and blue of Albireo.
const chart: Pt[] = [
  [-3.1, -0.26],
  [1.86, 4.92],
  [6.76, 12.04],
  [4.02, -5.13],
  [6.95, -11.73],
  [9.36, -13.37],
  [-7.7, 6.03],
  [-12.83, 9.77],
];
export const SWAN: CubePoint[] = Array.from({ length: 16 }, (_, i) => {
  const [x, y] =
    chart[i] ?? (i === 11 ? [-6.7, -5.28] : [Math.sin(i * 7.3) * 12, Math.cos(i * 3.1) * 12]);
  return [
    512 + (x + 1.7) * 25,
    233 + (y + 0.67) * 25,
    i === 11 || i === 2 ? 1 : i < 8 ? 0.78 : 0.32,
  ];
});
const joins = [
  [11, 0],
  [0, 1],
  [1, 2],
  [0, 3],
  [3, 4],
  [4, 5],
  [0, 6],
  [6, 7],
] as const;

export function paintSwan(
  ctx: CanvasRenderingContext2D,
  amount: number,
  ink: readonly number[],
  light: boolean,
) {
  const stars = foldVertices(SWAN, amount);
  const trace = smooth(0.78, 1, amount);
  ctx.lineWidth = 3;
  ctx.strokeStyle = rgb(ink, 0.64 * trace);
  ctx.beginPath();
  for (const [a, b] of joins) {
    const [x, y] = stars[a] as CubePoint;
    const [u, v] = stars[b] as CubePoint;
    ctx.moveTo(x, y);
    ctx.lineTo(x + (u - x) * trace, y + (v - y) * trace);
  }
  ctx.stroke();
  for (const [i, [x, y, d]] of stars.entries()) {
    const r = 3 + 7 * d;
    const alpha = smooth(0.2, 0.85, amount);
    const split = i === 2 ? trace : 0;
    const c = i === 2 ? (light ? [180, 91, 16] : [255, 208, 122]) : ink;
    haze(ctx, x, y, r * 4, c, 0.48 * alpha);
    const path = new Path2D();
    dot(path, x - 9 * split, y, r * 0.88);
    ctx.fillStyle = rgb(c, alpha);
    ctx.fill(path);
    if (split > 0)
      glint(ctx, x + 13 * split, y, 16, light ? [37, 98, 184] : [143, 196, 255], split);
    if (i === 11) glint(ctx, x, y, 23, ink, alpha);
  }
}

/** Egg halves share a jagged seam, so no gap shows until the light cracks it. */
export function paintEgg(
  ctx: CanvasRenderingContext2D,
  cues: BirdCues,
  ink: readonly number[],
  accent: readonly number[],
) {
  const hatch = clamp01(cues.answerMs / CRYSTAL_ANSWER_MS);
  const open = smooth(0.24, 0.88, hatch);
  const seam = new Path2D();
  seam.moveTo(-115, 0);
  for (let i = 1; i <= 8; i++) seam.lineTo((i - 4) * 28.75, i === 8 ? 0 : i % 2 ? 16 : -16);
  ctx.save();
  ctx.translate(512, 233);
  const band = 151 - 302 * climbingBand(cues.eggAge);
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(0, side * open * 156);
    ctx.rotate(side * open * 0.34);
    const shell = new Path2D();
    shell.moveTo(-115, 0);
    const shoulder = side < 0 ? 53 : 110;
    const cap = side < 0 ? 67 : 88;
    shell.bezierCurveTo(-115, side * shoulder, -cap, side * 151, 0, side * 151);
    shell.bezierCurveTo(cap, side * 151, 115, side * shoulder, 115, 0);
    const half = new Path2D(shell);
    const speckles = new Path2D();
    for (let i = 7; i >= 0; i--) {
      const x = (i - 4) * 28.75;
      const y = i === 0 ? 0 : i % 2 ? 16 : -16;
      half.lineTo(x, y);
    }
    half.closePath();
    ctx.lineWidth = 3;
    ctx.strokeStyle = rgb(ink, 0.95);
    ctx.stroke(shell);
    ctx.strokeStyle = rgb(ink, smooth(0, 0.24, hatch));
    ctx.stroke(seam);
    ctx.clip(half);
    haze(ctx, 0, 0, 190, accent, 0.55);
    const glow = ctx.createLinearGradient(0, band - 45, 0, band + 45);
    glow.addColorStop(0, rgb(ink, 0));
    glow.addColorStop(0.5, rgb(ink, 0.68));
    glow.addColorStop(1, rgb(ink, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(-120, band - 45, 240, 90);
    for (let j = 0; j < 52; j++)
      dot(speckles, 106 * Math.sin(13 * j), 138 * Math.cos(21 * j), 1.1 + (j % 3));
    ctx.fillStyle = rgb(ink, 0.68);
    ctx.fill(speckles);
    ctx.restore();
  }
  glint(ctx, 0, 0, 88, ink, bell(0.12, 0.65, hatch));
  ctx.restore();
}

export function paintMoment(
  ctx: CanvasRenderingContext2D,
  play: BirdPlay | null,
  cues: BirdCues | undefined,
  ink: readonly number[],
  accent: readonly number[],
) {
  ctx.save();
  ctx.lineCap = "round";
  if (cues) {
    const q = smooth(0.05, 0.29, cues.send);
    const a = bell(0, 0.4, cues.send) * cues.strength;
    // Hand off at the centre, where the orbit starts its spark and ends each report.
    glint(ctx, 558 - 46 * q, 288 - 55 * q - 88 * Math.sin(Math.PI * q), 30, accent, a);
    const r = smooth(0, 0.47, cues.receive);
    glint(
      ctx,
      512 - 229 * r,
      233 - 111 * r - 55 * Math.sin(Math.PI * r),
      32,
      ink,
      span(0, 0.12, 0.55, 0.96, cues.receive),
    );
  }
  if (play) {
    const { variant, p, k } = play;
    ctx.globalAlpha *= k;
    if (isReplyEmote(variant)) {
      ctx.translate(512, 233);
      drawReplyGarnish(ctx, variant, p, accent);
    } else if (variant === "ponder") {
      for (let i = 0; i < 3; i++) {
        const a = span(0.13 + 0.14 * i, 0.24 + 0.14 * i, 0.82, 0.98, p);
        const x = 228 - 33 * i,
          y = 88 - 47 * i;
        haze(ctx, x, y, 40, accent, 0.38 * a);
        ctx.fillStyle = rgb(ink, a);
        ctx.beginPath();
        ctx.arc(x, y, (6 + 3 * i) * a, 0, TAU);
        ctx.fill();
      }
    } else if (variant === "confused") {
      const q = clamp01((p - 0.22) / 0.76);
      ctx.strokeStyle = rgb(ink, span(0, 0.1, 0.8, 1, q));
      ctx.lineWidth = 2.8;
      drawFeather(
        ctx,
        640 + 185 * smooth(0, 0.46, q) + 42 * Math.sin(TAU * q * 2),
        120 + 394 * q - 134 * Math.sin(Math.PI * q),
        0.7 + Math.sin(q * TAU * 2),
        52,
      );
    } else if (variant === "yawn") {
      const gape = bell(0.06, 0.77, p);
      ctx.strokeStyle = rgb(ink, gape);
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(410, 225);
      ctx.lineTo(298, 135 + 119 * gape);
      ctx.lineTo(422, 247);
      ctx.stroke();
    } else if (variant === "preen") {
      for (let i = 0; i < 9; i++) {
        const q = (p * 2.3 + i / 9) % 1;
        glint(
          ctx,
          448 + Math.sin(i * 3.8) * 86 * q,
          202 - 242 * q,
          9 + (i % 4),
          ink,
          bell(0, 1, q) * span(0.12, 0.28, 0.76, 0.95, p),
        );
      }
    }
  }
  ctx.restore();
}
