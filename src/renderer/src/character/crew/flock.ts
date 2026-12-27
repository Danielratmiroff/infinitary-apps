import { birdScale, flockPoint } from "../glasswing";
import { flockGather } from "../glasswingMoments";
import type { CrewmateFrame } from "./orbitFrame";

export type FlockFrame = { p: number; k: number; size: number };

// Read the actual pose, including its fade on interruption. Recomputing from
// the fidget clock would send the crew home before the outline lets go.
export const crewFlock: { current: FlockFrame | null } = { current: null };

export function gatherCrewmate(
  f: CrewmateFrame,
  i: number,
  count: number,
  flock: FlockFrame,
): void {
  const k = flockGather(flock.p) * flock.k;
  if (k <= 0) return;
  const wingCount = Math.floor(count / 4);
  const wing = i < wingCount;
  const u = wing ? (i + 0.5) / wingCount : (i - wingCount + 0.5) / (count - wingCount);
  const [x, y] = flockPoint(u, wing, flock.p);
  const z = birdScale(flock.size);
  const dx = x * z - f.x;
  const dy = y * z - f.y;
  const arc = Math.sin(k * Math.PI) * 0.34;
  f.x += k * dx - arc * dy;
  f.y += k * dy + arc * dx;
  f.depth += k * (1 - f.depth);
  f.size *= 1 - k * 0.52;
  f.flock = k;
}
