import { describe, expect, it } from "vitest";
import { CREW_BEAT, wingLift } from "./crewLift";

// The captain's brief: workers ease into a wing lift lasting 270 ms on each existing 900 ms seeded tick.
describe("wingLift", () => {
  it("lifts for 270 ms of each 900 ms tick, peaking mid-lift and resting after", () => {
    expect(CREW_BEAT.periodMs * CREW_BEAT.share).toBeCloseTo(270, 9);
    expect(wingLift(1, 0, 0)).toBe(0);
    expect(wingLift(1, 0, 135)).toBeCloseTo(1, 9);
    expect(wingLift(1, 0, 270)).toBeCloseTo(0, 9);
    expect(wingLift(1, 0, 600)).toBe(0);
    expect(wingLift(1, 0, 900 + 135)).toBeCloseTo(1, 9);
  });

  it("eases rather than jumps: a quarter of the way up is half the lift", () => {
    expect(wingLift(1, 0, 67.5)).toBeCloseTo(0.5, 9);
  });

  it("shifts each crewmate's beat by its seed and scales with how busy it is", () => {
    expect(wingLift(1, 0.5, 450 + 135)).toBeCloseTo(1, 9);
    expect(wingLift(1, 0.5, 135)).toBe(0);
    expect(wingLift(0.5, 0, 135)).toBeCloseTo(0.5, 9);
  });

  it("never lifts an idle crewmate", () => {
    for (let t = 0; t < 900; t += 30) expect(wingLift(0, 0.3, t)).toBe(0);
    expect(wingLift(0.05, 0, 135)).toBe(0);
  });
});
