// Only desktop tricks belong in this table: the phone generator omits them.
// The original three run in seconds; the others share the emotes' normalized
// clock in glasswingMoments so interruptions can freeze any of them mid-pose.

/** The tricks' lengths. Last in the pool stays the black hole's (./machine). */
export const BIRD_TRICK_MS = {
  fold: 4800,
  catchstar: 5400,
  ribbon: 6200,
  cygnus: 5400,
  murmuration: 6200,
  preen: 2300,
} as const;

export type BirdTrick = keyof typeof BIRD_TRICK_MS;

export const isBirdTrick = (name: string | null): name is BirdTrick =>
  name !== null && Object.hasOwn(BIRD_TRICK_MS, name);

/** A trick being played: seconds into it, and how much of it shows (an interrupted trick fades). */
export type TrickPlay = { variant: BirdTrick; t: number; k: number };

export type Pt = [number, number];

const clamp = (n: number, a = 0, b = 1): number => Math.max(a, Math.min(b, n));
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (a: number, b: number, t: number): number => {
  const x = clamp((t - a) / (b - a));
  return x * x * (3 - 2 * x);
};
export const bell = (a: number, b: number, t: number): number =>
  Math.sin(Math.PI * clamp((t - a) / (b - a))) ** 2;
export const span = (a: number, b: number, c: number, d: number, t: number): number =>
  smooth(a, b, t) * (1 - smooth(c, d, t));

/** What a trick adds to the bird's pose. All zero (and scale 1) is no trick. */
export type TrickPose = {
  /** 0 the bird, 1 the held paper bird. */
  fold: number;
  /** 0 perched at home, 1 out on the ribbon. */
  travel: number;
  /** How far round the ribbon's two loops, radians. */
  phase: number;
  /** The caught star's light. */
  star: number;
  scale: number;
  wing: number;
  ty: number;
  theta: number;
};

export const NO_TRICK: TrickPose = {
  fold: 0,
  travel: 0,
  phase: 0,
  star: 0,
  scale: 1,
  wing: 0,
  ty: 0,
  theta: 0,
};

/**
 * The trick's share of the pose at `play`. `wing` is the resting wing it starts from: the ribbon's
 * flex replaces that rather than adding to it.
 */
export function trickPose(play: TrickPlay | null, wing: number): TrickPose {
  if (!play) return NO_TRICK;
  const { t, k } = play;
  if (play.variant === "fold") return { ...NO_TRICK, fold: k * span(0.18, 1.76, 3.04, 4.62, t) };
  if (play.variant === "catchstar") {
    const look = span(0.08, 0.84, 1.87, 2.65, t);
    const bounce = bell(1.06, 1.79, t);
    const star = span(2, 2.45, 3.4, 4.33, t);
    return {
      ...NO_TRICK,
      star: k * star,
      theta: k * (0.1 * look - 0.08 * star),
      ty: k * -37 * bounce,
      wing: k * (1.02 * bounce + 0.42 * star),
    };
  }
  if (play.variant !== "ribbon") return NO_TRICK;
  // Eased into and out of the loops, so the bird neither jumps off the perch nor stops dead.
  const p = clamp((t - 0.36) / 4.43);
  const u = p < 0.12 ? (p * p) / 0.24 : p > 0.88 ? 0.88 - (1 - p) ** 2 / 0.24 : p - 0.06;
  const phase = (u / 0.88) * Math.PI * 2;
  const travel = k * span(0.18, 0.92, 5.04, 5.9, t);
  return {
    ...NO_TRICK,
    travel,
    phase,
    scale: 1 - 0.6 * travel,
    wing: travel * (0.48 + 0.85 * Math.sin(t * Math.PI * 2 * 1.65) - wing),
    theta: 0.23 * travel * Math.cos(phase * 2),
    ty: k * -34 * bell(4.7, 5.6, t),
  };
}

export const rgb = (c: readonly number[], a = 1): string =>
  `rgba(${Math.round(c[0] as number)},${Math.round(c[1] as number)},${Math.round(c[2] as number)},${clamp(a)})`;

export function dot(d: Path2D, x: number, y: number, r: number): void {
  d.moveTo(x + r, y);
  d.arc(x, y, r, 0, Math.PI * 2);
}

