/**
 * The captain's ask for the third delivery choice: "similar to the pull request
 * mode but ... keeping sub tasks locally, and when the main task is created we
 * have the option to open the MR". An approved plan's sub-tasks stay local and
 * one last task starts from their commits.
 */
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { fakeCrewTimersEachTest, tick } from "../../../tests/helpers/crewHarness";
import { plannerWithPlanCard } from "../../../tests/helpers/planCards";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { git } from "../workspace/git";

vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);
// Budget (docs/test-cohorts.md, "Budgets"): about ten git runs and four working copies.
vi.setConfig({ testTimeout: 20_000 });
fakeCrewTimersEachTest();

const GIT_WAIT = { timeout: 20_000, interval: 25 };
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
        part("label", "Label the meter"),
        part("dial", "Relabel the dial", [{ on: "label" }]),
        part("gauge", "Correct the gauge"),
      ],
    },
    async (h) => {
      const { repo } = await h.repos.setup({ kind: "init", name: "meter" });
      await git(repo.path, ["init", "--bare", "--initial-branch=main", origin]);
      await git(repo.path, ["remote", "add", "origin", origin]);
      await git(repo.path, ["push", "origin", "HEAD:main"]);
      h.repos.configure(repo.id, { origin, delivery: "direct-pr", storyRequests: true });
      return undefined;
    },
    { realWorkspace: true },
  );
  h.supervisor.cardActions.act(h.plan.id, "build");
  await tick();
  const started = h.supervisor.startPlan(h.taskId);
  if ("refused" in started) throw new Error(started.refused);
  const idOf = (id: string) => started.filed.find((entry) => entry.id === id)?.task.id as string;
  const story = idOf("story");

  const working = (id: string) =>
    vi.waitFor(() => {
      const record = h.tasks.get(idOf(id));
      if (!record?.worktreeDir || !existsSync(record.worktreeDir)) throw new Error(`${id} waits`);
      return record;
    }, GIT_WAIT);
  /** The sub-task's crewmate commits, and the first mate closes it into the story. */
  const build = async (id: string) => {
    const { worktreeDir } = await working(id);
    writeFileSync(join(worktreeDir, `${id}.txt`), `${id}\n`);
    await git(worktreeDir, ["add", "-A"]);
    await git(worktreeDir, ["commit", "-m", `feat: ${id}`]);
    const head = await git(worktreeDir, ["rev-parse", "HEAD"]);
    const closed = await h.supervisor.settling.done.close(idOf(id), {
      why: "carried_on",
      carriedBy: h.tasks.get(story)?.key as string,
      captainWords: "Build it.",
    });
    expect(closed).toMatchObject({ ok: true });
    return head;
  };

  // A sub-task is committed and closed, so the card promises no merge between them.
  expect(h.plan.body).toContain("part 1 is done");
  expect(h.tasks.get(story)?.worktreeDir).toBeFalsy();
  const label = await build("label");
  const dialCopy = await working("dial");
  // Its start already holds the first sub-task's commit.
  await git(dialCopy.worktreeDir, ["merge-base", "--is-ancestor", label, "HEAD"]);
  const dial = await build("dial");
  const gauge = await build("gauge");

  const last = await working("story");
  // The last task's opening message, beside the other crewmates' on one fake session.
  const brief = await vi.waitFor(() => {
    const told = h.crewmate.promptCalls.find((text) => text.includes("Combine the sub-tasks"));
    if (!told) throw new Error("no brief yet");
    return told;
  }, GIT_WAIT);
  expect(brief).toContain("--no-keep-empty");
  expect(brief).toContain("Delivery: direct-pr, one request per story");
  for (const id of ["dial", "gauge"]) expect(brief).toContain(`refs/infinitary/kept/${idOf(id)}`);
  // What its goal says to do leaves the sub-tasks' own commits and nothing else.
  await git(last.worktreeDir, ["merge", "--no-edit", dial, gauge]);
  await git(last.worktreeDir, ["rebase", "--no-keep-empty", "origin/main"]);
  const subjects = await git(last.worktreeDir, ["log", "--format=%s", "origin/main..HEAD"]);
  expect(subjects.split("\n").sort()).toEqual(["feat: dial", "feat: gauge", "feat: label"]);
  expect(await git(origin, ["for-each-ref", "--format=%(refname)"])).toBe("refs/heads/main");
});
