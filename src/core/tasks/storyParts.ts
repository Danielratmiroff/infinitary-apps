import { isAnswerPart, type PlanChange, type PlanPart } from "@shared/planParts";
import { RUNS_ON_THIS_MAC } from "@shared/repos";
import { appTool } from "../axi/appToolWords";

/** What a story's part is filed with, beside its kind. */
export type StoryShape = {
  delivery_ask?: "local-only";
  into?: string;
  runs_on_ask?: string;
};

/**
 * `local`: each sub-task's id to its last task's. `reads`: each answer part the
 * sub-tasks wait on, to that id. `branch`: each last task's id to the story's
 * local feature branch.
 */
export type Stories = {
  local: Map<string, string>;
  reads: Map<string, string>;
  branch: Map<string, string>;
};

/** Every part `from` waits on, through any number of needs. */
function neededBy(byId: ReadonlyMap<string, PlanPart>, from: Iterable<string>): Set<string> {
  const found = new Set<string>();
  const next = [...from];
  for (let id = next.pop(); id !== undefined; id = next.pop())
    for (const need of byId.get(id)?.needs ?? [])
      if (!found.has(need.on)) {
        found.add(need.on);
        next.push(need.on);
      }
  return found;
}

/** Where a part's story would be: a change of a project that opens one request per story. */
export function storyPlace(
  part: PlanPart,
  repoId: string | undefined,
  into: string | undefined,
  oneRequest: (repoId: string) => boolean,
): string | undefined {
  if (isAnswerPart(part) || part.moment === "tag" || !repoId || !oneRequest(repoId))
    return undefined;
  return `${repoId}\0${into ?? ""}`;
}

/**
 * The plan's stories, by place: two or more change parts sharing one, with the
 * id the last task is filed under and the local feature branch. start_plan and
 * the plan card both read them here, so the card names the branch that is made.
 */
export function storyGroups(
  plan: { parts: readonly PlanPart[]; steps?: readonly { id: string }[] },
  planKey: string,
  placeOf: (part: PlanPart) => string | undefined,
): Map<string, { id: string; branch: string; parts: PlanPart[] }> {
  const places = new Map<string, PlanPart[]>();
  for (const part of plan.parts) {
    const place = placeOf(part);
    if (place !== undefined) places.set(place, [...(places.get(place) ?? []), part]);
  }
  const taken = new Set([...plan.parts, ...(plan.steps ?? [])].map((each) => each.id));
  const stories = new Map<string, { id: string; branch: string; parts: PlanPart[] }>();
  for (const [place, parts] of places) {
    if (parts.length < 2) continue;
    let id = "story";
    for (let n = 2; taken.has(id); n += 1) id = `story-${n}`;
    taken.add(id);
    const branch = `feat/story-${planKey.toLowerCase()}${id.slice("story".length)}`;
    stories.set(place, { id, branch, parts });
  }
  return stories;
}

/**
 * A plan where its project opens one request per story: two or more change
 * parts of one project going into one branch merge into a local feature branch,
 * and one last part carries that branch into the one request.
 */