export function haze(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  c: readonly number[],
  a: number,
): void {
  if (a <= 0) return;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, rgb(c, a));
  g.addColorStop(1, rgb(c, 0));
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
}

/** An eight-pointed glint. */
export function glint(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  c: readonly number[],
  a: number,
): void {
  if (a <= 0) return;
  haze(ctx, x, y, r * 2.6, c, 0.63 * a);
  const d = new Path2D();
  for (let i = 0; i < 8; i++) {
    const b = (Math.PI * i) / 4;
    const l = i % 2 ? r * 0.23 : r;
    d.lineTo(x + Math.cos(b) * l, y + Math.sin(b) * l);
  }
  d.closePath();
  ctx.fillStyle = rgb(c, a);
  ctx.fill(d);
}

/** The body's center in the art. */
const CENTER: Pt = [512, 233];

/** Where each folded point stands among the outline's beads, so each gathers the beads nearest to it. */
export const FOLD_PILOTS: readonly Pt[] = [
  [326, 166],
  [421, 184],
  [283, 122],
  [384, 111],
  [425, 262],
  [488, 165],
  [515, 149],
  [510, 104],
  [491, 361],
  [637, 357],
  [707, 185],
  [741, 230],
  [568, 339],
  [675, 324],
  [645, 206],
  [597, 126],
];

/** A point the beads gather into: x, y in art units and its depth, 0 far to 1 near. */
export type FoldPoint = [x: number, y: number, depth: number];

