import { clamp01, easeInOut, TAU } from "./face";

// Algol, the Demon Star: two stars eclipsing each other every 2.87 days.
// The pair turns on an orbit around its midpoint seen almost edge on, one
// passes in front of the other twice a turn, and the star behind fades while
// it is covered - the wink the star is named for.
//
// Honesty notes: Algol's real dip is about 1.3 magnitudes; here the light
// drops by about a third, and two orbits stand in for the 2.87 day period.

export const ALGOL = {
  /** Orbits over the hold. */
  orbits: 2,
  /** Orbit semi-major axis, in units of R. */
  sep: 0.34,
  /** Minor over major of the orbit on screen: almost edge on. */
  flatten: 0.22,
  /** How much of the whole character's light an eclipse takes. */
  dip: 0.35,
  /** How much of the covered star's light an eclipse takes. */
  cover: 0.8,
  /** The orbit's height above the center, in units of R: the phones' eyes rest there, and ./flightSky takes it back out. */
  eyeRise: 0.1,
} as const;

/** The orbit's phase at emote progress `et`: eased in and out, `orbits` turns over the hold. */
export const algolPhase = (et: number): number =>
  easeInOut(clamp01((et - 0.1) / 0.8)) * TAU * ALGOL.orbits;

/** How aligned the pair is along the line of sight: 1 at mid-eclipse, 0 at quadrature. */
export const algolAlignment = (phase: number): number =>
  Math.max(0, 1 - Math.abs(Math.cos(phase)) * 3) ** 2;

/** The whole character's light this frame, 1 = full, for envelope `k`. */
export const algolDim = (k: number, et: number): number =>
  1 - ALGOL.dip * algolAlignment(algolPhase(et)) * easeInOut(clamp01(k));

export type AlgolEye = {
  x: number;
  y: number;
  /** Size factor: the nearer star of the pair reads a touch larger. */
  depthMul: number;
  /** Light factor: the covered star fades. */
  alpha: number;
  /** Draw order: larger is nearer the viewer and painted last. */
  z: number;
};

/**
 * Where a star of the pair goes during the emote: from its resting `base` onto the
 * orbit by the envelope. `side` is -1 for the fainter star and 1 for the brighter,
 * half a turn apart. Outside the emote (k ~ 0) the base comes back unchanged.
 */
export function algolEye(
  k: number,
  side: number,
  base: readonly [number, number],
  c: number,
  R: number,
  et: number,
): AlgolEye {
  if (k <= 0.001) return { x: base[0], y: base[1], depthMul: 1, alpha: 1, z: 0 };
  const e = easeInOut(clamp01(k));
  const phase = algolPhase(et);
  const front = Math.sin(phase) * side;
  const ox = c + Math.cos(phase) * ALGOL.sep * R * side;
  const oy = c - ALGOL.eyeRise * R + Math.sin(phase) * ALGOL.sep * R * ALGOL.flatten * side;
  const align = algolAlignment(phase);
  return {
    x: base[0] + (ox - base[0]) * e,
    y: base[1] + (oy - base[1]) * e,
    depthMul: 1 + 0.12 * front * e,
    alpha: 1 - (front < 0 ? ALGOL.cover * align * e : 0),
    z: front * e,
  };
}
