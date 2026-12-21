// The crew birds' wing lift (docs/renderer.md, "The crew"): an active worker lifts its wing, tips and
// rises a little on each beat of the working tick, the same 900 ms tick that once walked a filament
// along the solid's edges, each crewmate on its own seeded phase. Idle crewmates glide and never lift.
// The orbit frame carries the result as `lift`, so the painter and the phones draw the same beat.

/** The working tick: one beat per period, the lift filling the first share of it (270 ms of 900). */
export const CREW_BEAT = { periodMs: 900, share: 0.3 } as const;

/** The wing's lift at `nowMs` for a crewmate working at `work` (0..1) on `seed`: eased up and back, 0..1. */
export function wingLift(work: number, seed: number, nowMs: number): number {
  if (work <= 0.05) return 0;
  const cycle = nowMs / CREW_BEAT.periodMs + seed;
  const phase = cycle - Math.floor(cycle);
  if (phase >= CREW_BEAT.share) return 0;
  return Math.sin((phase / CREW_BEAT.share) * Math.PI) ** 2 * Math.min(1, work);
}
