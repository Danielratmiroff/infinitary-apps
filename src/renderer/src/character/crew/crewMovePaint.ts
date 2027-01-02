import { CREW_MOVE, easeMove } from "./crewMoves";
import {
  type MoveDot,
  type MoveSide,
  moveEnd,
  moveWires,
  ownLook,
  SOLID_RADIUS,
} from "./crewMoveWires";
import {
  birdInk,
  type CrewColors,
  crewmateLight,
  drawCrewBird,
  drawCrewmateHalo,
  drawCrewmateRings,
  mixRgb,
  openedWire,
  type Rgb,
  rgba,
  solidFor,
  WHITE_HOT,
  wingInk,
  wingSolidAt,
} from "./crewmate";
import type { CrewmateFrame, MoveFrame } from "./orbit";

const TAU = Math.PI * 2;

/** How much of the bird shows at a seat its crewmate is not whole in, so each half shows whose it is. */
const HALF_BIRD = 0.45;

/** One side of a crossing, from the frame of the seat it is drawn at: its wires sit in the bird's wing. */
export function moveSide(f: CrewmateFrame, colors: CrewColors): MoveSide {
  const wing = wingSolidAt(f);
  return {
    x: wing.x,
    y: wing.y,
    size: wing.r / SOLID_RADIUS,
    reach: f.size,
    alpha: f.alpha * f.unfold,
    depth: f.depth,
    work: f.work,
    strength: crewmateLight(colors, f.work, f.wait, f.captain, f.job).strength,
  };
}

/**
 * A crewmate whose work crosses to another group (docs/crew-orbits.md, "A
 * task that moves between computers"): its bird at each seat, half lit, and
 * its solid's wires on their way from one wing to the other. What its seats
 * say of it stays with them, each as far as its own look shows.
 */
export function drawCrewMove(
  near: CanvasRenderingContext2D,
  far: CanvasRenderingContext2D,
  move: MoveFrame,
  cx: number,
  cy: number,
  colors: CrewColors,
): void {
  const own = ownLook(move.draw);
  const { phase, crossAt } = move.draw.move;
  const { now, still } = move.draw;
  const end = easeMove(moveEnd(move.draw));
  const opened = still ? 1 : easeMove((now - crossAt) / CREW_MOVE.coolMs);
  for (const [f, look, shown] of [
    [move.src, own.src, phase === "landing" ? 1 - end : 1],
    [move.dst, own.dst, (phase === "returning" ? 1 - end : 1) * opened],
  ] as const) {
    const ctx = f.depth >= 0.5 ? near : far;
    const px = cx + f.x;
    const py = cy + f.y;
    drawCrewmateRings(ctx, { ...f, wait: (f.wait ?? 0) * look }, px, py, colors);
    const color = crewmateLight(colors, f.work, f.wait, f.captain, f.job).color;
    drawCrewmateHalo(ctx, color, 0.14 * f.work * look * f.alpha * f.unfold, f.size * 0.95, px, py);
    const half = f.alpha * shown * (HALF_BIRD + (1 - HALF_BIRD) * look);
    // At a seat it is not whole in, the bird rests: only what it leaves with or lands into works there.
    const bird = {
      ...f,
      alpha: half,
      work: f.work * look,
      wait: (f.wait ?? 0) * look,
      lift: (f.lift ?? 0) * look,
    };
    if (half > 0.005) drawCrewBird(ctx, bird, px, py, colors, now, false, false);
  }
  const bird = birdInk(colors);
  const rest = wingInk(bird, bird.plain);
  const hot = wingInk(bird, bird.hot);
  // On a light stage white is no light, so the accent keeps its own ink.
  const lifted =
    (colors.bg?.[0] ?? 0) > 128 ? colors.accent : mixRgb(colors.accent, WHITE_HOT, 0.5);
  const ink = (heat: number, glow: number): Rgb =>
    glow > 0 ? mixRgb(rest, lifted, glow) : mixRgb(rest, hot, heat);
  const { strokes, dots } = moveWires(solidFor(move.tier), {
    ...move.draw,
    src: moveSide(move.src, colors),
    dst: moveSide(move.dst, colors),
  });
  near.globalAlpha = far.globalAlpha = 1;
  near.lineCap = far.lineCap = "round";
  for (const stroke of strokes) {
    if (stroke.alpha <= 0.005) continue;
    const ctx = stroke.near ? near : far;
    ctx.strokeStyle = rgba(ink(stroke.heat, stroke.glow), Math.min(1, stroke.alpha * colors.boost));
    ctx.lineWidth = stroke.width;
    ctx.beginPath();
    const { a, b } = openedWire(stroke, stroke.glow);
    ctx.moveTo(cx + a.x, cy + a.y);
    ctx.lineTo(cx + b.x, cy + b.y);
    ctx.stroke();
  }
  // Corners in the wing are under a pixel, so those about as lit share one fill.
  const fills = new Map<string, MoveDot[]>();
  for (const dot of dots) {
    const light = Math.round(Math.min(1, dot.alpha * colors.boost) * 10) / 10;
    const key = `${dot.near ? "near" : "far"} ${rgba(ink(dot.heat, 0), light)}`;
    fills.set(key, [...(fills.get(key) ?? []), dot]);
  }
  for (const [key, alike] of fills) {
    const [layer, style] = key.split(" ") as [string, string];
    const ctx = layer === "near" ? near : far;
    ctx.fillStyle = style;
    ctx.beginPath();
    for (const { at, r } of alike) {
      ctx.moveTo(cx + at.x + r, cy + at.y);
      ctx.arc(cx + at.x, cy + at.y, r, 0, TAU);
    }
    ctx.fill();
  }
}
