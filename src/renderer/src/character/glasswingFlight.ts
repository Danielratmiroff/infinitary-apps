// The Flight shows: Glasswing stays the body of the twelve space, warp and meteor fidgets, flying
// beside or inside the figure its lights draw (./flightSky). This module owns where the bird is and
// how it carries itself. Offsets are in the measured art's units (./glasswing).

import { TAU } from "./face";
import { FOLD_PILOTS, type Pt, smooth, span } from "./glasswingTricks";
import { type MeteorVariant, meteorBody } from "./meteors";
import type { WarpVariant } from "./warp";

export type ChartShow = "orion" | "dipper" | "saturn" | "galaxy" | "algol" | "blackhole";
export type FlightShow = ChartShow | WarpVariant | MeteorVariant;

type Path = {
  /** The middle of the bird's loop, off its perch, and the loop's half axes. */
  x: number;
  y: number;
  dx: number;
  dy: number;
  /** The bird's size there: it stays whole inside its own canvas at the far end of every loop. */
  scale: number;
};
const CHART: Path = { x: 188, y: -32, dx: 44, dy: 90, scale: 0.81 };
const WARP: Path = { x: 58, y: 0, dx: 165, dy: 87, scale: 0.7 };
const METEOR: Path = { x: 37, y: 88, dx: 114, dy: 50, scale: 0.855 };

const PATHS: Record<FlightShow, Path> = {
  orion: CHART,
  dipper: { ...CHART, y: 42 },
  saturn: { ...CHART, y: 5, dy: 114 },
  galaxy: { ...CHART, y: 16 },
  algol: CHART,
  blackhole: { ...CHART, y: -72 },
  tunnel: WARP,
  sphere: { ...WARP, x: 24, dx: 69, dy: 46 },
  corkscrew: WARP,
  shower: METEOR,
  storm: METEOR,
  fireball: METEOR,
};

export const isFlight = (name: string | null | undefined): name is FlightShow =>
  name != null && Object.hasOwn(PATHS, name);

/** One trip round the loop, radians, at progress `p`. */
export const flightPhase = (p: number): number => TAU * smooth(0.09, 0.91, p);

export type FlightPose = {
  /** 0 on the perch, 1 in the show. */
  amount: number;
  x: number;
  y: number;
  theta: number;
  scale: number;
  wing: number;
};

/** The bird at progress `p`; `k` is how much of the show is left once something interrupts it. */
export function flightPose(show: FlightShow, p: number, k: number): FlightPose {
  const amount = k * span(0, 0.26, 0.74, 1, p);
  const path = PATHS[show];
  const phase = flightPhase(p);
  let x = path.x - path.dx * Math.cos(phase);
  let y = path.y + path.dy * Math.sin(phase + 0.53);
  let theta = -0.12 + 0.17 * Math.sin(phase - 0.85);
  let scale = path.scale;
  switch (show) {
    case "orion":
      theta += 0.13 * Math.sin(phase * 1.7);
      break;
    case "saturn":
      // Banks along the near ring.
      y = path.y - path.dy * Math.sin(phase - 0.34);
      theta = -0.2 + 0.17 * Math.cos(phase - 0.5);
      break;
    case "galaxy":
      theta -= 0.19 * Math.cos(phase);
      break;
    case "algol":
      x += 18 * Math.sin(2 * phase);
      theta += 0.125 * Math.sin(2 * phase);
      break;
    case "blackhole":
      theta -= 0.18;
      break;
    case "sphere":
      scale -= 0.17 * Math.sin(phase / 2);
      break;
    case "corkscrew":
      // The crew's helix starts 64 px behind the middle, so the bird leads from ahead of it.
      x = 18 + 222 * smooth(0.18, 0.83, p);
      y = 98 * Math.sin(1.65 * phase);
      theta = 0.36 * Math.cos(1.65 * phase);
      break;
    case "shower": {
      // The raised tip follows the brightest streak down, comes up, and dips once for the wish.
      const { wish } = meteorBody(show, p);
      theta += 0.12 * span(0.44, 0.52, 0.52, 0.66, p) - 0.1 * span(0.54, 0.65, 0.65, 0.69, p);
      theta -= 0.2 * wish;
      y += 16 * wish;
      break;
    }
    case "fireball":
      theta += 0.27 * (smooth(0.19, 0.62, p) - 0.5);
      y += 48 * smooth(0.4, 0.6, p);
      break;
  }
  return {
    amount,
    x: x * amount,
    y: y * amount,
    theta: theta * amount,
    scale: 1 - (1 - scale) * amount,
    wing: amount * (0.43 + 0.4 * Math.sin(2 * phase - 1.6)),
  };
}

/** The open wing's middle in the art: the lights leave from here first and the storm lands here first. */
const WING: Pt = [558, 288];
const order = FOLD_PILOTS.map((_, i) => i).sort((a, b) => fromWing(a) - fromWing(b));
function fromWing(i: number): number {
  const [x, y] = FOLD_PILOTS[i] as Pt;
  return Math.hypot(x - WING[0], y - WING[1]);
}
/** The sixteen lights the outline lends the sky, by their distance from the wing: ids in order, and each id's rank. */
export const LIGHTS = {
  order,
  rank: FOLD_PILOTS.map((_, i) => order.indexOf(i)),
};
