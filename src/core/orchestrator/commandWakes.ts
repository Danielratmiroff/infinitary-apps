import { z } from "zod";
import type { KindWords } from "./wakes";

/** A command that left its turn, saved so a restart can say its answer was lost. */
export const leftCommandSchema = z.object({
  id: z.string(),
  /** Names what the command does, so a repeat of it is recognized. */
  key: z.string(),
  command: z.string(),
  given: z.string(),
  asks: z.array(z.string()),
  startedAt: z.number(),
});
export type LeftCommand = z.infer<typeof leftCommandSchema>;

/**
 * The answer of a command that outlived the first mate's turn
 * (`commandWaits.ts`).
 *
 * The wake envelope, `renderWake` and `WAKE_WORDS`, the map of every
 * kind's words, are in `wakes.ts`.
 */
export type CommandAnsweredFacts = {
  kind: "command-answered";
  /** The command's `LeftCommand.key`: a repeat before this is read takes its answer from here. */
  key: string;
  /** The command as the seat names it. */
  command: string;
  /** What it was called with, as JSON cut to an excerpt. */
  given: string;
  /** The captain's messages it was run for, which its answer brings back. */
  asks: string[];
  /** `lost` when the app closed before it answered. */
  outcome: "answered" | "refused" | "lost";
  seconds?: number;
  /** The answer or refusal, already capped for a wake. */
  answer?: string;
  /** How many pictures the answer held, which a wake cannot carry. */
  pictures?: number;
};

/**
 * Changes the first mate asked for on a line that did not run, still unsent as
 * its turn ended (`UnrunCalls`): its closing words may have said they were done.
 */
export type CallsNeverRanFacts = {
  kind: "calls-never-ran";
  /** Each call as its refusal named it. */
  calls: string[];
};

export type CommandFacts = CommandAnsweredFacts | CallsNeverRanFacts;

/** The inbox ref a turn's unrun calls ride. */
export const CALLS_NEVER_RAN_REF = "calls-never-ran";

/** The inbox ref a late command's answer rides. */
export const COMMAND_ANSWERED_REF = "command-answered";

/** Says which of the answer's pictures are missing from a saved answer, which holds text alone. */
export function picturesLine({ pictures }: CommandAnsweredFacts): string {
  // i18n-exempt: served to the first mate in English
  return pictures
    ? `\n(${pictures} ${pictures === 1 ? "picture" : "pictures"} of the answer could not be carried here.)`
    : "";
}

export const COMMAND_WORDS: KindWords<CommandFacts> = {
  "calls-never-ran": ({ calls }) =>
    // i18n-exempt: a wake served to the first mate, never shown to a person
    `[fm-op] Your last turn ended with these never run, since the line each was on did not run: ${calls.join(", ")}. Run each one you still want now. If you told the captain that one was done and it will not be, correct that where you said it. Otherwise nothing is needed.`,
  "command-answered": (facts) => {
    // i18n-exempt: a wake served to the first mate, never shown to a person
    const named = `your command ${facts.command}, called with ${facts.given},`;
    if (facts.outcome === "lost")
      // i18n-exempt: a wake served to the first mate, never shown to a person
      return `[fm-op] Infinitary closed before ${named} answered, so its answer is lost. It may have taken effect whole, in part or not at all: check what took effect before you run it again.`;
    // i18n-exempt: a wake served to the first mate, never shown to a person
    return `[fm-op] The answer you were told to wait for: ${named} ${facts.outcome === "refused" ? "was refused" : "answered"} after ${facts.seconds ?? 0} seconds. It ran once; do not run it again for this answer.\n${facts.answer ?? ""}${picturesLine(facts)}`;
  },
};
