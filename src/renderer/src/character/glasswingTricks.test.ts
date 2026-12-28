import { describe, expect, it } from "vitest";
import { CrewOrbit } from "./crew/orbit";
import {
  BIRD_TRICK_MS,
  type BirdTrick,
  type FoldPoint,
  fallingStar,
  foldVertices,
  paperBird,
  ribbonBird,
  trickPose,
} from "./glasswingTricks";

// The desktop bird previews specify how long each trick plays and when it lands.
const at = (variant: BirdTrick, t: number) => trickPose({ variant, t, k: 1 }, 0);

describe("Glasswing tricks", () => {
  it("runs each desktop trick for its preview length", () => {
    expect(BIRD_TRICK_MS).toEqual({
      fold: 4800,
      catchstar: 5400,
      ribbon: 6200,
      cygnus: 5400,
      murmuration: 6200,
      preen: 2300,
    });
  });

  it("holds the whole paper bird of 16 points from 1.76 to 3.04 s and is the bird again by 4.8 s", () => {
    expect(paperBird(2.4)).toHaveLength(16);
    expect(at("fold", 1.76).fold).toBe(1);
    expect(at("fold", 3.04).fold).toBe(1);
    expect(at("fold", 1.2).fold).toBeLessThan(1);
    expect(at("fold", 3.8).fold).toBeLessThan(1);
    expect(at("fold", 4.8).fold).toBe(0);
  });

  // The approved player moves each point from its place on the bird to the figure as the fold gathers.
  it("moves a point from its place on the bird towards the figure as the fold gathers", () => {
    const figure: FoldPoint[] = [[426, 266, 1]];
    // The first point starts on the outline at (326,166).
    expect(foldVertices(figure, 0)).toEqual([[326, 166, 1]]);
    expect(foldVertices(figure, 0.5)).toEqual([[376, 216, 1]]);
    expect(foldVertices(figure, 1)).toEqual([[426, 266, 1]]);
  });

  it("brings the falling star to the raised tip at 1.42 s", () => {
    const { x, y } = fallingStar(1.42);
    expect([x, y]).toEqual([283, 122]);
    expect(fallingStar(5.4).alpha).toBe(0);
  });

  it("flies two loops and closes the infinity sign over the perch at 4.79 s", () => {
    expect(at("ribbon", 4.79).phase).toBeCloseTo(2 * Math.PI, 6);
    // Halfway round the sign the flying bird crosses the middle, where it started.
    const [x, y] = ribbonBird(1, Math.PI);
    expect(x).toBeCloseTo(512, 6);
    expect(y).toBeCloseTo(233, 6);
  });

  it.each([
    ["fold", 4.8],
    ["catchstar", 5.4],
    ["ribbon", 6.2],
  ] as const)("leaves the %s trick's pose at rest when it ends", (variant, end) => {
    const pose = at(variant, end);
    for (const key of ["fold", "travel", "star", "wing", "ty", "theta"] as const)
      expect(pose[key], key).toBeCloseTo(0, 6);
    expect(pose.scale).toBe(1);
  });
});

// The murmuration preview puts the crew on one bird for a single wingbeat.
it("lifts the wing rider, leaves the rim in place and releases every rider to its own orbit", () => {
  const orbit = new CrewOrbit(0, undefined, () => 0.5);
  for (const id of ["layout", "calendar", "search", "notes"]) orbit.spawn(id, "working", 0);
  for (let t = 0; t <= 4000; t += 16) orbit.update(t);
  const positions = (p: number, k = 1, settled = false) =>
    orbit
      .update(4000, settled, 0, null, null, null, { p, k, size: 300 })
      .crew.map(({ x, y }) => [x, y]);
  const seats = positions(0);
  const down = positions(0.39);
  const up = positions(0.52);
  expect(up).toHaveLength(4);
  expect(up[0]?.[1]).toBeLessThan(down[0]?.[1] as number);
  expect(up.slice(1)).toEqual(down.slice(1));
  expect(positions(0.66)).toEqual(down);
  expect(positions(1)).toEqual(seats);
  expect(positions(0.52, 0)).toEqual(seats);
  expect(positions(0.52, 1, true)).toEqual(positions(0, 1, true));
});