export function withStories(
  plan: {
    parts: readonly PlanPart[];
    steps?: readonly { id: string }[];
  },
  input: {
    repoOf: (part: PlanPart) => string | undefined;
    oneRequest: (repoId: string) => boolean;
    planKey: string;
    title: string;
    careful: readonly string[];
    changes: readonly PlanChange[];
  },
) {
  const stories: Stories = { local: new Map(), reads: new Map(), branch: new Map() };
  const groups = storyGroups(plan, input.planKey, (part) =>
    storyPlace(part, input.repoOf(part), part.into, input.oneRequest),
  );
  const byId = new Map(plan.parts.map((part) => [part.id, part]));
  const lasts: PlanPart[] = [];
  for (const { id, branch, parts: group } of groups.values()) {
    const ids = group.map((part) => part.id);
    stories.branch.set(id, branch);
    for (const part of ids) stories.local.set(part, id);
    for (const on of neededBy(byId, ids)) {
      const part = byId.get(on);
      if (part && isAnswerPart(part)) stories.reads.set(on, id);
    }
    const [first] = group as [PlanPart, ...PlanPart[]];
    const into = group.find((part) => part.into_new) ?? first;
    lasts.push({
      id,
      title: input.title.slice(0, 64),
      goal: `Take the story's finished sub-tasks (${ids.join(", ")}) from the local feature branch ${branch}: first merge it into your branch. Run the project's checks on the whole, naming each commit by what it changes, never by a task key, and rebase it onto the branch the request goes into. Offer it as one request. This project opens one request per story, on the captain's click: before you push anything, call ${appTool("open_change")}, which holds and names the card to show; push and open only after that click.`,
      kind: "implement",
      ...(first.repo ? { repo: first.repo } : {}),
      ...(into.into ? { into: into.into } : {}),
      ...(into.into_new ? { into_new: true as const } : {}),
      needs: ids.map((on) => ({ on, moment: "merged" as const })),
    });
  }
  const last = (id: string) => stories.local.get(id) ?? id;
  // Inside a story a wait on a sub-task is met by its merge into the feature
  // branch; outside it, only the request carries that work, so it waits on the last task.
  const moved = plan.parts.map((part) => {
    const mine = stories.local.get(part.id) ?? stories.reads.get(part.id);
    const needs = new Map<string, PlanPart["needs"][number]>();
    for (const need of part.needs) {
      const theirs = stories.local.get(need.on);
      const next =
        theirs === undefined
          ? need
          : theirs === mine
            ? { ...need, moment: "merged" as const }
            : { ...need, on: theirs };
      if (needs.get(next.on)?.moment !== "merged") needs.set(next.on, next);
    }
    return { ...part, needs: [...needs.values()] };
  });
  const parts = lasts.length ? [...moved, ...lasts] : [...plan.parts];
  const after = new Map(parts.map((part) => [part.id, part]));
  const circle = lasts.find((part) => neededBy(after, [part.id]).has(part.id));
  if (circle)
    return {
      // i18n-exempt: served only to the model that declared or files the chain
      refused: `The stories of this plan wait on each other, so with one request per story none could open first (seen at ${circle.needs.map((need) => need.on).join(", ")}). Split the plan so one story's parts all come first.`,
    };
  return {
    stories,
    parts,
    careful: [...new Set(input.careful.map(last))],
    // "Ask me before merging" said about a sub-task also holds the merge that reaches the project's branch.
    changes: [
      ...input.changes,
      ...input.changes.flatMap((change) =>
        change.autonomy === false && stories.local.has(change.id)
          ? [{ id: last(change.id), autonomy: false as const }]
          : [],
      ),
    ],
  };
}

/**
 * Why a sub-task, or research the sub-tasks read, cannot be filed on the
 * computer named for it, or undefined: both work where the story's local
 * feature branch is.
 */
export function storyRefusal(
  stories: Stories,
  part: Pick<PlanPart, "id">,
  computer: string,
): string | undefined {
  const inStory = stories.local.has(part.id) || stories.reads.has(part.id);
  if (!inStory || computer === RUNS_ON_THIS_MAC) return undefined;
  // i18n-exempt: served only to the model that declared or files the chain
  return `Part ${part.id} belongs to a story, whose local feature branch is on the computer you live on, so it cannot run elsewhere.`;
}

/**
 * `parts` with no `into` that the branch check found to be the project's own,
 * where the project opens one request per story. Saved that way, every reader
 * groups the plan's stories alike.
 */
export function unnameOwnBranches(
  parts: readonly PlanPart[],
  branches: ReadonlyMap<string, { repoId: string | undefined; into?: string }>,
  oneRequest: (repoId: string) => boolean,
): PlanPart[] {
  return parts.map((part) => {
    const checked = branches.get(part.id);
    if (!checked?.repoId || checked.into || !oneRequest(checked.repoId)) return part;
    const { into: _own, ...rest } = part;
    return rest;
  });
}

/**
 * The filing shape of a story's part; nothing for any other part. The feature
 * branch exists on the first mate's computer only, so the story runs there.
 */
export function storyShape(stories: Stories, part: PlanPart): StoryShape {
  const mine = stories.local.get(part.id);
  const branch = stories.branch.get(mine ?? stories.reads.get(part.id) ?? "");
  if (branch)
    return {
      ...(mine ? { delivery_ask: "local-only" as const } : {}),
      into: branch,
      runs_on_ask: RUNS_ON_THIS_MAC,
    };
  return stories.branch.has(part.id) ? { runs_on_ask: RUNS_ON_THIS_MAC } : {};
}

/** What a sub-task is told beside its goal, for the words of its merge card. */
export function storyConstraints(
  stories: Stories,
  part: PlanPart,
  title: string,
): { kind: "free"; text: string }[] {
  const branch = stories.branch.get(stories.local.get(part.id) ?? "");
  if (!branch) return [];
  return [
    {
      kind: "free",
      // i18n-exempt: served only to the crewmate and first mate
      text: `This is a sub-task of one story, "${title.slice(0, 64)}": its merge goes into the story's local feature branch ${branch}, not the project's main branch, and nothing is pushed. Say so on your merge card.`,
    },
  ];
}