/** The approved paper bird, px from its center where an art unit is 0.32 px: 0-10 its outline, 11-15 the wing. */
const PAPER: readonly Pt[] = [
  [-98, -49],
  [-55, -52],
  [-38, -15],
  [-12, -51],
  [32, -63],
  [70, -37],
  [98, -1],
  [61, 40],
  [19, 58],
  [-23, 38],
  [-40, 3],
  [-21, 1],
  [46, -5],
  [59, 16],
  [22, 40],
  [-8, 24],
];
const CREASES: readonly Pt[] = [
  [0, 1],
  [1, 2],
  [0, 10],
  [2, 10],
  [2, 3],
  [3, 4],
  [4, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  [8, 9],
  [9, 10],
  [11, 12],
  [12, 13],
  [13, 14],
  [14, 15],
  [15, 11],
  [10, 11],
  [2, 11],
  [3, 11],
  [3, 12],
  [4, 12],
  [5, 12],
  [6, 12],
  [6, 13],
  [7, 13],
  [7, 14],
  [8, 14],
  [9, 14],
  [9, 15],
  [10, 15],
  [0, 2],
];

/** The paper bird `t` seconds into the fold: it leans one way and back over the trick's length. */
export function paperBird(t: number): FoldPoint[] {
  const lean = Math.sin((t / (BIRD_TRICK_MS.fold / 1000)) * Math.PI * 2);
  return PAPER.map(([x, y]) => [
    CENTER[0] + (x * 0.88 + 0.14 * y * lean) / 0.32,
    CENTER[1] + (y * 0.88) / 0.32,
    1,
  ]);
}

/** The points part-way: each leaves its place on the bird for the figure as `fold` goes 0 to 1. */
export function foldVertices(figure: readonly FoldPoint[], fold: number): FoldPoint[] {
  return figure.map(([x, y, depth], i) => {
    const [px, py] = FOLD_PILOTS[i] as Pt;
    return [mix(px, x, fold), mix(py, y, fold), depth];
  });
}

/** The folded bird's creases and points. `fold` is how far the gathering has come, `z` px per art unit. */
export function paintPaperBird(
  ctx: CanvasRenderingContext2D,
  paper: readonly FoldPoint[],
  fold: number,
  ink: readonly number[],
  z: number,
): void {
  const points = foldVertices(paper, fold);
  const creases = new Path2D();
  for (const [i, j] of CREASES) {
    const [ax, ay] = points[i] as FoldPoint;
    const [bx, by] = points[j] as FoldPoint;
    creases.moveTo(ax, ay);
    creases.lineTo(bx, by);
  }
  const tips = new Path2D();
  for (const [x, y] of points) {
    haze(ctx, x, y, 25, ink, 0.21 * fold);
    dot(tips, x, y, Math.max(1.3 / z, 6.6));
  }
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineWidth = Math.max(3.2, 0.8 / z);
  ctx.strokeStyle = rgb(ink, 0.78 * fold);
  ctx.stroke(creases);
  ctx.fillStyle = rgb(ink, fold);
  ctx.fill(tips);
  ctx.restore();
}

/**
 * The falling star, in the bird's own frame: it meets the raised tip at 1.42 s, settles above the
 * open wing where its light covers the mesh, and leaves.
 */
export function fallingStar(t: number): { x: number; y: number; alpha: number } {
  const fall = clamp((t - 0.17) / 1.25);
  const settle = span(1.51, 2.21, 3.5, 4.07, t);
  const leave = clamp((t - 4.07) / 1.16);
  return {
    x: mix(mix(123, 283, fall), 538, settle) - 213 * leave,
    y: mix(mix(52, 122, fall) - Math.sin(fall * Math.PI) * 23, 173, settle) - 101 * leave,
    alpha: span(0.17, 0.43, 4.62, 5.23, t),
  };
}

export function paintFallingStar(
  ctx: CanvasRenderingContext2D,
  play: TrickPlay,
  lit: number,
  light: boolean,
): void {
  const { x, y, alpha } = fallingStar(play.t);
  const gold = light ? [216, 122, 26] : [255, 231, 164];
  haze(ctx, x, y, 85, gold, 0.64 * lit);
  glint(ctx, x, y, 12 + 12 * lit, gold, alpha * play.k);
  glint(ctx, x, y, 7 + 7 * lit, [255, 255, 255], alpha * play.k);
}

/** A point of the ribbon at angle `b`: the infinity sign, gathering under the perch as it lands. */
function ribbonAt(b: number, land: number): Pt {
  return [
    mix(CENTER[0] + 257 * Math.sin(b), CENTER[0] - 200 * Math.sin(b), land),
    mix(CENTER[1] - 110 * Math.sin(b * 2), 378 - 33 * Math.sin(b) ** 2, land),
  ];
}

/** Where the bird is on the ribbon: home at `travel` 0, at the trail's head at 1. */
export function ribbonBird(travel: number, phase: number): Pt {
  return [
    CENTER[0] + 257 * Math.sin(phase) * travel,
    CENTER[1] - 110 * Math.sin(phase * 2) * travel,
  ];
}

/** The trail the flying bird leaves: a lit line, its specks and sixteen glints. */
export function paintRibbon(
  ctx: CanvasRenderingContext2D,
  play: TrickPlay,
  phase: number,
  ink: readonly number[],
  light: boolean,
  z: number,
): void {
  const { t } = play;
  const land = smooth(5.04, 6.12, t);
  const alpha = (1 - smooth(5.29, 6.19, t)) * play.k;
  if (phase <= 0 || alpha <= 0) return;
  const line = new Path2D();
  const specks = new Path2D();
  for (let i = 0; i <= 320; i++) {
    const b = (phase * i) / 320;
    const [x, y] = ribbonAt(b, land);
    line.lineTo(x, y);
    if (i % 2 === 0 && b > 0.01) {
      const u = i * 15.3;
      dot(
        specks,
        x + Math.sin(u) * 8,
        y + Math.cos(u * 3) * 6,
        Math.max(0.5 / z, 0.74 + 0.68 * Math.sin(u) ** 2),
      );
    }
  }
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = 8;
  ctx.strokeStyle = rgb(ink, 0.09 * alpha);
  ctx.stroke(line);
  ctx.lineWidth = Math.max(1.85, 0.8 / z);
  ctx.strokeStyle = rgb(ink, 0.88 * alpha);
  ctx.stroke(line);
  ctx.fillStyle = rgb(ink, 0.8 * alpha);
  ctx.fill(specks);
  for (let i = 1; i <= 16; i++) {
    const b = (Math.PI * 2 * (i - 0.5)) / 16;
    if (b >= phase) continue;
    const [x, y] = ribbonAt(b, land);
    glint(ctx, x, y, 4 + 2 * Math.sin(t * 4 + i), light ? ink : [255, 255, 255], 0.8 * alpha);
  }
  ctx.restore();
}
