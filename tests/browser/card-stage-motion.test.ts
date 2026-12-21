import { afterEach, expect, test, vi } from "vitest";
import { commands } from "vitest/browser";
import sources from "../../src/shared/appParts.generated.json" with { type: "json" };

/**
 * The approved Glasswing card on the embedded card stage, moving: the lone crewmate lifts its wing on the
 * seeded tick, and the send-off keeps the first mate and the crew on separate painted layers. Each test
 * mounts the bundled stage part on a page of its own, as a card carries it.
 */

afterEach(() => {
  vi.restoreAllMocks();
});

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

// The approved card: active workers lift the wing for 270 ms on each 900 ms seeded tick and ease back. The stage
// runs here on a clock the test owns, so every frame is read at a chosen time: one beat finds when the silhouette
// is most lifted, and the next beats must be lifted at that offset, whole again half a beat later, and whole at
// the return, whatever the host's frame rate.
test("the stage crewmate lifts its wing on each 900 ms beat and the mark returns each time", async () => {
  await commands.emulateReducedMotion("no-preference");
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  let fake = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => fake);
  let queue: FrameRequestCallback[] = [];
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
    queue.push(cb);
    return queue.length;
  });
  const mark = mountStage("crewmate");
  const STEP = 15;
  const tick = () => {
    fake += STEP;
    const due = queue;
    queue = [];
    for (const cb of due) cb(fake);
  };
  for (let i = 0; i < 5 && mark.querySelectorAll("canvas").length === 0; i++) tick();
  const canvas = mark.querySelector("canvas") as HTMLCanvasElement;
  expect(canvas).not.toBeNull();
  const BEAT = 900 / STEP;
  const ink: number[] = [];
  for (let i = 0; i < BEAT * 4; i++) {
    tick();
    ink.push(opaque(canvas));
  }
  const first = ink.slice(0, BEAT);
  const rest = Math.max(...first);
  const peak = first.indexOf(Math.min(...first));
  // The lifted wing takes about 1.8 % off the silhouette at the beat's peak.
  expect(first[peak] as number).toBeLessThan(rest * 0.99);
  for (let beat = 1; beat < 4; beat++) {
    const at = (offset: number) => ink[beat * BEAT + ((peak + offset) % BEAT)] as number;
    expect(at(0), `beat ${beat} peak`).toBeLessThan(rest * 0.99);
    // Half a beat on the wing is down again: the mark is whole, and so is the return after the 270 ms lift.
    expect(at(BEAT / 2), `beat ${beat} rest`).toBeGreaterThan(rest * 0.995);
    expect(at(BEAT / 2 + 10), `beat ${beat} return`).toBeGreaterThan(rest * 0.995);
  }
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
