import type { MergeWay, MergeWays } from "@shared/batches";
import { type Forge, type ForgeChange, ForgeError, type ForgeRuleset } from "./forge";

/**
 * The merges a project allows once its default branch's rules are counted
 * (docs/forge.md, "Batches of your own"): a rule set that lists merge
 * methods allows only those, and a linear history refuses a merge commit.
 * Read from the host's own answers; nothing is assumed allowed.
 */
export function waysUnderRules(allowed: MergeWays, rules: readonly ForgeRuleset[]): MergeWays {
  let ways = { ...allowed };
  for (const set of rules) {
    if (set.mergeMethods) {
      const methods = new Set(set.mergeMethods);
      ways = {
        squash: ways.squash && methods.has("squash"),
        rebase: ways.rebase && methods.has("rebase"),
        merge: ways.merge && methods.has("merge"),
      };
    }
    if (set.rules.includes("required_linear_history")) ways = { ...ways, merge: false };
  }
  return ways;
}

/**
 * The merge a merge card's click sends for one change (docs/forge.md, "A
 * requested merge"), read from where the project lives right before it goes
 * out (`changeMergeWay`). `histories` reads the other histories the change
 * merges (`mergedHistories`), only where the answer can change the merge.
 * Undefined for a host with no merges of its own to read, such as a plain
 * push to the default branch. Throws a refusal, with nothing sent, naming the
 * project's settings when it allows none.
 */
export async function wayToSend(
  forge: Pick<Forge, "mergeWays" | "place" | "label">,
  change: ForgeChange,
  histories: () => Promise<readonly string[]>,
): Promise<MergeWay | undefined> {
  if (!forge.mergeWays) return undefined;
  const ways = await forge.mergeWays();
  const choice = ways.merge && (ways.squash || ways.rebase);
  const way = changeMergeWay(ways, choice && (await histories()).length > 0);
  if (way) return way;
  throw new ForgeError(
    "refused",
    `this project's settings${forge.place ? ` on ${forge.place}` : ""} allow none of a squash, a rebase merge or a merge commit, so ${forge.label(change)} was not sent; allow one of them there, then merge again`,
    true,
  );
}

/**
 * The merge one change's own pull request takes: a squash first, unlike a
 * batch of one (`mergeWayFor`), which keeps the commit the app wrote. A
 * change that merges another history takes a merge commit where the project
 * allows one: a squash and a rebase merge both leave that history out
 * (docs/forge.md, "A change that merges another history").
 */
export function changeMergeWay(ways: MergeWays, mergesHistory: boolean): MergeWay | undefined {
  if (mergesHistory && ways.merge) return "merge";
  if (ways.squash) return "squash";
  if (ways.rebase) return "rebase";
  if (ways.merge) return "merge";
  return undefined;
}

/**
 * What the crewmate is told of a change that merges another history, as its
 * pull request opens or its review is prepared: how it goes in, so its merge
 * card can say what the project's settings would drop. Undefined for every
 * other change, and where the host has no merges of its own to read.
 */
export async function mergedHistoryWords(
  forge: Pick<Forge, "mergeWays">,
  histories: readonly string[],
  /** A merge past the branch rules, which is a squash whatever the project allows. */
  squashOnly = false,
): Promise<string | undefined> {
  if (!histories.length || !forge.mergeWays) return undefined;
  const ways = await forge.mergeWays().catch(() => undefined);
  if (!ways) return undefined;
  // i18n-exempt: served to the crewmate in open_change's, show_merge_card's and check_change's answers
  const merges = `Note: this change merges another history, at ${histories.join(" and ")}, that the branch it goes onto lacks.`;
  if (ways.merge && !squashOnly)
    // i18n-exempt: served to the crewmate in open_change's, show_merge_card's and check_change's answers
    return `${merges} It goes in as a merge commit, which keeps that history, never as a squash. If it was meant to bring only that history's work, bring it in with git merge --squash instead.`;
  // i18n-exempt: served to the crewmate in open_change's, show_merge_card's and check_change's answers
  const why = squashOnly
    ? "a merge that skips the branch rules is a squash"
    : "this project allows no merge commit";
  // i18n-exempt: served to the crewmate in open_change's, show_merge_card's and check_change's answers
  return `${merges} Its merge leaves that history out, since ${why}, so the next merge from there meets the same conflicts again. Say so on its merge card, naming ${squashOnly ? "an ordinary merge" : "merge commits allowed in the project's settings"} as what keeps it.`;
}
