import { isAnswerPart, type PlanChange, type PlanPart } from "@shared/planParts";
import { appTool } from "../axi/appToolWords";

/** What a story's sub-task or its last task is filed with, beside its kind. */
export type StoryShape = {
  internal_step?: true;
  delivery_ask?: "local-only";
  branch_from?: string;
  merge_from?: string[];
};

/**
 * `local`: each sub-task's id to its last task's. `last`: each last task's id to the
 * parts it combines. `from`: each sub-task's id to the sub-tasks its work starts from.
 */
export type Stories = {
  local: Map<string, string>;
  last: Map<string, string[]>;
  from: Map<string, string[]>;
};

type Waiting = ReadonlyMap<string, { needs: readonly { on: string }[] }>;

const freeId = (taken: ReadonlySet<string>) => {
  let id = "story";
  for (let n = 2; taken.has(id); n += 1) id = `story-${n}`;
  return id;
};

/** Every part and step `from` waits on, through any number of needs. */
function neededBy(byId: Waiting, from: Iterable<string>): Set<string> {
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
 * The sub-tasks of one story whose commits `id` builds on: the nearest ones,
 * reached through research and the captain's steps, which commit nothing.
 */
function sourcesOf(
  graph: Waiting,
  byId: ReadonlyMap<string, PlanPart>,
  story: ReadonlySet<string>,
  id: string,
): string[] {
  const found = new Set<string>();
  const seen = new Set<string>();
  const walk = (at: string) => {
    for (const { on } of graph.get(at)?.needs ?? []) {
      if (seen.has(on)) continue;
      seen.add(on);
      const part = byId.get(on);
      if (story.has(on)) found.add(on);
      else if (!part || isAnswerPart(part)) walk(on);
    }
  };
  walk(id);
  return [...found];
}

/**
 * A plan where its project opens one request per story: two or more change
 * parts of one project going into one branch stay local, and one last part
 * carries them all into the one request.
 */
export function withStories(
  plan: {
    parts: readonly PlanPart[];
    stepNeeds: Readonly<Record<string, string[]>>;
    steps?: readonly { id: string }[];
  },
  input: {
    repoOf: (part: PlanPart) => string | undefined;
    oneRequest: (repoId: string) => boolean;
    title: string;
    careful: readonly string[];
    changes: readonly PlanChange[];
  },
) {
  const stories: Stories = { local: new Map(), last: new Map(), from: new Map() };
  const groups = new Map<string, PlanPart[]>();
  for (const part of plan.parts) {
    const place = storyPlace(part, input.repoOf(part), part.into, input.oneRequest);
    if (place === undefined) continue;
    groups.set(place, [...(groups.get(place) ?? []), part]);
  }
  const taken = new Set([...plan.parts, ...(plan.steps ?? [])].map((each) => each.id));
  const byId = new Map(plan.parts.map((part) => [part.id, part]));
  const graph: Waiting = new Map<string, { needs: readonly { on: string }[] }>([
    ...byId,
    ...Object.entries(plan.stepNeeds).map(
      ([step, on]) => [step, { needs: on.map((each) => ({ on: each })) }] as const,
    ),
  ]);
  const lasts: PlanPart[] = [];
  /**
   * By last id, the research and steps its sub-tasks wait on: they wait on a
   * sub-task, not on the request, which cannot open before those sub-tasks.
   */
  const inside = new Map<string, Set<string>>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const id = freeId(taken);
    taken.add(id);
    const ids = new Set(group.map((part) => part.id));
    const needed = neededBy(graph, ids);
    const leaves = group.filter((part) => !needed.has(part.id)).map((part) => part.id);
    for (const part of ids) {
      stories.local.set(part, id);
      stories.from.set(part, sourcesOf(graph, byId, ids, part));
    }
    stories.last.set(id, leaves);
    inside.set(
      id,
      new Set(
        [...needed].filter((on) => {
          const part = byId.get(on);
          return part ? isAnswerPart(part) : Object.hasOwn(plan.stepNeeds, on);
        }),
      ),
    );
    const [first] = group as [PlanPart, ...PlanPart[]];
    const into = group.find((part) => part.into_new) ?? first;
    lasts.push({
      id,
      title: input.title.slice(0, 64),
      goal: `Combine the sub-tasks ${[...ids].join(", ")} on one branch, naming each commit by what it changes, never by a task key. Rebase it onto the branch the request goes into with git rebase --no-keep-empty, which drops the empty "keep work" commits left by closing the sub-tasks. Run the project's checks on the whole and offer it as one request. This project opens one request per story, on the captain's click: before you push anything, call ${appTool("open_change")}, which holds and names the card to show; push and open only after that click.`,
      kind: "implement",
      ...(first.repo ? { repo: first.repo } : {}),
      ...(into.into ? { into: into.into } : {}),
      ...(into.into_new ? { into_new: true as const } : {}),
      needs: leaves.map((on) => ({ on, moment: "approved" as const })),
    });
  }
  const last = (id: string) => stories.local.get(id) ?? id;
  // A sub-task never merges by itself: outside its story, a need on it is a need on the last task.
  const moved = plan.parts.map((part) => {
    const mine = stories.local.get(part.id);
    const needs = new Map<string, PlanPart["needs"][number]>();
    for (const need of part.needs) {
      const theirs = stories.local.get(need.on);
      const next =
        theirs === undefined || inside.get(theirs)?.has(part.id)
          ? need
          : theirs === mine
            ? { on: need.on, moment: "approved" as const }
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
    stepNeeds: Object.fromEntries(
      Object.entries(plan.stepNeeds).map(([step, on]) => [
        step,
        [...new Set(on.map((each) => (inside.get(last(each))?.has(step) ? each : last(each))))],
      ]),
    ),
    careful: [...new Set(input.careful.map(last))],
    // "Ask me before merging" said about a sub-task holds the one merge its work reaches.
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

/** The filing shape of a story's part; nothing for any other part. */
export function storyShape(
  stories: Stories,
  part: PlanPart,
  keyOf: (id: string) => string,
): StoryShape {
  const lastOf = stories.last.get(part.id);
  const mine = stories.local.get(part.id);
  if (!lastOf && !mine) return {};
  const from = (lastOf ?? stories.from.get(part.id) ?? []).map(keyOf);
  return {
    ...(mine ? { internal_step: true as const, delivery_ask: "local-only" as const } : {}),
    ...(from.length === 1 ? { branch_from: from[0] } : from.length > 1 ? { merge_from: from } : {}),
  };
}

/** What a sub-task is told beside its goal: its local delivery would else show a merge card. */
export function storyConstraints(
  stories: Stories,
  part: PlanPart,
  title: string,
): { kind: "free"; text: string }[] {
  if (!stories.local.has(part.id)) return [];
  return [
    {
      kind: "free",
      // i18n-exempt: served only to the crewmate and first mate
      text: `This is a sub-task of one story, "${title.slice(0, 64)}": commit on your branch, push nothing and show no merge card. When the work is committed, report it and pass needs_firstmate: close this task with settle_task done, why carried_on, carried_by the story's last task.`,
    },
  ];
}
