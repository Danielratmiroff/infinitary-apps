import { algolDim } from "./algol";
import {
  CALM,
  CALM_REST,
  type CalmLights,
  createCalmLights,
  drawRingLight,
  ringLight,
  stepCalmLights,
} from "./calm";
import {
  CinchClock,
  cinchBody,
  cinchMotes,
  cinchStill,
  drawCinchOver,
  drawCinchUnder,
} from "./cinch";
import { RECEIVE_MS, receiveFrame, SENDOFF_MS, sendoffFrame } from "./crew/cues";
import {
  bankedHeat,
  CR,
  CRYSTAL_ANSWER_MS,
  type CrLayout,
  crystalColors,
  placeCrystalVertices,
} from "./crystal";
import {
  Blinker,
  band,
  clamp01,
  DEFAULT_POINTER_GAZE,
  easeInOut,
  easeOut,
  GAZE_REST_HZ,
  Gaze,
  noise1,
  PointerGaze,
  type PointerGazeOptions,
  pulse,
  TAU,
} from "./face";
import { FLICKER_TUNING, filamentWaver, flickerEnvelope } from "./flicker";
import {
  type BirdColors,
  type BirdPlace,
  birdInk,
  birdPlace,
  birdPose,
  LISTEN_SETTLE_S,
  paintGlasswing,
} from "./glasswing";
import { LIGHTS } from "./glasswingFlight";
import { type BirdPlay, birdMoment } from "./glasswingMoments";
import { smooth } from "./glasswingTricks";
import {
  compositeNeonHalo,
  ensureGlowBuffers,
  FM_GLOW_SPLIT,
  firstmateGlowBlurPx,
  type GlowBuffers,
  warmNeonHalo,
} from "./glow";
import {
  EMOTE_DURATION_MS,
  type FidgetVariant,
  type FirstmateState,
  type MachineSnapshot,
} from "./machine";
import { isMeteor, meteorHush, meteorLights, meteorLitAt, stormFlights } from "./meteors";
import { noticeFrame } from "./notice";
import { prefersReducedMotion } from "./reducedMotion";
import { isReplyEmote, type ReplyFrame, replyFrame } from "./replies";
import { skyEnvelope } from "./sky";
import { stageNow } from "./stageClock";
import { FM_STATES, type StateTargets } from "./targets";
import { tesseract } from "./tesseract";

// Glasswing is the first mate's body in every state, emote and idle show. An
// explicit state machine (./machine) drives it:
// idle = near-still drift, subtle gaze tilt and occasional fidgets;
// listening = the bird settles in 350 ms, then only its light breathes (./calm);
// working = wing lift and travelling rim lights. Heat rides the machine's busy
// parameter rather than the state, so listening or an emote mid-turn runs
// hot and cools in place when the turn ends. One-shot emotes (greet, celebrate,
// ponder, confused, the reply emotes of ./replies and the fidget pool) overlay
// the base states and return home on their own. In the twelve sky, warp and
// meteor fidgets this canvas holds only the flying bird (./glasswingFlight);
// the figure beside it is painted with the crew (./flightSky), who fly along
// (./crew/rush, ./crew/warp, ./crew/meteors). The preserved crystal input curls
// the working bird into an egg, and folding draws a ring tight round it while
// the first mate shortens its conversation (./cinch); like busy neither changes
// the state, so the canvas's aria-label stays the state name.
//
// The tesseract below, the first mate's earlier body, is still resolved each
// frame behind the bird: the cinch hangs its motes on those points, and
// `bird.show` keeps the wires and eyes dark while the bird stands.
//
// The composited halo (./glow) is unchanged: every glow-contributing
// primitive resolves into shared scratch buffers replayed into one blurred
// mask and the crisp pass, so emote poses baked into the projected points
// stay consistent across both.
//
// The eyes follow the pointer (./face PointerGaze): wherever it moves in the
// window, the gaze is drawn toward it, bounded to the same small offset the
// wander already uses, on the same spring. A pointer that rests loses the
// eyes' interest after a moment and the state's own look (or the wander)
// takes over again; one that leaves the window lets go on the same ease.
// Choreographed emote looks (ponder, confused, every fidget but the roll) keep
// their gaze under the default priority. Reduced motion is
// honored by the loop itself: it draws one static frame, so nothing tracks.
// A theme switch or a new pixel ratio (a size change, another display) draws
// that frame again from the same inputs, in the new theme's colors or at the
// new sharpness.
//
// Time is the stage clock's (./stageClock): every structure turns, breathes,
// flickers and emotes on stage time, so the character slows and pauses with
// its crew. The eyes alone stay on real time - they keep blinking and
// following the pointer through a complete pause (captain, FI3-398), which is
// what tells a paused stage from a stopped app.

export type PointerGazeConfig = Partial<PointerGazeOptions> & {
  /**
   * Which looks the pointer may override. "natural" leaves the choreographed
   * emote looks alone; "always" lets the pointer win everywhere.
   */
  priority?: "natural" | "always";
  /**
   * How far the eye's bright core leads its light along the gaze, as a
   * fraction of the gaze offset (0 keeps the core centered - the pre-pointer
   * drawing).
   */
  pupilShift?: number;
};

export type PointerSetup = {
  enabled: boolean;
  priority: "natural" | "always";
  pupilShift: number;
  options: Partial<PointerGazeOptions>;
};

const DEFAULT_PUPIL_SHIFT = 0.5;

export function resolvePointerSetup(followPointer: boolean | PointerGazeConfig): PointerSetup {
  if (followPointer === false) {
    return { enabled: false, priority: "natural", pupilShift: 0, options: {} };
  }
  if (followPointer === true) {
    return { enabled: true, priority: "natural", pupilShift: DEFAULT_PUPIL_SHIFT, options: {} };
  }
  const { priority = "natural", pupilShift = DEFAULT_PUPIL_SHIFT, ...options } = followPointer;
  return { enabled: true, priority, pupilShift, options };
}

/**
 * Whether the pointer may direct the gaze in this state. The base states and
 * the open-eyed emotes are attentive - the eyes glance at whatever moves;
 * the choreographed looks (ponder's upward drift, confusion's jitter, every
 * fidget but the roll) are the character's own business.
 */
function pointerMayDirect(
  state: FirstmateState,
  fv: FidgetVariant | null,
  priority: "natural" | "always",
  reply: ReplyFrame | null,
): boolean {
  if (priority === "always") return true;
  if (state === "ponder" || state === "confused") return false;
  if (reply) return reply.pointer;
  if (state === "fidget") return fv === "roll";
  return true;
}

/**
 * What crystalActive asks of the working targets, blended in by the crystal
 * amount: the double rotation stills, the nodes calm, the eyes open a little.
 */
const CRYSTAL_TARGETS: Partial<StateTargets> = {
  sa: 0.02,
  sb: 0.02,
  pulse: 0.15,
  shimmer: 0,
  lidBase: 0.12,
  eyeScale: 1.05,
};

type Rgb = [number, number, number];

