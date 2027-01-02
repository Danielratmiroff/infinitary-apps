import { expect, it } from "vitest";
import { heldTools } from "../../../tests/helpers/fakeSession";
import { finish } from "../../../tests/helpers/firstmateDeliveryHarness";
import { fakeClockEachTest, setup, tick } from "../../../tests/helpers/firstmateHarness";

fakeClockEachTest();

// The captain read "asked the builder" in the first mate's closing line, for a message that was on
// a refused line and never went out. No card follows a closing line, so the turn's end catches it.
it("tells the first mate, once, of a request its turn ended without sending", async () => {
  const f = setup();
  await f.agent.converse("Which build has the fix?");
  const command = heldTools(f.specs[0]).find(({ name }) => name === "app_command");
  const line =
    "infinitary-crew-axi steer --task-id INF-12 --message 'Which build?'; infinitary-card-axi reply --help";
  await expect(command?.run({ command: line })).rejects.toThrow("Nothing on this line ran.");
  await finish(f, "I asked the builder which build has it.");
  const told = () => f.session.prompts.filter((prompt) => prompt.includes("never run"));
  expect(told()).toHaveLength(1);
  expect(told()[0]).toContain("infinitary-crew-axi steer for INF-12");
  await finish(f);
  await tick();
  expect(told()).toHaveLength(1);
});
