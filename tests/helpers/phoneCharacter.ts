import { setTimeout as pause } from "node:timers/promises";
import type { Core } from "@core/index";
import { TICK_PERIOD_MS } from "@core/orchestrator/ticker";
import type { SessionClock } from "@core/session/bounds";
import {
  FM_SEAT_HOLD_MARKER,
  FM_SEAT_STEER_WORD,
  type startMockProvider,
} from "../e2e/mockProvider";

type Provider = Pick<
  Awaited<ReturnType<typeof startMockProvider>>,
  "heldFirstmate" | "releaseHeldFirstmate"
>;

/**
 * Holds the first mate's turn for as long as a journey works inside it. The app ends a turn whose one model request
 * has run for `FIRSTMATE_REQUEST_TIMEOUT_MS`, and its problem card then covers Home: on a Mac several times slower
 * than the phone Macs, the scene's walk outlasts that. Every second pass of the app's own clock, which also checks the
 * limit, the held request takes another look at the crew and the same turn holds its next one.
 */
export function holdFirstmateTurn(clock: SessionClock, provider: Provider) {
  const stop = clock.register("phone-held-turn", 2 * TICK_PERIOD_MS, () =>
    provider.releaseHeldFirstmate(),
  );
  return {
    stop,
    /** Stops the looks once a request is held: a look just taken may not have brought the next one yet. */
    async settled(busy: () => boolean) {
      stop();
      while (busy() && provider.heldFirstmate() === 0) await pause(20);
    },
  };
}

/** INF-82: the first mate the phone's character draws holds a real turn; no busy event is made up. */
export function phoneCharacterControls(
  core: Core,
  provider: Provider,
  until: (predicate: () => boolean) => Promise<void>,
  busy: () => boolean,
) {
  let turn: ReturnType<typeof holdFirstmateTurn> | undefined;
  return {
    async fixture() {
      await until(() => !busy());
      // The previous journey's crew note is obsolete for this fixture. Its author withdraws it:
      // reading this ordinary note would wake that crew and produce another Rivet count card.
      for (const card of await core.dispatch("inf:cards:list", [])) {
        const crew = card.author === "crewmate" ? card.taskId : undefined;
        if (card.author === "firstmate" || crew)
          core.services.supervisor.closeCard(
            card.id,
            crew ? { kind: "crewmate", taskId: crew } : { kind: "firstmate" },
            "Character fixture",
          );
      }
      // A card the phone saw stays ended on the stage (INF-3071); closing it tells nobody.
      for (const card of await core.dispatch("inf:cards:list", []))
        if (card.ended) await core.dispatch("inf:cards:close", [card.id]);
      const remaining = (await core.dispatch("inf:cards:list", [])).map((card) => card.author);
      if (remaining.length) throw new Error(`The stage keeps cards by ${remaining.join(", ")}`);
      turn?.stop();
      turn = holdFirstmateTurn(core.services.ticker, provider);
      return { text: FM_SEAT_HOLD_MARKER, cards: remaining.length, busy: busy() };
    },
    async finished() {
      await turn?.settled(busy);
      if (!busy() || provider.heldFirstmate() !== 1)
        throw new Error("The character was not showing a real held conversational turn");
      await core.dispatch("inf:converse", [FM_SEAT_STEER_WORD]);
      provider.releaseHeldFirstmate();
      await until(() => !busy());
      // A note leaves through its own Got it; the corner only puts a card aside (INF-2794).
      for (const card of await core.dispatch("inf:cards:list", []))
        await core.dispatch(
          card.noteDone && !card.noteDone.closesTask ? "inf:cards:note-done" : "inf:cards:close",
          [card.id],
        );
      return { busy: busy(), held: provider.heldFirstmate() };
    },
  };
}
