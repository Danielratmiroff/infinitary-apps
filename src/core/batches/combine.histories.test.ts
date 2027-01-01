import {
  type BatchChange,
  type BatchMember,
  isMergeMember,
  type MergeWays,
  mergeWayFor,
} from "@shared/batches";
import { describe, expect, it, vi } from "vitest";
import {
  AT,
  change,
  type Host,
  host,
  PARSER,
  run,
  write,
} from "../../../tests/helpers/combineHost";
import type { BatchBranchVersion } from "./branchVersions";
import { combine } from "./combine";
import { recommitted } from "./recommitted";

// This file chains real git and is not about the utility-QoS clamp, so what
// the product spawns runs at this run's own priority (tests/helpers/unclampedQos.ts).
vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

// Integration budget (docs/test-cohorts.md): real git against a bare host, as combine.test.ts.
vi.setConfig({ testTimeout: 10_000 });

const UPSTREAM_AUTHOR = "Uma Upstream";

/** A history main never merged, two commits long, and an approved change of Ada's that merges it. */
function sync(at: Host): { change: BatchChange; upstream: string } {
  run(at.work, "checkout", "--quiet", "-B", "upstream", "origin/main");
  for (const total of ["1", "2"]) {
    write(at.work, "src/upstream.ts", `export const total = ${total};\n`);
    run(at.work, "add", "-A");
    const author = ["-c", `user.name=${UPSTREAM_AUTHOR}`, "-c", "user.email=uma@example.org"];
    run(at.work, ...author, "commit", "-m", `upstream ${total}`);
  }
  const upstream = run(at.work, "rev-parse", "HEAD");
  const work = change(at, {
    taskId: "task-sync",
    title: "chore: sync upstream",
    files: { "src/fork.ts": "export const own = true;\n" },
    approvedAt: 2_000,
  });
  run(at.work, "merge", "--quiet", "--no-ff", "--no-edit", "upstream");
  run(at.work, "push", "--quiet", "origin", `HEAD:refs/heads/${work.branch}`);
  return { change: { ...work, head: run(at.work, "rev-parse", "HEAD") }, upstream };
}

const parents = (at: Host, commit: string) =>
  run(at.home, "show", "-s", "--format=%P", commit).split(" ");

// Intent: a merge card's click keeps the parents of a change that merges another branch's
// history. In a project with batches the click puts the change in line, so its batch's commit
// is where that history is kept or lost.
describe("a change that merges another history, in a batch", () => {
  it("keeps the history as a further parent of its one commit, credited to the change's own people", async () => {
    const at = host();
    const parser = change(at, PARSER);
    const merging = sync(at);

    const result = await combine({
      repoDir: at.home,
      defaultBranch: "main",
      changes: [parser, merging.change],
      at: AT,
    });

    expect(result.leftOut).toEqual([]);
    const [first, second] = result.members as [BatchMember, BatchMember];
    expect(first.histories).toBeUndefined();
    expect(second.histories).toEqual([merging.upstream]);
    expect(parents(at, first.commit)).toEqual([result.base]);
    expect(parents(at, second.commit)).toEqual([first.commit, merging.upstream]);
    expect(run(at.home, "show", `${second.commit}:src/upstream.ts`)).toBe(
      "export const total = 2;",
    );
    expect(run(at.home, "log", "-1", "--format=%an%n%B", second.commit)).not.toContain(
      UPSTREAM_AUTHOR,
    );
    // Written again on a branch that moved, it keeps the history still.
    const [, again] = await recommitted({
      repoDir: at.home,
      onto: result.base,
      members: result.members,
      at: AT + 1_000,
      keep: "refs/infinitary/batch/again",
    });
    expect(parents(at, again?.commit ?? "").slice(1)).toEqual([merging.upstream]);
  });

  it("writes it with no further parent where the project allows no merge commit", async () => {
    const at = host();
    const merging = sync(at);

    const result = await combine({
      repoDir: at.home,
      defaultBranch: "main",
      mergeCommits: false,
      changes: [{ ...merging.change, histories: [merging.upstream] } as BatchChange],
      at: AT,
    });

    expect(result.members.map((member) => "histories" in member)).toEqual([false]);
    expect(parents(at, result.head)).toEqual([result.base]);
  });

  it("takes the batch versions the change was rebuilt on as no history of its own", async () => {
    const at = host();
    const parser = change(at, PARSER);
    const versions: BatchBranchVersion[] = [];
    const work = change(at, {
      taskId: "task-report",
      title: "feat(report): add a tax row",
      files: { "src/report.ts": "export const rows = ['date', 'total', 'tax'];\n" },
      approvedAt: 2_000,
    });
    // The batch writes the parser change again for each version, so neither holds the other.
    for (const later of [0, 30_000]) {
      const { head } = await combine({
        repoDir: at.home,
        defaultBranch: "main",
        changes: [parser],
        at: AT + later,
      });
      versions.unshift({ head, members: [{ taskId: parser.taskId, head: parser.head }] });
      run(at.home, "push", "--quiet", "--force", "origin", `${head}:refs/heads/batch`);
      run(at.work, "fetch", "--quiet", "origin");
      run(at.work, "merge", "--quiet", "--no-edit", "origin/batch");
    }
    run(at.work, "push", "--quiet", "origin", `HEAD:refs/heads/${work.branch}`);
    const rebuilt = { ...work, head: run(at.work, "rev-parse", "HEAD") };

    const result = await combine({
      repoDir: at.home,
      defaultBranch: "main",
      changes: [parser, rebuilt],
      versions,
      at: AT + 60_000,
    });

    expect(result.leftOut).toEqual([]);
    expect(result.members.map((member) => member.histories)).toEqual([undefined, undefined]);
    for (const member of result.members) expect(parents(at, member.commit)).toHaveLength(1);
  });

  it("merges its batch with a merge commit alone, as one with an outside pull request", () => {
    const every: MergeWays = { squash: true, rebase: true, merge: true };
    const merges = isMergeMember({ histories: ["b2e6d0c9"] });
    expect(merges).toBe(true);
    expect(isMergeMember({})).toBe(false);
    expect(mergeWayFor(every, 1, merges)).toBe("merge");
    expect(mergeWayFor({ ...every, merge: false }, 2, merges)).toBeUndefined();
  });
});
