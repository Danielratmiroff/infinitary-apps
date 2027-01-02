import type { MeteorFrame } from "../meteors";
import type { SupernovaFrame } from "../supernova";
import type { WarpFrame } from "../warp";
import { type FlockFrame, gatherCrewmate } from "./flock";
import { lightCrewmate, meteorCrewLights } from "./meteors";
import type { CrewmateFrame } from "./orbitFrame";
import { kickCrewmate } from "./supernova";
import { warpCrewmate } from "./warp";

/**
 * What the first mate's big fidgets do to the crew: every orbiting crewmate not
 * circling a program's mark rides the warp and joins the flock, the supernova
 * lights and kicks the same riders, and meteors light them.
 */
export function carryRiders(
  crew: readonly CrewmateFrame[],
  circling: { has(id: string): boolean },
  by: {
    flock: FlockFrame | null;
    warp: WarpFrame | null;
    supernova: SupernovaFrame | null;
    meteors: MeteorFrame | null;
  },
): void {
  const { flock, warp, supernova, meteors } = by;
  if (!flock && !warp && !supernova && !meteors) return;
  const riders = crew.filter(
    (f) => f.phase === "orbiting" && !circling.has(f.id) && (f.star ?? 0) < 0.5,
  );
  const lights = meteors ? meteorCrewLights(meteors) : [];
  for (const [i, f] of riders.entries()) {
    if (flock) gatherCrewmate(f, i, riders.length, flock);
    if (warp) warpCrewmate(f, i, riders.length, warp);
    if (supernova) kickCrewmate(f, supernova);
    if (meteors) lightCrewmate(f, meteors, lights);
  }
}
