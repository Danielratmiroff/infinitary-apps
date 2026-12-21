import { expect, test, vi } from "vitest";
import { commands } from "vitest/browser";
import { wingLift } from "../../src/renderer/src/character/crew/crewLift";
import sources from "../../src/shared/appParts.generated.json" with { type: "json" };

/**
 * The approved Glasswing card on the embedded card stage, moving: the lone crewmate lifts its wing on the
 * seeded tick, and the send-off keeps the first mate and the crew on separate painted layers. Each test
 * mounts the bundled stage part on a page of its own, as a card carries it.
 */

/** Opaque pixels on a canvas: the wing's lift tips the mark and takes pixels off its silhouette. */
function opaque(canvas: HTMLCanvasElement): number {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No 2D canvas");
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let n = 0;
  for (let k = 3; k < data.length; k += 4) if ((data[k] as number) > 128) n++;
  return n;
}

function mountStage(kind: string): HTMLElement {
  const style = document.createElement("style");
  style.textContent = sources.stage.style;
  document.head.append(style);
  const wrap = document.createElement("div");
  wrap.style.cssText =
    "--bg-0:#05070d;--fg-3:#5d6884;--accent:#7fdcff;--wire-hot:#ffa257;background:#05070d;padding:16px";
  const mark = document.createElement("div");
  mark.dataset.infStage = kind;
  mark.style.cssText = "width:140px;height:140px";
  wrap.append(mark);
  document.body.append(wrap);
  const script = document.createElement("script");
  script.textContent = sources.stage.script;
  document.body.append(script);
  return mark;
}

// The approved card: active workers lift the wing on the seeded 900 ms tick and ease back. The stage seeds its
// crewmate from Math.random, so a fixed source makes the beat known and the lone mark's silhouette is read
// against it across three beats.
test("the stage crewmate lifts its wing on the seeded beat and the mark returns each time", async () => {
  await commands.emulateReducedMotion("no-preference");
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  const mark = mountStage("crewmate");
  await expect.poll(() => mark.querySelectorAll("canvas").length).toBe(1);
  const canvas = mark.querySelector("canvas") as HTMLCanvasElement;
  const lifted: number[] = [];
  const rest: number[] = [];
  await new Promise<void>((done) => {
    const t0 = performance.now();
    const step = () => {
      const now = performance.now();
      const lift = wingLift(1, 500, now);
      if (lift > 0.7) lifted.push(opaque(canvas));
      else if (lift === 0) rest.push(opaque(canvas));
      if (now - t0 < 2800) requestAnimationFrame(step);
      else done();
    };
    requestAnimationFrame(step);
  });
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  expect(lifted.length).toBeGreaterThan(4);
  expect(rest.length).toBeGreaterThan(30);
  // The lifted wing takes about 1.8 % off the silhouette; the resting mark is whole again after each beat.
  expect(mean(lifted)).toBeLessThan(mean(rest) * 0.99);
  expect(Math.max(...rest) - Math.min(...rest)).toBeLessThan(mean(rest) * 0.01);
});

test("the send-off stage keeps the first mate and the crew on separate painted layers", async () => {
  await commands.emulateReducedMotion("reduce");
  const mark = mountStage("sendoff");
  await expect.poll(() => mark.querySelectorAll("canvas").length).toBe(3);
  const layers = [...mark.querySelectorAll("canvas")].sort(
    (a, b) => Number(a.style.zIndex) - Number(b.style.zIndex),
  ) as HTMLCanvasElement[];
  const [far, firstmate, near] = layers as [
    HTMLCanvasElement,
    HTMLCanvasElement,
    HTMLCanvasElement,
  ];
  await expect
    .poll(() => opaque(firstmate), { message: "first mate layer empty" })
    .toBeGreaterThan(150);
  await expect
    .poll(() => opaque(far) + opaque(near), { message: "crew layers empty" })
    .toBeGreaterThan(100);
});
