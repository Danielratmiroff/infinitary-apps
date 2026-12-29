import { GLASSWING, HOLE, STARS, THREADS } from "./glasswing";
import { CRESCENT_KNOTS, RIM_KNOTS } from "./glasswingData";

// The first mate and its crew as small still drawings: Settings' device map, the mark beside each reply,
// the first-run cards' still pictures and the Wrapped crew orbit (docs/renderer.md, "Small birds").
// Each is an SVG path in the art's own units, which a canvas reads through `Path2D`, so every surface
// shares one silhouette with the live bird.

type Knots = readonly number[];

const round = (n: number): number => Math.round(n * 10) / 10;

/** One closed contour: the curve `./glasswing` samples through the same knots, as cubic Béziers. */
function loop(knots: Knots): string {
  const n = knots.length / 2;
  const at = (i: number, axis: 0 | 1): number => knots[((i + n) % n) * 2 + axis] as number;
  const pull = (i: number, axis: 0 | 1): number => (at(i + 1, axis) - at(i - 1, axis)) / 6;
  let d = `M${at(0, 0)} ${at(0, 1)}`;
  for (let i = 0; i < n; i++) {
    const points = [
      [at(i, 0) + pull(i, 0), at(i, 1) + pull(i, 1)],
      [at(i + 1, 0) - pull(i + 1, 0), at(i + 1, 1) - pull(i + 1, 1)],
      [at(i + 1, 0), at(i + 1, 1)],
    ];
    d += `C${points.map(([x, y]) => `${round(x as number)} ${round(y as number)}`).join(" ")}`;
  }
  return `${d}Z`;
}

/** The outline and the open wing. Filled even-odd, it is the solid bird. */
export const BIRD_PATH = loop(RIM_KNOTS) + loop(CRESCENT_KNOTS);

/** The crewmate's shape inside the open wing: a tetrahedron's six edges, as lines. */
export const BIRD_SOLID_PATH = "M527 304L550 252L597 286L567 318L527 304L597 286";
/** Its pen, in art units. */
export const BIRD_SOLID_PEN = 10;

/** The outline from tail to beak, in art units: a mark's width is this many. */
export const BIRD_WIDTH = 458;

/** The transform that sets the bird's body on `x`, `y`, `width` wide, its beak turned by `turn` degrees. */
export function birdAt(x: number, y: number, width: number, turn = 0): string {
  const [cx, cy] = GLASSWING.center;
  const tip = turn ? ` rotate(${turn})` : "";
  return `translate(${x} ${y})${tip} scale(${width / BIRD_WIDTH}) translate(${-cx} ${-cy})`;
}

/** Whether a point is in the open wing, where the mesh has no threads. */
function inWing(x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = HOLE.length - 1; i < HOLE.length; j = i++) {
    const [ax, ay] = HOLE[i] as (typeof HOLE)[number];
    const [bx, by] = HOLE[j] as (typeof HOLE)[number];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

/** The mesh as two paths: its threads, and its points as dots for a round pen to draw. */
export function birdMesh(): { threads: string; stars: string } {
  const star = (i: number) => STARS[i] as (typeof STARS)[number];
  const threads = THREADS.filter(([a, b]) => {
    const [ax, ay] = star(a);
    const [bx, by] = star(b);
    return ![0.25, 0.5, 0.75].some((k) => inWing(ax + (bx - ax) * k, ay + (by - ay) * k));
  }).map(([a, b]) => `M${star(a)[0]} ${star(a)[1]}L${star(b)[0]} ${star(b)[1]}`);
  return {
    threads: threads.join(""),
    stars: STARS.map(([x, y]) => `M${x} ${y}h0`).join(""),
  };
}
