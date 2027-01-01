import * as m from "./i18n/messages.generated";
import {
  projectDeliveryChoices,
  type RepoDelivery,
  type RepoPolicyPatch,
  type RepoView,
} from "./repos";
import { PROJECT_DELIVERY_WORDS } from "./vocabulary";

/** The delivery pickers' choices: the saved deliveries, and one request per story beside them. */
export type DeliveryPick = RepoDelivery | "story-pr";

export function deliveryPickWords(pick: DeliveryPick): string {
  return pick === "story-pr" ? m.storyRequestsChoice() : PROJECT_DELIVERY_WORDS[pick];
}

export function deliveryPickOf(repo: Pick<RepoView, "delivery" | "storyRequests">): DeliveryPick {
  return repo.storyRequests ? "story-pr" : repo.delivery;
}

export function deliveryDescription(repo: Pick<RepoView, "storyRequests">, words: string): string {
  return repo.storyRequests ? m.storyRequestsDescription() : words;
}

/** A home that sends no switch is older than it, so the choice is not offered. */
export function deliveryPicks(
  repo: Parameters<typeof projectDeliveryChoices>[0] & Pick<RepoView, "storyRequests">,
): DeliveryPick[] {
  return projectDeliveryChoices(repo).flatMap((value): DeliveryPick[] =>
    value === "direct-pr" && repo.storyRequests !== undefined ? [value, "story-pr"] : [value],
  );
}

export function deliveryPatch(pick: DeliveryPick): RepoPolicyPatch {
  return pick === "story-pr"
    ? { delivery: "direct-pr", storyRequests: true }
    : { delivery: pick, storyRequests: false };
}