function fmRgba(color: string, alpha: number): string {
  const c = color.trim();
  if (c[0] === "#") {
    const n = Number.parseInt(c.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
  }
  if (c.indexOf("rgb(") === 0) return c.replace("rgb(", "rgba(").replace(")", `,${alpha})`);
  return c;
}

function fmRgb(color: string): Rgb {
  const c = color.trim();
  if (c[0] === "#") {
    const n = Number.parseInt(c.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const m = c.match(/[\d.]+/g);
  return m ? [Number(m[0]), Number(m[1]), Number(m[2])] : [127, 220, 255];
}

function fmMix(a: Rgb, b: Rgb, t: number): string {
  return `rgb(${Math.round(a[0] + (b[0] - a[0]) * t)},${Math.round(a[1] + (b[1] - a[1]) * t)},${Math.round(a[2] + (b[2] - a[2]) * t)})`;
}

function fmMixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function fmRgbaOf(c: Rgb, alpha: number): string {
  return `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${alpha})`;
}

const { v: FM_V, e: FM_E } = tesseract();
// Listening form (TARS-style shapeshift): the vertices reassemble into two
// concentric hexagons standing in the app icon's pose (CALM_REST) - true cycles of the tesseract graph,
// so the wires glide into rings. The third cycle (an inner square in the
// original design) no longer forms: its four vertices sink to the center and
// fade, leaving the plane behind the eyes clear (captain's call).
const FM_RINGS = [
  [0, 1, 5, 4, 12, 8],
  [9, 11, 10, 14, 15, 13],
  [2, 3, 7, 6],
];
type FlatSlot = { ri: number; k: number; n: number };
const FM_FLAT: FlatSlot[] = new Array(16);
FM_RINGS.forEach((cyc, ri) => {
  cyc.forEach((vertex, k) => {
    FM_FLAT[vertex] = { ri, k, n: cyc.length };
  });
});
// Radius per surviving ring.
const FM_RING_R = [1, 0.62];
const FM_RINGEDGE = FM_E.map(([p, q]) => {
  const a = FM_FLAT[p] as FlatSlot;
  const b = FM_FLAT[q] as FlatSlot;
  return a.ri === b.ri && a.ri < 2 && ((a.k + 1) % a.n === b.k || (b.k + 1) % b.n === a.k);
});

// The crystal (./crystal) lifts the listening form's rings into a standing
// bipyramid: the outer hexagon is its equator, the inner one its twisted
// inner ring, and the retired square gives two apexes and two sinking
// vertices.
const CR_LAYOUT: CrLayout = {
  equator: FM_RINGS[0] as number[],
  inner: FM_RINGS[1] as number[],
  apexes: [FM_RINGS[2]?.[0] as number, FM_RINGS[2]?.[1] as number],
  sinks: (FM_RINGS[2] as number[]).slice(2),
};

/** Projected vertex: screen x, screen y, depth scale, 4D w. */
type Pt = [number, number, number, number];

// Every primitive is resolved once per frame into these scratch buffers, then
// replayed twice: into the glow mask and into the crisp geometry. Sharing the
// numbers is what guarantees the halo can never drift from the wires it
// belongs to. drawFrame is synchronous, so one set serves every instance.
const edgeSkip = new Uint8Array(FM_E.length);
const edgeAlpha = new Float64Array(FM_E.length);
const edgeMix = new Float64Array(FM_E.length);
const edgeCore = new Uint8Array(FM_E.length);
const edgeCoreAlpha = new Float64Array(FM_E.length);
const dotAlpha = new Float64Array(FM_V.length);
const dotMix = new Float64Array(FM_V.length);
const dotR = new Float64Array(FM_V.length);
const dotCore = new Uint8Array(FM_V.length);
const dotCoreAlpha = new Float64Array(FM_V.length);
// The crystal restyle: how far each primitive mixes toward the cool light,
// and how much of it the halo mask takes (1 everywhere outside a crystal).
const edgeCool = new Float64Array(FM_E.length);
const edgeHalo = new Float64Array(FM_E.length);
const dotCool = new Float64Array(FM_V.length);
const dotHalo = new Float64Array(FM_V.length);
// The token flicker's halo shares for the white-hot cores: the fraction of
// a core the mask takes, so the flicker-lit part stays out of the glow
// (1 whenever no flicker plays; ./flicker).
const edgeCoreHalo = new Float64Array(FM_E.length);
const dotCoreHalo = new Float64Array(FM_V.length);
const crDepth = new Float64Array(16);

export type Sim = {
  size: number;
  accent: string;
  dim: string;
  hot: string;
  bg: string;
  accRgb: Rgb;
  dimRgb: Rgb;
  hotRgb: Rgb;
  bgRgb: Rgb;
  boost: number;
  /** `--halo-boost`: the halo lifted so it reads over the translucent window. */
  haloBoost: number;
  lastRead: number;
  a: number;
  b: number;
  last: number;
  /** The last frame's real time: the eyes' own clock. */
  lastReal: number;
  cur: StateTargets;
  /** Busy-driven ember, blended separately from the state targets. */
  heat: number;
  blink: Blinker;
  gaze: Gaze;
  lid: number;
  wink: number;
  happy: number;
  eye: { x: number; y: number };
  pointer: PointerGaze;
  /** Offscreens for the composited halo; allocated the first time it glows. */
  glow: GlowBuffers | null;
  /** When the last "new card" notice pulse started (./notice). */
  noticeAt: number;
  /** When the last crew send-off cue started, and where it looked (./crew/cues). */
  sendoffAt: number;
  sendoffDir: { dx: number; dy: number };
  sendoffStrength: number;
  /** When the last receive cue (a report or a crewmate coming home) started. */
  receiveAt: number;
  /** Eased crystal amount: toward 1 while crystalActive in the working state. */
  crystal: number;
  /** The crystalActive input as last seen, for its edges. */
  crystalRaw: boolean;
  /** When the current crystal began (the climbing band's cadence). */
  crystalAt: number;
  /** When the last crystal ended (the shell breaking open). */
  answerAt: number;
  /** When the last token flicker began, and its strength (usage-mapped). */
  flickerAt: number;
  flickerBoost: number;
  /** The cinch's own clock (./cinch), and how far the working state lets it show. */
  cinch: CinchClock;
  cinchGate: number;
  /** Where the storm's 16 lights land on the bird, x, y pairs from the center, for the crew canvas (./meteors). */
  stormHome: Float64Array;
  /** The rings' slow breath while listening (./calm). */
  calm: CalmLights;
  /** Glasswing (./glasswing). */
  bird: BirdMotion;
};

/** The bird's eased postures; `show` is 1 in every state, which keeps the earlier body unlit. */
export type BirdMotion = {
  show: number;
  time: number;
  listen: number;
  work: number;
  /** An interrupted gesture holds its place while it fades. */
  trick: BirdPlay | null;
  /** Where the bird was drawn last and in which ink, for the sky a Flight show paints around it (./flightSky). */
  place: BirdPlace;
  ink: Rgb;
};

export function createSim(
  size: number,
  canvas: HTMLCanvasElement,
  _kick: number,
  foldStarts: number,
): Sim {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = size * dpr;
  canvas.height = size * dpr;
  return {
    size,
    accent: "",
    dim: "",
    hot: "",
    bg: "",
    accRgb: [127, 220, 255],
    dimRgb: [93, 104, 132],
    hotRgb: [255, 162, 87],
    bgRgb: [5, 7, 13],
    boost: 1,
    haloBoost: 1,
    lastRead: 0,
    a: 0.4,
    b: 0.9,
    last: stageNow(),
    lastReal: performance.now(),
    cur: { ...(FM_STATES.idle as StateTargets) },
    heat: 0,
    blink: new Blinker(),
    gaze: new Gaze(),
    lid: 0,
    wink: 0,
    happy: 0,
    eye: { x: 0, y: 0 },
    pointer: new PointerGaze(),
    glow: null,
    noticeAt: Number.NEGATIVE_INFINITY,
    sendoffAt: Number.NEGATIVE_INFINITY,
    sendoffDir: { dx: 1, dy: 0 },
    sendoffStrength: 1,
    receiveAt: Number.NEGATIVE_INFINITY,
    crystal: 0,
    crystalRaw: false,
    crystalAt: Number.NEGATIVE_INFINITY,
    answerAt: Number.NEGATIVE_INFINITY,
    flickerAt: Number.NEGATIVE_INFINITY,
    flickerBoost: 0,
    cinch: new CinchClock(foldStarts),
    cinchGate: 0,
    stormHome: new Float64Array(32),
    calm: createCalmLights(),
    bird: {
      show: 1,
      time: 0,
      listen: 0,
      work: 0,
      trick: null,
      place: { x: 0, y: 0, theta: 0, z: 1 },
      ink: [255, 255, 255],
    },
  };
}

/**
 * Replay the resolved primitives - edges, their filament cores, dots, their
 * incandescent cores - into a context.
 *
 * With `colors`, this is the crisp geometry pass. With `colors` null the
 * caller has already set one flat tint on the context, which is the glow mask
 * pass; `alphaScale` is then 1/FM_GLOW_SPLIT so the additive accumulation
 * stays under 1.0. Both passes walk the same numbers in the same order.
 */
function paintPrimitives(
  ctx: CanvasRenderingContext2D,
  pts: Pt[],
  colors: { dim: Rgb; bright: Rgb; cool: Rgb; coolCore: Rgb } | null,
  alphaScale: number,
): void {
  // The mask pass weighs each primitive by its halo share; the crisp pass
  // paints every primitive at full strength.
  const mask = colors === null;
  ctx.lineWidth = 1.4;
  for (let i = 0; i < FM_E.length; i++) {
    if (edgeSkip[i]) continue;
    const [p, q] = FM_E[i] as [number, number];
    const P = pts[p] as Pt;
    const Q = pts[q] as Pt;
    const cool = edgeCool[i] as number;
    if (colors) {
      ctx.strokeStyle = fmMix(
        fmMixRgb(colors.dim, colors.bright, edgeMix[i] as number),
        colors.cool,
        cool,
      );
    }
    const haloShare = mask ? (edgeHalo[i] as number) : 1;
    if (haloShare <= 0.01) continue;
    ctx.globalAlpha = (edgeAlpha[i] as number) * alphaScale * haloShare;
    ctx.beginPath();
    ctx.moveTo(P[0], P[1]);
    ctx.lineTo(Q[0], Q[1]);
    ctx.stroke();
    if (edgeCore[i]) {
      // White-hot filament core on the bright edges; the mask pass takes its
      // own share so a flicker never reaches the halo through it.
      const coreShare = mask ? (edgeCoreHalo[i] as number) : 1;
      ctx.globalAlpha = (edgeCoreAlpha[i] as number) * alphaScale * coreShare;
      if (colors) {
        ctx.strokeStyle = fmMix(
          fmMixRgb(colors.bright, [255, 244, 224], 0.75),
          colors.coolCore,
          cool,
        );
      }
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(P[0], P[1]);
      ctx.lineTo(Q[0], Q[1]);
      ctx.stroke();
      ctx.lineWidth = 1.4;
    }
  }
  for (let i = 0; i < pts.length; i++) {
    const P = pts[i] as Pt;
    const r = dotR[i] as number;
    const haloShare = mask ? (dotHalo[i] as number) : 1;
    if ((dotAlpha[i] as number) * haloShare <= 0.01) continue;
    const cool = dotCool[i] as number;
    ctx.globalAlpha = (dotAlpha[i] as number) * alphaScale * haloShare;
    // Keep far-side dots from dimming into bright foreground lines.
    if (colors) {
      ctx.fillStyle = fmMix(
        fmMixRgb(colors.dim, colors.bright, Math.max(dotMix[i] as number, 0.35)),
        colors.cool,
        cool,
      );
    }
    ctx.beginPath();
    ctx.arc(P[0], P[1], r, 0, Math.PI * 2);
    ctx.fill();
    if (dotCore[i]) {
      // Incandescent dot cores; the mask pass also divides a flicker's
      // share back out, so it never reaches the halo through them.
      const coreShare = mask ? haloShare * (dotCoreHalo[i] as number) : 1;
      ctx.globalAlpha = (dotCoreAlpha[i] as number) * alphaScale * coreShare;
      if (colors) {
        ctx.fillStyle = fmMix(fmMixRgb(colors.bright, [255, 248, 235], 0.8), colors.coolCore, cool);
      }
      ctx.beginPath();
      ctx.arc(P[0], P[1], r * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** Celebration ticks: short line sparks radiating outward, line-art only. */
function drawSparkles(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  t: number,
  radius: number,
  col: Rgb,
): void {
  if (t <= 0 || t >= 1) return;
  const grow = easeOut(t);
  const fade = 1 - t * t;
  ctx.save();
  ctx.strokeStyle = fmRgbaOf(col, 0.85 * fade);
  ctx.lineWidth = 1.3;
  ctx.lineCap = "round";
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU + 1.7 + (i % 2) * 0.2;
    const r0 = radius * (0.55 + 0.45 * grow);
    const len = radius * 0.1 * (1 - t * 0.6) * (0.7 + 0.3 * Math.sin(i * 2.7));
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * (r0 + len), cy + Math.sin(a) * (r0 + len));
    ctx.stroke();
  }
  ctx.restore();
}

export function drawFrame(
  sim: Sim,
  canvas: HTMLCanvasElement,
  now: number,
  real: number,
  snap: MachineSnapshot,
  level: number,
  _kick: number,
  pointerSetup: PointerSetup,
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  const size = sim.size;
  if (!sim.glow) {
    // First frame: pay the halo pipeline's one-time costs (offscreen
    // allocation, Skia blur warmup) while the character is still idle, so the
    // first idle -> working morph is as smooth as every later one. The token
    // paint lands before this frame's clearRect below, so it never shows.
    sim.glow = ensureGlowBuffers(null, canvas.width, canvas.height);
    warmNeonHalo(ctx, sim.glow, dpr, firstmateGlowBlurPx(1, size, dpr));
  }
  if (sim.lastRead === 0 || real - sim.lastRead > 400) {
    // Re-read theme colors so a live theme switch re-paints the character.
    const cs = getComputedStyle(canvas);
    sim.accent = (
      cs.getPropertyValue("--wire-accent") ||
      cs.getPropertyValue("--accent") ||
      sim.accent
    ).trim();
    sim.dim = (
      cs.getPropertyValue("--wire-dim") ||
      cs.getPropertyValue("--fg-3") ||
      sim.dim
    ).trim();
    sim.hot = (cs.getPropertyValue("--wire-hot") || sim.hot).trim();
    sim.bg = (cs.getPropertyValue("--bg-0") || sim.bg).trim();
    sim.boost = Number.parseFloat(cs.getPropertyValue("--wire-boost")) || 1;
    const halo = Number.parseFloat(cs.getPropertyValue("--halo-boost"));
    // 0 is a look with no glow, so only an unreadable value falls back.
    sim.haloBoost = Number.isFinite(halo) ? halo : 1;
    sim.accRgb = fmRgb(sim.accent);
    sim.dimRgb = fmRgb(sim.dim);
    sim.hotRgb = fmRgb(sim.hot);
    sim.bgRgb = fmRgb(sim.bg || "#05070d");
    sim.lastRead = real;
  }
  const elapsed = Math.max(0, (now - sim.last) / 1000);
  const dt = Math.min(elapsed, 0.05);
  // A slow frame caps the simulation step, not the listening deadline on the stage clock.
  const listenStep = elapsed / LISTEN_SETTLE_S;
  sim.last = now;
  const eyeDt = Math.min(Math.max(0, real - sim.lastReal) / 1000, 0.05);
  sim.lastReal = real;
  const tSec = now / 1000;
  const state = snap.state;
  const et = snap.emoteT;
  const fv: FidgetVariant | null = state === "fidget" ? (snap.variant ?? "roll") : null;
  const reply: ReplyFrame | null = isReplyEmote(state) ? replyFrame(state, et) : null;
  const t = FM_STATES[state] ?? (FM_STATES.idle as StateTargets);
  // The shell closes only while working. A real answer opens it; an interruption
  // just fades it, so resuming the same consultation cannot hatch it twice.
  const reduced = prefersReducedMotion();
  const crystalTarget = snap.crystalActive && state === "working" ? 1 : 0;
  const crystalBefore = sim.crystal;
  sim.crystal = reduced
    ? crystalTarget
    : sim.crystal + (crystalTarget - sim.crystal) * Math.min(dt * 3, 1);
  if (snap.crystalActive !== sim.crystalRaw) {
    sim.crystalRaw = snap.crystalActive;
    if (snap.crystalActive) sim.crystalAt = now;
    else sim.answerAt = now;
  }
  if (
    !reduced &&
    !snap.crystalActive &&
    state === "working" &&
    now - sim.answerAt < CRYSTAL_ANSWER_MS
  ) {
    sim.crystal = Math.min(
      crystalBefore,
      1 - smooth(0.28, 0.86, (now - sim.answerAt) / CRYSTAL_ANSWER_MS),
    );
  }
  // The egg and the cinch share listening's 350 ms deadline.
  if (!reduced && state === "listening")
    sim.crystal = Math.max(0, Math.min(sim.crystal, crystalBefore - listenStep));
  const ck = sim.crystal;
  const cur = sim.cur;
  for (const k of Object.keys(cur) as (keyof StateTargets)[]) {
    const target = t[k] + ((CRYSTAL_TARGETS[k] ?? t[k]) - t[k]) * ck;
    // Ease between states - the shapeshift is this same continuous blend.
    cur[k] += (target - cur[k]) * Math.min(dt * 4, 1);
  }
  // The ember rides the machine's busy parameter, easing so a turn ending
  // mid-listening cools the character in place without a state change.
  sim.heat += ((snap.busy ? 1 : 0) - sim.heat) * (reduced ? 1 : Math.min(dt * 3, 1));
  // The cinch (./cinch) is a parameter over working like the crystal:
  // attention and emotes ease it out, and it comes back while the
  // shortening still runs. A reduced-motion still stands in the tight pose.
  const cinchF = reduced ? cinchStill(snap.folding) : sim.cinch.frame(now);
  const cinchTarget = state === "working" ? 1 : 0;
  const cinchGateBefore = sim.cinchGate;
  sim.cinchGate = reduced
    ? cinchTarget
    : sim.cinchGate + (cinchTarget - sim.cinchGate) * Math.min(dt * 3, 1);
  // Cinch motes and crystal edges must be gone when listening settles.
  if (!reduced && state === "listening")
    sim.cinchGate = Math.max(0, Math.min(sim.cinchGate, cinchGateBefore - listenStep));
  const cinchK = cinchF ? cinchF.k * sim.cinchGate : 0;
  const cinchB = cinchBody(cinchK);
  const cinchKz = clamp01(cinchK);
  const cinchLift = cinchF ? cinchF.lift * sim.cinchGate : 0;
  const cinchFlight = cinchF && !reduced ? cinchMotes(cinchF) : { motes: [], arrival: 0 };
  const bird = sim.bird;
  const trick = birdMoment(snap);
  if (reduced) bird.trick = null;
  else if (trick) bird.trick = { variant: trick, p: et, k: 1 };
  else if (bird.trick) {
    // Cut short, the trick fades where it stands, and listening has it gone by its 350 ms. Uncapped time
    // measures the fade, so a trick that ended behind a card or a hidden window does not come back.
    const k = bird.trick.k - (state === "listening" ? listenStep : elapsed * 4);
    // The frame steps add up to the deadline only to within rounding.
    bird.trick = k > 1e-6 ? { ...bird.trick, k } : null;
  }
  const birdTarget = state !== "fidget" || trick ? 1 : 0;
  const showBefore = bird.show;
  bird.show = reduced ? birdTarget : bird.show + (birdTarget - bird.show) * Math.min(dt * 4, 1);
  // An exponential return alone would leave a quarter of an interrupted effect visible at the deadline.
  if (!reduced && state === "listening" && birdTarget === 1)
    bird.show = Math.min(1, Math.max(bird.show, showBefore + listenStep));
  bird.listen = reduced
    ? state === "listening"
      ? 1
      : 0
    : Math.max(0, Math.min(1, bird.listen + (state === "listening" ? listenStep : -listenStep)));
  bird.work = reduced
    ? state === "working"
      ? 1
      : 0
    : bird.work + ((state === "working" ? 1 : 0) - bird.work) * Math.min(dt * 3, 1);
  // The bird's own clock stops while it listens, so the mesh and wake hold still.
  if (!reduced) bird.time += dt * (1 - bird.listen);
  // A Flight show's light on the whole bird reads the held clock, so an interruption fades it too.
  const held = bird.trick;
  const eclipse = held?.variant === "algol" ? algolDim(skyEnvelope(held.p) * held.k, held.p) : 1;
  let hush = 0;
  let meteorLit = 0;
  if (held && isMeteor(held.variant)) {
    hush = meteorHush(held.p) * held.k;
    const falling =
      held.variant === "storm" ? stormFlights(held.p, LIGHTS.rank, sim.stormHome) : [];
    const { lights } = meteorLights(held.variant, held.p, falling);
    meteorLit = meteorLitAt(lights, bird.place.x, bird.place.y) * held.k;
  }
  const dim = eclipse * (1 - bird.show);
  // The token flicker (./flicker): a completed request's usage lands as a
  // brightness wave on the wires - fast rise, damped waver, gone. It never
  // changes the state, and a reduced-motion still never catches one.
  const flick = reduced ? 0 : sim.flickerBoost * flickerEnvelope(now - sim.flickerAt);
  // Everything the flicker may lift that ISN'T a wire runs through `spill`,
  // so the halo, ambient wash and eye light take only a whisper of it.
  const spill = flick * FLICKER_TUNING.glowSpill;

  stepCalmLights(sim.calm, state === "listening" && !reduced, dt, now);
  sim.a += cur.sa * cinchB.spin * dt;
  sim.b += cur.sb * cinchB.spin * dt;

  if (state === "listening") sim.gaze.look(0, 0);
  else if (state === "working")
    sim.gaze.look(cinchB.look[0] * (1 - ck), cinchB.look[1] - 0.75 * ck);
  else if (state === "ponder") sim.gaze.look(-0.8, -0.9);
  else if (state === "confused") sim.gaze.look(noise1(tSec * 6) * 0.8, noise1(tSec * 5 + 9) * 0.5);
  else if (state === "fidget") {
    if (fv === "orbit") {
      // The eyes follow the loose dot around.
      const ang = -Math.PI / 2 + easeInOut(clamp01((et - 0.1) / 0.75)) * TAU;
      sim.gaze.look(Math.cos(ang) * 0.9, Math.sin(ang) * 0.7);
    } else if (fv === "yawn") sim.gaze.look(0, -0.35 * pulse(et, 0.12, 0.62));
    else sim.gaze.look(0, 0);
  } else if (reply?.gaze) sim.gaze.look(reply.gaze.x, reply.gaze.y);
  else sim.gaze.free();
  // The pointer's pull rides over whatever the state decided, by its
  // attention weight; the spring quickens while it holds the eyes.
  sim.pointer.configure(pointerSetup.options);
  const pull = sim.pointer.update(eyeDt);
  const pullW =
    pointerSetup.enabled && pointerMayDirect(state, fv, pointerSetup.priority, reply)
      ? pull.weight
      : 0;
  // A crew send-off: for its moment the character looks where it sent
  // someone, over the pointer's pull (./crew/cues).
  const sendoff = sendoffFrame(now - sim.sendoffAt, sim.sendoffStrength);
  if (sendoff.look > pullW) {
    sim.gaze.attract(sim.sendoffDir.dx * 0.9, sim.sendoffDir.dy * 0.8, sendoff.look);
  } else {
    sim.gaze.attract(pull.x, pull.y, pullW);
  }
  const trackHz = pointerSetup.options.trackHz ?? DEFAULT_POINTER_GAZE.trackHz;
  sim.gaze.setResponse(GAZE_REST_HZ + (trackHz - GAZE_REST_HZ) * Math.max(pullW, sendoff.look));
  sim.eye = sim.gaze.update(eyeDt);

  sim.lid = Math.max(
    cur.lidBase,
    sim.blink.update(
      eyeDt,
      state === "listening" || state === "celebrate" || (reply?.suppressBlink ?? false),
    ),
  );
  if (reply) sim.lid = Math.max(sim.lid, reply.lid);
  // The cinch narrows the eyes, and its end gives one slow blink.
  sim.lid = Math.max(sim.lid, cinchB.lid);
  if (cinchF?.phase === "out")
    sim.lid = Math.max(sim.lid, pulse(cinchF.u, 0.1, 0.65) * sim.cinchGate);
  // Variant lids: the roll closes its eyes through the turn; the yawn droops
  // them with the stretch.
  if (fv === "roll") sim.lid = Math.max(sim.lid, band(et, 0.3, 0.15, 0.6, 0.22));
  if (fv === "yawn") sim.lid = Math.max(sim.lid, pulse(et, 0.12, 0.62) * 0.95);
  sim.wink = state === "greet" ? band(et, 0.42, 0.1, 0.68, 0.12) : 0;
  sim.happy =
    state === "celebrate"
      ? band(et, 0.08, 0.15, 0.85, 0.15)
      : state === "greet"
        ? band(et, 0.12, 0.18, 0.82, 0.18)
        : (reply?.happy ?? 0);

  const c = size / 2;
  const { accRgb, dimRgb, hotRgb, bgRgb, boost } = sim;
  // On a light background a white core would vanish, so the breathing rings take the accent there.
  const lightBg = (bgRgb[0] + bgRgb[1] + bgRgb[2]) / 3 > 128;
  const heat = sim.heat;
  // A crystal banks the ember: the wires give it up for the cool light, the
  // eyes and cores keep half (./crystal bankedHeat).
  const { wire: heatWire, core: heatCore } = bankedHeat(heat, ck);
  const { cool: coolRgb, coolCore: coolCoreRgb } = crystalColors(accRgb);
  // Hot wires blend from ice cyan to ember, glow follows; the far side heats
  // too so both ends stay one family.
  const briRgb: Rgb = fmMixRgb(accRgb, hotRgb, heatWire);
  const dimRgbUse: Rgb = fmMixRgb(
    dimRgb,
    [hotRgb[0] * 0.55, hotRgb[1] * 0.5, hotRgb[2] * 0.45],
    heatWire,
  );
  const glowCol = fmMix(fmMixRgb(accRgb, hotRgb, heatWire), coolRgb, ck);
  const glowRgb: Rgb = fmMixRgb(fmMixRgb(accRgb, hotRgb, heatWire), coolRgb, ck);
  // The size breath and voice level ride `cur.breath`, which every state's target now holds at 0.
  // A send-off adds one small exhale at the moment of emission.
  const breathe =
    (1 + cur.breath * Math.sin(now / 650) + (level || 0) * cur.breath * 1.6) *
    (1 + 0.035 * sendoff.exhale);
  const R0 = size * 0.27 * breathe * cur.scale;
  // The cinch draws the body tight, and it springs back past its size.
  const R = R0 * cinchB.scale;

  // Emote choreography factors, baked into the projected points below so the
  // glow mask and crisp pass stay consistent by construction.
  const rollExtra = fv === "roll" ? easeInOut(clamp01((et - 0.08) / 0.75)) * Math.PI : 0;
  let poseRot = 0;
  let poseTx = 0;
  let poseTy = 0;
  let poseSx = 1;
  let poseSy = 1;
  if (state === "greet") {
    const bow = Math.sin(Math.min(1, et / 0.55) * Math.PI) * 0.14;
    poseRot = bow * 0.5;
    poseTy = bow * size * 0.12;
  } else if (state === "ponder") {
    poseRot = -0.1 * Math.sin(Math.min(1, et * 1.4) * Math.PI);
  } else if (state === "confused") {
    poseRot = Math.sin(et * Math.PI * 3) * 0.08 * Math.sin(et * Math.PI);
  } else if (fv === "yawn") {
    const y = pulse(et, 0.12, 0.62);
    poseSy = 1 + 0.16 * y;
    poseSx = 1 - 0.09 * y;
  } else if (reply) {
    poseRot = reply.rot;
    poseTx = reply.tx * size;
    poseTy = reply.ty * size;
    poseSx = reply.sx;
    poseSy = reply.sy;
  }
  const poseCos = Math.cos(poseRot);
  const poseSin = Math.sin(poseRot);
  const posePoint = (x: number, y: number): [number, number] => {
    const dx = (x - c) * poseSx;
    const dy = (y - c) * poseSy;
    return [c + poseTx + dx * poseCos - dy * poseSin, c + poseTy + dx * poseSin + dy * poseCos];
  };

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, size, size);
  // A card landed on the stack unseen: the notice pulse lifts the glow and
  // sends one ring outward. It overlays every state and changes none.
  const notice = noticeFrame(now - sim.noticeAt);
  // A report or a crewmate coming home: one quick lift, no ring.
  const receive = receiveFrame(now - sim.receiveAt);
  // Ambient glow - pulses gently while listening.
  const glowA =
    eclipse *
    (1 - 0.85 * bird.show) *
    // The hush sinks the glow; a meteor's light on the frame lifts it.
    (1 - 0.7 * hush) *
    (1 + 3 * meteorLit) *
    (sim.haloBoost *
      cur.glow *
      (0.1 + heat * 0.16 + cur.breath * 0.6 * (0.5 + 0.5 * Math.sin(now / 650))) +
      notice.strength * 0.3 +
      sendoff.glow * 0.22 +
      receive.glow * 0.2 +
      (reply?.glow ?? 0) * 0.18 +
      cinchKz * 0.08 * (0.4 + 0.6 * cinchFlight.arrival) +
      cinchLift * 0.3 +
      spill * 0.5 +
      ringLight(sim.calm, 0) * 0.25 * cur.flat);
  const g = ctx.createRadialGradient(c, c, 0, c, c, size / 2);
  g.addColorStop(0, fmRgba(glowCol, glowA));
  g.addColorStop(1, fmRgba(glowCol, 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  if (bird.show > 0.003) {
    const warm = fmMixRgb(hotRgb, lightBg ? [0, 0, 0] : [255, 255, 255], lightBg ? 0.3 : 0.28);
    const calmLit = reduced ? 0 : Math.min(1, ringLight(sim.calm, 0) / CALM.breathMax);
    const answerMs = snap.crystalActive || reduced ? 0 : now - sim.answerAt;
    const moving = !reduced && state !== "listening";
    const pose = birdPose({
      time: bird.time,
      listen: bird.listen,
      work: bird.work,
      hello: !reduced && state === "greet" ? et * (EMOTE_DURATION_MS.greet / 1000) : null,
      lit: Math.max(calmLit, Math.min(1, meteorLit)),
      gaze: reduced ? { x: 0, y: 0 } : sim.eye,
      clock: reduced ? 0 : tSec,
      flick,
      moment: bird.trick,
      cues: {
        send: moving ? (now - sim.sendoffAt) / SENDOFF_MS : 1,
        direction: sim.sendoffDir,
        strength: sim.sendoffStrength,
        receive: moving ? (now - sim.receiveAt) / RECEIVE_MS : 1,
        egg: ck,
        eggAge: reduced || !Number.isFinite(sim.crystalAt) ? 0 : (now - sim.crystalAt) / 1000,
        answerMs,
        cinch: cinchK,
      },
    });
    const birdColors: BirdColors = {
      ink: lightBg ? [34, 71, 97] : [255, 255, 255],
      warm,
      light: lightBg,
      accent: accRgb,
    };
    bird.place = birdPlace(pose, size);
    bird.ink = birdInk(birdColors, heat);
    paintGlasswing(
      ctx,
      c,
      c,
      size,
      pose,
      birdColors,
      heat,
      bird.show * eclipse,
      reduced ? 0 : tSec,
    );
  }

  // Rotate xw and yz, project 4D -> 3D -> 2D. Confusion adds a stutter to the
  // xw spin and a positional jitter; the roll fidget adds one full inversion.
  const confSpin =
    state === "confused" ? Math.sin(et * Math.PI * 5) * 0.9 * Math.sin(et * Math.PI) * 0.2 : 0;
  const spin = rollExtra + confSpin + (reply?.spin ?? 0);
  const ca = Math.cos(sim.a + spin);
  const sa2 = Math.sin(sim.a + spin);
  // A reply's nod (and the tuck's look up) pitches the yz rotation.
  const cb = Math.cos(sim.b + (reply?.pitch ?? 0));
  const sb2 = Math.sin(sim.b + (reply?.pitch ?? 0));
  const jit = cur.jitter * Math.sin(et * Math.PI) * 0.09;
  const pts = FM_V.map(([x = 0, y = 0, z = 0, w = 0], i) => {
    const x1 = x * ca - w * sa2;
    const w1 = x * sa2 + w * ca;
    const y1 = y * cb - z * sb2;
    const z1 = y * sb2 + z * cb;
    const k4 = 2.6 / (2.6 - w1 * 0.55);
    const X = x1 * k4;
    const Y = y1 * k4;
    const Z = z1 * k4;
    const k3 = 3.4 / (3.4 - Z * 0.5);
    let px = c + X * k3 * R * 0.5;
    let py = c + Y * k3 * R * 0.5;
    if (jit > 0.001) {
      px += noise1(tSec * 14 + i * 3.1) * jit * R;
      py += noise1(tSec * 13 + i * 5.7) * jit * R;
    }
    return [px, py, (k4 + k3) / 2, w1] as Pt;
  });

  // Morph toward the flat listening form: hexagon vertices lerp to their ring
  // slots; the retired inner square's four vertices sink to the center.
  const f = cur.flat * cur.flat * (3 - 2 * cur.flat);
  if (f > 0.001) {
    const rf = size * 0.4 * breathe;
    for (let i = 0; i < 16; i++) {
      const slot = FM_FLAT[i] as FlatSlot;
      const p = pts[i] as Pt;
      if (slot.ri === 2) {
        p[0] += (c - p[0]) * f;
        p[1] += (c - p[1]) * f;
        continue;
      }
      // The rings stand still in the app icon's pose: listening never spins.
      const ang = (CALM_REST[slot.ri] as number) + (slot.k / slot.n) * Math.PI * 2 - Math.PI / 2;
      p[0] += (c + Math.cos(ang) * (FM_RING_R[slot.ri] as number) * rf - p[0]) * f;
      p[1] += (c + Math.sin(ang) * (FM_RING_R[slot.ri] as number) * rf - p[1]) * f;
    }
  }

  // The crystal: the vertices lift into the standing bipyramid by the
  // crystal amount (./crystal owns the geometry).
  placeCrystalVertices(ck, CR_LAYOUT, pts, c, R, tSec, crDepth);

  // Emote pose (bow, tilt, yawn stretch), baked into the points.
  if (poseRot !== 0 || poseTx !== 0 || poseTy !== 0 || poseSx !== 1 || poseSy !== 1) {
    for (const p of pts) {
      const [px, py] = posePoint(p[0], p[1]);
      p[0] = px;
      p[1] = py;
    }
  }

  // Neon pass: hot wires cast a real glow and get a white-hot core.
  const neon = heatWire;
  // The tesseract's own wires fade out ahead of the crystal forming.
  const wireFade = 1 - clamp01(ck * 1.6);
  // Resolve every primitive once; the glow mask and the crisp geometry both
  // replay these.
  for (let i = 0; i < FM_E.length; i++) {
    const [p, q] = FM_E[i] as [number, number];
    const P = pts[p] as Pt;
    const Q = pts[q] as Pt;
    const depth = (P[2] + Q[2]) / 2 - 0.9;
    let alpha = Math.max(0.3, Math.min(0.9, 0.35 + depth * 0.5)) * boost;
    if (cur.shimmer > 0) {
      // Gentle, low-frequency shimmer - fast alpha strobing flickers badly
      // under acrylic blur.
      alpha *= 1 - cur.shimmer * 0.3 * (0.5 + 0.5 * Math.sin(now / 240 + i * 2.7));
    }
    // In the flat form only hexagon ring edges remain; spokes and the whole
    // retired square fade out with the morph.
    if (!FM_RINGEDGE[i]) {
      alpha *= 1 - f;
      if (alpha * dim < 0.02) {
        edgeSkip[i] = 1;
        continue;
      }
    } else {
      alpha += (Math.min(1, 0.85 * boost) - alpha) * f;
    }
    alpha *= wireFade;
    // The cinch dims the outer cell and lifts every wire at its end.
    if (P[3] > 0 && Q[3] > 0) alpha *= cinchB.outer;
    alpha *= 1 + 0.5 * cinchLift;
    if (alpha < 0.02) {
      edgeSkip[i] = 1;
      continue;
    }
    edgeSkip[i] = 0;
    // Smooth inner/outer blend on w - no discrete pop as edges cross w=0.
    const m = Math.max(Math.max(0, Math.min(1, 0.5 + (P[3] + Q[3]) * 0.35)), f * 0.9);
    // Inside a token flicker each wire wavers on its own phase toward the
    // hot end of the palette, its white-hot core lit even while the rig
    // runs cool (./flicker `filamentWaver`). With no flicker `fw` is 0 and
    // every line below is the resting rig's own arithmetic.
    const fw = flick > 0 ? flick * filamentWaver(i, now) : 0;
    edgeMix[i] = Math.max(m, Math.min(1, fw * 0.8));
    edgeAlpha[i] = Math.min(1, alpha * (0.85 + 0.15 * m) * (1 + 0.85 * fw)) * dim;
    edgeCore[i] = (neon > 0.02 || fw > 0.08) && m > 0.5 ? 1 : 0;
    edgeCoreAlpha[i] = Math.min(1, alpha) * Math.max(neon, fw * 1.1) * 0.85 * dim;
    if (FM_RINGEDGE[i] && f > 0.01) {
      // The slow breath lifts the rings' own wires.
      const L = ringLight(sim.calm, (FM_FLAT[p] as FlatSlot).ri) * f * (1 - bird.show);
      if (L > 0.01) {
        edgeMix[i] = Math.min(1, (edgeMix[i] as number) + L);
        edgeAlpha[i] = Math.min(1, (edgeAlpha[i] as number) * (1 + 0.6 * L));
        if (!lightBg) {
          edgeCore[i] = 1;
          edgeCoreAlpha[i] = Math.max(edgeCoreAlpha[i] as number, Math.min(1, 0.75 * L));
        }
      }
    }
    edgeCool[i] = ck;
    // The flicker is filament, not floodlight: the halo mask's shares divide
    // the waver back out, so the blurred under-glow stays at the rig's own
    // level while the crisp wires dance.
    edgeHalo[i] = 1 / (1 + 0.85 * fw);
    edgeCoreHalo[i] = fw > 0 ? neon / Math.max(neon, fw * 1.1) : 1;
  }
  for (let i = 0; i < pts.length; i++) {
    const P = pts[i] as Pt;
    const slot = FM_FLAT[i] as FlatSlot;
    // The square's vertices vanish with the flat morph.
    // The crystal's sinking vertices fade with it; its apexes carry cool
    // cores and the halo.
    const apex = i === CR_LAYOUT.apexes[0] || i === CR_LAYOUT.apexes[1];
    const sink = !apex && slot.ri === 2;
    const fade = (slot.ri === 2 ? 1 - f : 1) * (sink ? 1 - ck : 1);
    const pulseK = 1 + cur.pulse * 0.6 * Math.max(0, Math.sin(now / 300 + i * 0.8));
    const m = Math.max(Math.max(0, Math.min(1, 0.5 + P[3] * 0.6)), f);
    dotMix[i] = m;
    dotR[i] = (2.1 + 0.7 * m) * pulseK * (size / 280);
    dotAlpha[i] =
      Math.min(1, Math.max(0.65, Math.min(1, 0.6 + (P[2] - 0.9) * 0.5)) * boost) *
      fade *
      dim *
      (1 + 0.4 * cinchLift);
    // A token flicker lights the dot cores too, weaker than the wires.
    const cored = (heatCore > 0.02 || flick > 0.2) && m > 0.4 && fade > 0.5;
    const apexCore = apex ? ck : 0;
    dotCore[i] = cored || apexCore > 0.02 ? 1 : 0;
    dotCoreAlpha[i] = Math.max(cored ? Math.max(heatCore, flick * 0.5) * fade : 0, apexCore * fade);
    // Same bargain as the edges: the flicker-lit part of a core is
    // crisp-pass only, so the halo mask takes the resting core's share.
    const coreA = dotCoreAlpha[i] as number;
    if (flick > 0 && coreA > 0) {
      const calmCore = heatCore > 0.02 && m > 0.4 && fade > 0.5 ? heatCore * fade : 0;
      dotCoreHalo[i] = Math.min(1, Math.max(calmCore, apexCore * fade) / coreA);
    } else {
      dotCoreHalo[i] = 1;
    }
    if (slot.ri < 2 && f > 0.01 && !lightBg) {
      const L = ringLight(sim.calm, slot.ri) * f * (1 - bird.show);
      if (L > 0.01) {
        dotCore[i] = 1;
        dotCoreAlpha[i] = Math.max(dotCoreAlpha[i] as number, Math.min(1, 0.85 * L));
      }
    }
    dotCool[i] = ck;
    dotHalo[i] = apex ? 1 - ck + ck * CR.apexGlow : 1 - ck;
  }
  // The cinch's centre and ring, under the wires.
  const cinchEnv = cinchF
    ? {
        ctx,
        frame: cinchF,
        k: cinchK,
        gate: sim.cinchGate,
        c,
        R0,
        size,
        pts,
        still: reduced,
        colors: { dim: dimRgbUse, bright: briRgb, boost },
      }
    : null;
  if (cinchEnv) drawCinchUnder(cinchEnv, cinchFlight.arrival);
  // The halo takes the stronger of the ember and the crystal's cool light;
  // a flicker is a filament on the wires, so only a whisper of it spills
  // here (./flicker `glowSpill`).
  const halo = Math.min(1.6, (Math.max(neon, ck * 0.55) + spill) * sim.haloBoost) * (1 - bird.show);
  if (halo > 0.02) {
    // The halo: every glow-contributing primitive into one mask, blurred
    // once, composited under the geometry. See ./glow for why this
    // reproduces the per-primitive shadow it replaces.
    sim.glow = ensureGlowBuffers(sim.glow, canvas.width, canvas.height);
    compositeNeonHalo(
      ctx,
      sim.glow,
      {
        dpr,
        blurPx: firstmateGlowBlurPx(halo, size, dpr),
        tint: fmMix(fmMixRgb(hotRgb, [255, 236, 200], 0.3), coolCoreRgb, ck * 0.7),
        alpha: Math.min(1, 0.9 * halo),
      },
      (mask) => paintPrimitives(mask, pts, null, 1 / FM_GLOW_SPLIT),
    );
  }
  paintPrimitives(
    ctx,
    pts,
    { dim: dimRgbUse, bright: briRgb, cool: coolRgb, coolCore: coolCoreRgb },
    1,
  );
  ctx.globalAlpha = 1;
  if (f > 0.01 && bird.show < 0.99) {
    drawRingLight(
      ctx,
      sim.calm,
      [FM_RINGS[0] as number[], FM_RINGS[1] as number[]],
      pts,
      f * (1 - bird.show),
      lightBg ? accRgb : coolRgb,
      lightBg ? accRgb : coolCoreRgb,
      size / 280,
    );
  }
  // The cinch's motes streaming in to the centre, under the eyes.
  if (cinchEnv) drawCinchOver(cinchEnv, cinchFlight.motes);

  if (bird.trick?.variant === "celebrate") {
    const burst = smooth(0.4, 0.9, bird.trick.p);
    ctx.save();
    ctx.globalAlpha *= bird.trick.k;
    drawSparkles(ctx, c, c - size * 0.18, burst, size * 0.27, glowRgb);
    ctx.restore();
  }

  if (notice.strength > 0.005) {
    // The notice ring: line-art like every garnish, kept inside the canvas.
    ctx.strokeStyle = fmRgbaOf(glowRgb, 0.6 * notice.strength);
    ctx.lineWidth = 1.4 * (size / 280);
    ctx.beginPath();
    ctx.arc(c, c, Math.min(size * 0.48, R * (1.1 + 0.65 * notice.spread)), 0, TAU);
    ctx.stroke();
  }

  // ---- the eyes: two soft lights floating in the inner cell ----
  // They share the wire color family (ember while hot).
  // A crystal keeps half the ember here and leans the light toward cool.
  const eyeBase: Rgb = fmMixRgb(fmMixRgb(accRgb, hotRgb, heatCore), coolRgb, 0.4 * ck);
  const eyeCol: Rgb = fmMixRgb(eyeBase, [255, 246, 230], Math.min(0.95, 0.45 + spill * 0.3));
  const eyeK = cur.eyeScale;
  const gxo = sim.eye.x * R * 0.1;
  const gyo = sim.eye.y * R * 0.08;
  // Parallax from the rotation keeps them inside the structure; it fades out
  // as the flat listening form takes over (the rings are a plane).
  const pxo = Math.sin(sim.a) * R * 0.05 * (1 - f);
  const pyo = Math.sin(sim.b * 0.8) * R * 0.04 * (1 - f);
  type EyeSpot = { side: number; x: number; y: number };
  const eyes: EyeSpot[] = [];
  for (const side of [-1, 1]) {
    const [x, y] = posePoint(c + side * R * 0.34 + gxo + pxo, c - R * 0.1 + gyo + pyo);
    eyes.push({ side, x, y });
  }
  const drawEye = (e: EyeSpot): void => {
    const lid = Math.max(sim.lid, e.side === 1 ? sim.wink : 0);
    const open = (1 - lid) * cur.eyeScale;
    const rw = R * 0.085 * eyeK;
    const light = dim;
    // Socket haze in the app background grounds the eye against the wires.
    const sg = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, rw * 3.2);
    sg.addColorStop(0, fmRgbaOf(bgRgb, 0.75 * (1 - bird.show)));
    sg.addColorStop(1, fmRgbaOf(bgRgb, 0));
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(e.x, e.y, rw * 3.2, 0, TAU);
    ctx.fill();
    ctx.lineCap = "round";
    if (sim.happy > 0.5) {
      // Happy: the light bends into a small upward arc.
      ctx.strokeStyle = fmRgbaOf(eyeCol, 0.95 * light);
      ctx.lineWidth = Math.max(1.4, rw * 0.5);
      ctx.beginPath();
      ctx.arc(e.x, e.y + rw * 0.7, rw * 1.15, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    } else if (open < 0.12) {
      ctx.strokeStyle = fmRgbaOf(eyeCol, 0.8 * light);
      ctx.lineWidth = Math.max(1.2, rw * 0.4);
      ctx.beginPath();
      ctx.moveTo(e.x - rw, e.y);
      ctx.lineTo(e.x + rw, e.y);
      ctx.stroke();
    } else {
      const rh = rw * 1.35 * Math.max(0.1, open);
      const glowR = rw * (2.1 + spill * 0.5);
      const eg = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, glowR);
      eg.addColorStop(0, fmRgbaOf(eyeCol, 0.95 * light));
      eg.addColorStop(0.45, fmRgbaOf(eyeBase, 0.5 * light));
      eg.addColorStop(1, fmRgbaOf(eyeBase, 0));
      ctx.fillStyle = eg;
      ctx.beginPath();
      ctx.arc(e.x, e.y, glowR, 0, TAU);
      ctx.fill();
      // The bright core leads the light along the gaze - the pupil of a
      // soft-light eye - by the configured fraction of the gaze offset.
      const lead = pointerSetup.pupilShift;
      ctx.fillStyle = fmRgbaOf([255, 248, 235], 0.95 * light);
      ctx.beginPath();
      ctx.ellipse(e.x + gxo * lead, e.y + gyo * lead, rw * 0.62, rh * 0.62, 0, 0, TAU);
      ctx.fill();
    }
  };

  // The bird has no eyes, and every idle show keeps it whole.
  if (bird.show < 0.99) for (const e of eyes) drawEye(e);
  ctx.globalAlpha = 1;
}

/**
 * Zoom and display changes alter sharpness without changing CSS size.
 * Resize the backing only; keep the ongoing pose, gaze and emotes.
 * Says whether it resized, which leaves the canvas blank.
 */
export function fitBacking(canvas: HTMLCanvasElement, size: number): boolean {
  const backing = Math.round(size * (window.devicePixelRatio || 1));
  if (canvas.width === backing && canvas.height === backing) return false;
  canvas.width = backing;
  canvas.height = backing;
  return true;
}
