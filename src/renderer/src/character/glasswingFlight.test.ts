import { describe, expect, it } from "vitest";
import { writeStormHome } from "./flightSky";
import { type FlightShow, flightPose } from "./glasswingFlight";

// The approved Flight design: the bird leaves its perch, flies one loop beside the show and lands on
// the perch again, and an interruption takes it straight home.
const SHOWS: FlightShow[] = [
  "orion",
  "dipper",
  "saturn",
  "galaxy",
  "algol",
  "blackhole",
  "tunnel",
  "sphere",
  "corkscrew",
  "shower",
  "storm",
  "fireball",
];

const PERCHED = { x: 0, y: 0, theta: 0, scale: 1, wing: 0 };
const offPerch = (show: FlightShow, p: number, k = 1) => {
  const pose = flightPose(show, p, k);
  return Object.entries(PERCHED).map(([key, rest]) =>
    Math.abs(pose[key as keyof typeof PERCHED] - rest),
  );
};

describe("Flight shows", () => {
  it.each(SHOWS)("%s starts and ends on the perch and flies in between", (show) => {
    expect(Math.max(...offPerch(show, 0))).toBeLessThan(1e-9);
    expect(Math.max(...offPerch(show, 1))).toBeLessThan(1e-9);
    expect(Math.max(...offPerch(show, 0.5))).toBeGreaterThan(20);
  });

  it.each(SHOWS)("%s is on the perch once an interruption has taken all of it", (show) => {
    expect(Math.max(...offPerch(show, 0.5, 0))).toBeLessThan(1e-9);
  });

  // A jump would read as a cut: at 60 frames a second the shortest show has 312 frames.
  it.each(SHOWS)("%s never jumps between two frames", (show) => {
    let longest = 0;
    for (let i = 1; i <= 312; i++) {
      const [a, b] = [flightPose(show, (i - 1) / 312, 1), flightPose(show, i / 312, 1)];
      longest = Math.max(longest, Math.hypot(b.x - a.x, b.y - a.y));
    }
    expect(longest).toBeLessThan(15);
  });
});

// The meteor storm's stars land on the bird, which flies while they fall.
it("lands the storm's stars on the bird where it flies, turned and sized with it", () => {
  const home = new Float64Array(32);
  // The first light sits on the outline at (326,166), 186 left of the art's middle and 67 above it.
  writeStormHome({ x: 0, y: 0, theta: 0, z: 1 }, home);
  expect([home[0], home[1]]).toEqual([-186, -67]);
  writeStormHome({ x: 10, y: 20, theta: Math.PI / 2, z: 0.5 }, home);
  expect(home[0]).toBeCloseTo(43.5, 6);
  expect(home[1]).toBeCloseTo(-73, 6);
});
