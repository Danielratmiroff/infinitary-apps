import { describe, expect, it } from "vitest";
import {
  BIRD_TRICK_MS,
  type BirdTrick,
  fallingStar,
  foldCube,
  NO_TRICK,
  ribbonBird,
  trickPose,
} from "./glasswingTricks";

// The accepted Glasswing card's three idle tricks. Its lengths and moments are typed from that card.
const at = (variant: BirdTrick, t: number) => trickPose({ variant, t, k: 1 }, 0);

describe("Glasswing tricks", () => {
  it("runs the fold, the star catch and the ribbon flight for the card's lengths", () => {
    expect(BIRD_TRICK_MS).toEqual({ fold: 4800, catchstar: 5400, ribbon: 6200 });
  });

  it("holds the whole tesseract of 16 vertices from 1.76 to 3.04 s and is the bird again by 4.8 s", () => {
    expect(foldCube(2.4)).toHaveLength(16);
    expect(at("fold", 1.76).fold).toBe(1);
    expect(at("fold", 3.04).fold).toBe(1);
    expect(at("fold", 1.2).fold).toBeLessThan(1);
    expect(at("fold", 3.8).fold).toBeLessThan(1);
    expect(at("fold", 4.8).fold).toBe(0);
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
      expect(pose[key], key).toBeCloseTo(NO_TRICK[key], 6);
    expect(pose.scale).toBe(1);
  });
});
