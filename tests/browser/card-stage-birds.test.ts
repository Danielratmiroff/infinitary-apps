import { expect, test } from "vitest";
import { commands } from "vitest/browser";
import sources from "../../src/shared/appParts.generated.json" with { type: "json" };

/**
 * The approved Glasswing card: the embedded card stage draws the first mate and the crewmate as the
 * birds, in both themes. This runs the bundled stage part exactly as a card carries it (the
 * generated `stage` script and style), under reduced motion so each mark draws its one settled frame.
 */

/** Lit pixels of a mark's canvas and their mean brightness, composited over the theme's ground. */
function inkOf(host: Element, ground: number): { count: number; mean: number } {
  let count = 0;
  let sum = 0;
  for (const canvas of host.querySelectorAll("canvas")) {
    const ctx = canvas.getContext("2d");
    if (!ctx || canvas.width === 0) continue;
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    for (let k = 0; k < data.length; k += 4) {
      const a = (data[k + 3] as number) / 255;
      if (a < 0.5) continue;
      const lum = ((data[k] as number) + (data[k + 1] as number) + (data[k + 2] as number)) / 3;
      if (Math.abs(lum * a + ground * (1 - a) - ground) < 40) continue;
      count++;
      sum += lum;
    }
  }
  return { count, mean: count ? sum / count : 0 };
}

test("the bundled card stage draws the bird marks white on dark and in ink on light", async () => {
  await commands.emulateReducedMotion("reduce");
  const style = document.createElement("style");
  style.textContent = sources.stage.style;
  document.head.append(style);
  const themes = [
    { name: "dark", bg: "#05070d", ground: 8 },
    { name: "light", bg: "#eef2fa", ground: 242 },
  ];
  for (const theme of themes) {
    const wrap = document.createElement("div");
    wrap.dataset.theme = theme.name;
    wrap.style.cssText = `--bg-0:${theme.bg};--fg-3:#5d6884;--accent:#7fdcff;--wire-hot:#ffa257;background:${theme.bg};padding:16px`;
    for (const kind of ["firstmate", "crewmate", "sendoff"]) {
      const mark = document.createElement("div");
      mark.dataset.infStage = kind;
      mark.style.cssText = "width:140px;height:140px";
      wrap.append(mark);
    }
    document.body.append(wrap);
  }
  const script = document.createElement("script");
  script.textContent = sources.stage.script;
  document.body.append(script);
  await expect
    .poll(() => document.querySelectorAll("[data-inf-stage] canvas").length, { timeout: 5_000 })
    .toBeGreaterThan(5);
  for (const theme of themes) {
    const wrap = document.querySelector(`[data-theme="${theme.name}"]`);
    if (!wrap) throw new Error("theme wrapper missing");
    for (const kind of ["firstmate", "crewmate", "sendoff"]) {
      const host = wrap.querySelector(`[data-inf-stage="${kind}"]`);
      if (!host) throw new Error(`${kind} mark missing`);
      await expect
        .poll(() => inkOf(host, theme.ground).count, {
          message: `${theme.name} ${kind} draws nothing`,
        })
        .toBeGreaterThan(150);
      const { mean } = inkOf(host, theme.ground);
      // The bird's ink contrasts its ground: bright on the dark one, dark on the light one.
      if (theme.name === "dark") expect(mean, `${kind} on dark`).toBeGreaterThan(140);
      else expect(mean, `${kind} on light`).toBeLessThan(150);
    }
  }
});
