/**
 * The captain's words for the third delivery choice: "we have one feat branch
 * locally and these sub tasks can merge changes into it, ask me in a card when
 * necessary ... once we're done with the story, remote only gets one feat
 * branch merge request."
 */
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import {
  completionBody,
  fakeCrewTimersEachTest,
  SETTLE_MERGE,
  tick,
} from "../../../tests/helpers/crewHarness";
import { plannerWithPlanCard } from "../../../tests/helpers/planCards";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { git } from "../workspace/git";
import { planStartBranches } from "./planStarts";

vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);
// Budget (docs/test-cohorts.md, "Budgets"): about ten git runs and four working copies.
vi.setConfig({ testTimeout: 20_000 });
fakeCrewTimersEachTest();

const GIT_WAIT = { timeout: 8_000, interval: 25 };
const part = (id: string, title: string, needs: { on: string }[] = []) => ({
  id,
  title,
  goal: `${title}.`,
  kind: "implement" as const,
  needs,
  repo: "meter",
});

it("runs a plan's sub-tasks locally and starts the one request's task from their commits", async () => {
  const origin = join(scratchDir("story-origin-"), "meter.git");
  const h = await plannerWithPlanCard(
    {
      parts: [
        // Naming the project's own branch leaves a part in the story of those that name none.
        { ...part("label", "Label the meter"), into: "main" },
        part("dial", "Relabel the dial", [{ on: "label" }]),
        part("gauge", "Correct the gauge"),
      ],
    },
    async (h) => {
      const { repo } = await h.repos.setup({ kind: "init", name: "meter" });
      // A CI machine has no git identity of its own.
      await git(repo.path, ["config", "user.name", "Test"]);
      await git(repo.path, ["config", "user.email", "test@localhost"]);
      await git(repo.path, ["init", "--bare", "--initial-branch=main", origin]);
      await git(repo.path, ["remote", "add", "origin", origin]);
      await git(repo.path, ["push", "origin", "HEAD:main"]);
      h.repos.configure(repo.id, { origin, delivery: "direct-pr", storyRequests: true });
      return undefined;
    },
    { realWorkspace: true },
  );
  // The fake session keeps its latest turn alone, and these sub-tasks run side by side.
  const turns: { text: string; end: () => void }[] = [];
  const prompt = h.crewmate.prompt;
  h.crewmate.prompt = (text, ...rest) =>
    Promise.race([prompt(text, ...rest), new Promise<void>((end) => turns.push({ text, end }))]);
  h.supervisor.cardActions.act(h.plan.id, "build");
  await tick();
  // Saved without the name, so the approval's menu, the start and the card group alike.
  const saved = h.tasks.get(h.taskId)?.delivery?.requiredActionOffer?.chain?.parts;
  expect(saved?.find((each) => each.id === "label")).not.toHaveProperty("into");
  const branches = await planStartBranches(h.supervisor.planStarts(), h.taskId, {});
  if ("refused" in branches) throw new Error(branches.refused);
  const started = h.supervisor.startPlan(h.taskId, { branches });
  if ("refused" in started) throw new Error(started.refused);
  const idOf = (id: string) => started.filed.find((entry) => entry.id === id)?.task.id as string;
  const story = idOf("story");
  const feature = `feat/story-${h.tasks.get(h.taskId)?.key.toLowerCase()}`;
  const meter = h.repos.list().find((repo) => repo.name === "meter")?.path as string;
  const head = (branch: string) => git(meter, ["rev-parse", branch]);
  const main = await head("main");

  const working = (id: string) =>
    vi.waitFor(() => {
      const record = h.tasks.get(idOf(id));
      if (!record?.worktreeDir || !existsSync(record.worktreeDir)) throw new Error(`${id} waits`);
      return record;
    }, GIT_WAIT);
  /** The sub-task's crewmate commits, and its local merge puts the work on the feature branch. */
  const build = async (id: string, title: string) => {
    const { worktreeDir } = await working(id);
    writeFileSync(join(worktreeDir, `${id}.txt`), `${id}\n`);
    await git(worktreeDir, ["add", "-A"]);
    await git(worktreeDir, ["commit", "-m", `feat: ${id}`]);
    const commit = await git(worktreeDir, ["rev-parse", "HEAD"]);
    // The story's branch is the folder's alone, so the start refreshes nothing and says so of nothing.
    const notes = JSON.stringify(h.tasks.timeline(idOf(id)));
    expect(notes).toContain(`starting from ${feature}`);
    expect(notes).not.toContain("could not be refreshed");
    h.specs
      .find((spec) => spec.cwd === worktreeDir)
      ?.onCard?.({
        requiredActions: [],
        title: `${title} is ready`,
        body: completionBody("<p>The work is ready to merge.</p>"),
        actions: [{ id: "land", label: "Merge", default: true, effect: SETTLE_MERGE }],
      });
    // The merge waits for the crewmate's turn to end.
    h.crewmate.emit({ type: "turn_end", taskId: idOf(id) });
    for (const turn of turns) if (turn.text.includes(`${title}.`)) turn.end();
    await tick();
    const merge = (actor: "captain" | "firstmate") =>
      h.supervisor.settling.settle.settleTaskDetailed(idOf(id), "land", false, false, actor);
    // The merge card says where the work goes.
    const card = h.cardStore.listOpen().find((open) => open.taskId === idOf(id));
    expect(card?.body).toContain(`local feature branch ${feature}`);
    // The project asks before merging, so the merge into the story's branch is the person's.
    expect((await merge("firstmate")).ok).toBe(false);
    const merged = await merge("captain");
    expect(merged.ok, merged.text).toBe(true);
    await git(meter, ["merge-base", "--is-ancestor", commit, feature]);
  };

  // A sub-task merges into the story's branch, so the card promises that merge.
  expect(h.plan.body).toContain(`part 1 is merged into ${feature}`);
  expect(h.tasks.get(story)?.worktreeDir).toBeFalsy();
  // Independent of the others, and first: its start commit has neither of them.
  await build("gauge", "Correct the gauge");
  await build("label", "Label the meter");
  const dialCopy = await working("dial");
  // Its start already holds the first sub-task's work.
  expect(await git(dialCopy.worktreeDir, ["log", "--format=%s"])).toContain("feat: label");
  await build("dial", "Relabel the dial");
  // Neither the project's branch nor the host moved.
  expect(await head("main")).toBe(main);
  expect(await git(origin, ["for-each-ref", "--format=%(refname)"])).toBe("refs/heads/main");

  const last = await working("story");
  // The last task's opening message, beside the other crewmates' on one fake session.
  const brief = await vi.waitFor(() => {
    const told = h.crewmate.promptCalls.find((text) =>
      text.includes("finished sub-tasks (label, dial, gauge)"),
    );
    if (!told) throw new Error("no brief yet");
    return told;
  }, GIT_WAIT);
  expect(brief).toContain(`local feature branch ${feature}`);
  expect(brief).toContain("Delivery: direct-pr, one request per story");
  // What its goal says to do leaves the request every sub-task's commit.
  await git(last.worktreeDir, ["merge", "--no-edit", feature]);
  await git(last.worktreeDir, ["rebase", "origin/main"]);
  const subjects = await git(last.worktreeDir, ["log", "--format=%s", "origin/main..HEAD"]);
  expect(subjects.split("\n").sort()).toEqual(["feat: dial", "feat: gauge", "feat: label"]);
});
