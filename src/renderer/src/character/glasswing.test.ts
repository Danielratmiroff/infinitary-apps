import { describe, expect, it } from "vitest";
import {
  BEADS,
  bell,
  birdPose,
  GLASSWING,
  GLASSWING_UNIT,
  HOLE,
  LISTEN_SETTLE_S,
  SHELL,
  STARS,
  THREADS,
} from "./glasswing";
import { EMOTE_DURATION_MS } from "./machine";

const rest = { time: 0, listen: 0, work: 0, hello: null, lit: 0, gaze: { x: 0, y: 0 }, clock: 0 };

// The approved Glasswing card: art centre (512,233) and radius 146 map to 50 units of the 300-unit stage.
describe("Glasswing geometry", () => {
  it("maps the measured body radius to 50 of the 300 stage units", () => {
    expect(GLASSWING.center).toEqual([512, 233]);
    expect(GLASSWING.radius * GLASSWING_UNIT).toBeCloseTo(50, 9);
    expect(GLASSWING.stageUnits).toBe(300);
  });

  it("keeps the measured mesh: 202 stars joined by 226 threads, inside a rim with a crescent hole", () => {
    expect(STARS).toHaveLength(202);
    expect(THREADS).toHaveLength(226);
    for (const [a, b] of THREADS) {
      expect(a).toBeLessThan(STARS.length);
      expect(b).toBeLessThan(STARS.length);
    }
    expect(SHELL.length).toBeGreaterThan(200);
    expect(HOLE.length).toBeGreaterThan(60);
    expect(BEADS.length).toBeGreaterThan(0);
  });
});

describe("birdPose", () => {
  it("breathes on a 4.8 s cycle and tilts only the listening bird", () => {
    expect(birdPose({ ...rest, time: 1.2 }).wing).toBeCloseTo(0.11, 9);
    expect(birdPose(rest).theta).toBe(0);
    expect(birdPose({ ...rest, listen: 1 }).theta).toBeCloseTo(0.066, 9);
  });

  it("settles over 350 ms", () => {
    expect(LISTEN_SETTLE_S).toBe(0.35);
  });

  it("lifts the crescent and rim while working", () => {
    const p = birdPose({ ...rest, work: 1, clock: Math.PI / 8.8 });
    expect(p.wing).toBeCloseTo(0.54 + 0.35, 9);
    expect(p.ty).toBeCloseTo(4 - 9, 9);
    expect(p.work).toBe(1);
  });

  it("ends working motion with the listening settle, whatever working posture is left", () => {
    const clock = Math.PI / 8.8;
    const settled = birdPose({ ...rest, listen: 1, work: 0.35, clock });
    expect(settled).toEqual(birdPose({ ...rest, listen: 1, work: 0, clock }));
    const halfway = birdPose({ ...rest, listen: 0.5, work: 1, clock });
    expect(halfway.work).toBeCloseTo(0.5, 9);
    expect(halfway.ty).toBeCloseTo(0.5 * (4 - 9), 9);
  });

  it("carries the flicker through without moving the bird", () => {
    expect(birdPose({ ...rest, flick: 0.8 }).flick).toBe(0.8);
    expect({ ...birdPose({ ...rest, flick: 0.8 }), flick: 0 }).toEqual(birdPose(rest));
  });

  it("jumps then bows through a 2.1 s hello", () => {
    expect(EMOTE_DURATION_MS.greet / 1000).toBe(2.1);
    const top = birdPose({ ...rest, hello: 0.61 });
    const bow = birdPose({ ...rest, hello: 1.42 });
    expect(top.ty).toBeLessThan(-40);
    expect(top.wing).toBeGreaterThan(1);
    expect(bow.ty).toBeGreaterThan(10);
    expect(bow.theta).toBeLessThan(-0.15);
    expect(birdPose({ ...rest, hello: 2.1 }).ty).toBeCloseTo(0, 9);
  });

  it("eases a bell to zero at both ends", () => {
    expect(bell(0.17, 1.05, 0.17)).toBe(0);
    expect(bell(0.17, 1.05, 1.05)).toBeCloseTo(0, 9);
    expect(bell(0.17, 1.05, 0.61)).toBeCloseTo(1, 9);
  });
});
