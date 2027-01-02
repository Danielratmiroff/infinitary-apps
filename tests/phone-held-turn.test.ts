import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { TICK_PERIOD_MS, Ticker } from "@core/orchestrator/ticker";
import { createModelRuntime } from "@core/pi/modelRuntime";
import { createPiSessionFactory } from "@core/pi/session";
import { BoundsWatcher } from "@core/session/bounds";
import type { SessionEvent } from "@core/session/session";
import { boundTool } from "@core/session/tools";
import { Type } from "typebox";
import { expect, it, vi } from "vitest";
import { MOCK_MODEL_ID, MOCK_PROVIDER_ID, mockModelsJson } from "./e2e/mockModels";
import { FM_SEAT_HOLD_MARKER, FM_SEAT_STEER_WORD, startMockProvider } from "./e2e/mockProvider";
import { holdFirstmateTurn } from "./helpers/phoneCharacter";
import { scratchDir } from "./helpers/scratchDirs";
import { seatSpec } from "./helpers/seatSession";

// A fork's phone check on GitHub's Mac: the rest part's walk through the crew scene outlasted the app's limit on one
// model request, so the app ended the first mate's turn and its problem card covered the scene being checked.
it("holds the first mate's turn for ten minutes, past the app's limit on one request", async () => {
  const provider = await startMockProvider();
  const root = scratchDir("infinitary-phone-held-turn-");
  const home = join(root, "home");
  mkdirSync(home);
  // As the phone's test home serves it: the held script streams Anthropic's tool results.
  const models = JSON.parse(mockModelsJson(provider.port));
  models.providers[MOCK_PROVIDER_ID].api = "anthropic-messages";
  const modelsPath = join(root, "models.json");
  writeFileSync(modelsPath, JSON.stringify(models));
  let now = 0;
  let pass = () => {};
  const clock = new Ticker({
    now: () => now,
    timers: { repeat: (run) => (pass = run), cancel: () => {} },
  });
  clock.start();
  const session = await new BoundsWatcher(clock)
    .factory(createPiSessionFactory({ agentDir: join(root, "pi") }))
    .open(
      seatSpec({
        cwd: home,
        sessionsDir: join(root, "sessions"),
        binding: {
          backend: "pi",
          runtime: await createModelRuntime({ authPath: join(root, "auth.json"), modelsPath }),
        },
        model: { provider: MOCK_PROVIDER_ID, id: MOCK_MODEL_ID },
        tools: [
          boundTool({
            name: "crew_status",
            label: "Crew status",
            description: "What the crew is doing.",
            parameters: Type.Object({}),
            run: () => ({ text: "INF-204 is merged and its crewmate is idle." }),
          }),
        ],
      }),
    );
  const failures: SessionEvent[] = [];
  session.subscribe((event) => {
    if (event.type === "turn_failed") failures.push(event);
  });
  try {
    const held = holdFirstmateTurn(clock, provider);
    let over = false;
    const turn = session.prompt(FM_SEAT_HOLD_MARKER).finally(() => {
      over = true;
    });
    const working = () =>
      vi.waitFor(() => expect(over || provider.heldFirstmate() === 1).toBe(true));
    await working();
    for (let minute = 1; minute <= 10; minute += 1) {
      now += TICK_PERIOD_MS;
      pass();
      await working();
    }
    await held.settled(() => !over);
    // As the journey ends it: the person's next message rides into the same turn, which then answers.
    if (!over) await session.steer(FM_SEAT_STEER_WORD);
    provider.releaseHeldFirstmate();
    await turn;
    expect(failures).toEqual([]);
  } finally {
    session.dispose();
    await session.closed();
    clock.stop();
    await provider.close();
  }
});
