import { execFileSync } from "node:child_process";
import { join } from "node:path";
import type { MergeWay, MergeWays } from "@shared/batches";
import { describe, expect, it, vi } from "vitest";
import { onGitHub, openPull } from "../../../tests/helpers/mergeReviewsHarness";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import type { ForgeChange } from "../forge";

vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

// Integration budget (docs/test-cohorts.md): real git, a project and its host for each case.
vi.setConfig({ testTimeout: 15_000 });

const git = (dir: string, ...args: string[]) =>
  execFileSync("git", ["-C", dir, "-c", "user.name=T", "-c", "user.email=t@localhost", ...args], {
    stdio: "pipe",
  })
    .toString()
    .trim();

const EVERY_WAY: MergeWays = { squash: true, rebase: true, merge: true };

/**
 * A project and the repository where it lives, a bare one standing in for GitHub: it keeps a
 * pull request's head at `refs/pull/23/head` and merges it the way the app asks, as GitHub's
 * three merge buttons write their commits. `upstream` is a history main never merged.
 */
async function projectOnHost(ways: MergeWays) {
  const at = await onGitHub(undefined, undefined, undefined, { realRange: true });
  const home = at.task.repoDir as string;
  const scratch = scratchDir("infinitary-merge-histories-");
  const repository = join(scratch, "host.git");
  const address = "https://github.com/x/y.git";
  execFileSync("git", ["init", "--quiet", "--bare", "--initial-branch=main", repository]);
  git(home, "remote", "add", "origin", address);
  git(home, "config", `url.${repository}.insteadOf`, address);
  git(home, "push", "--quiet", "origin", "main");
  const there = join(scratch, "working-copy");
  execFileSync("git", ["clone", "--quiet", repository, there]);
  const commit = (message: string) => {
    git(there, "commit", "--quiet", "--allow-empty", "-m", message);
    return git(there, "rev-parse", "HEAD");
  };
  git(there, "switch", "--quiet", "-c", "upstream");
  commit("feat: upstream's first");
  const upstream = commit("feat: upstream's second");
  git(there, "switch", "--quiet", "main");
  const main = commit("chore: the fork's own work");
  git(there, "push", "--quiet", "origin", "main");

  const sent: (MergeWay | undefined)[] = [];
  Object.assign(at.forge, {
    mergeWays: async () => ways,
    putIn: async (_change: ForgeChange, headSha: string, way?: MergeWay) => {
      sent.push(way);
      const tip = git(repository, "rev-parse", "main");
      const parents = way === "merge" ? [tip, headSha] : [tip];
      const sha = git(
        repository,
        "commit-tree",
        `${headSha}^{tree}`,
        "-m",
        "merged",
        ...parents.flatMap((parent) => ["-p", parent]),
      );
      git(repository, "update-ref", "refs/heads/main", sha);
      return { sha };
    },
  });
  /** A branch off main with one commit of its own, which merges `upstream` where asked. */
  const change = (branch: string, merges: boolean) => {
    git(there, "switch", "--quiet", "-c", branch, "main");
    commit("fix: the change's own work");
    if (merges) git(there, "merge", "--quiet", "--no-edit", "upstream");
    const head = git(there, "rev-parse", "HEAD");
    git(there, "push", "--quiet", "origin", "HEAD:refs/pull/23/head");
    return head;
  };
  const parents = () => git(repository, "show", "-s", "--format=%P", "main").split(" ");
  const mainHolds = (sha: string) => git(repository, "rev-list", "main").split("\n").includes(sha);
  return { ...at, home, there, main, upstream, sent, change, parents, mainHolds };
}

// Intent: a merge card's click keeps the parents of a change that merges another branch's
// history, instead of squashing them away. A fork's sync merged by a squash left git without
// the upstream commits, so the next sync met every conflict again.
describe("a merge card's click on a change that merges another history", () => {
  /** The task's own branch pushed to the host and brought to the project's folder. */
  async function ownChange(ways: MergeWays, merges: boolean) {
    const at = await projectOnHost(ways);
    const branch = at.task.branch as string;
    const head = at.change(branch, merges);
    git(at.there, "push", "--quiet", "origin", `HEAD:refs/heads/${branch}`);
    git(at.home, "fetch", "--quiet", "origin", `+refs/heads/${branch}:refs/heads/${branch}`);
    return { ...at, branch, head };
  }

  async function ownClick(ways: MergeWays, merges: boolean) {
    const { branch, head, ...at } = await ownChange(ways, merges);
    at.forge.change = {
      number: 23,
      url: "https://github.com/x/y/pull/23",
      branch,
      headSha: head,
      base: "main",
      title: "chore: sync upstream",
    };
    const merged = await at.service.merges.merge(at.task.id);
    expect(merged, merged.text).toMatchObject({ ok: true });
    return { ...at, head };
  }

  it("sends a merge commit, so main holds the other history's commits after it", async () => {
    const at = await ownClick(EVERY_WAY, true);

    expect(at.sent).toEqual(["merge"]);
    expect(at.parents()).toEqual([at.main, at.head]);
    expect(at.mainHolds(at.upstream)).toBe(true);
  });

  it("sends it in place of a rebase merge too, which would also leave that history out", async () => {
    const at = await ownClick({ squash: false, rebase: true, merge: true }, true);

    expect(at.sent).toEqual(["merge"]);
    expect(at.mainHolds(at.upstream)).toBe(true);
  });

  it("squashes a change of its own work as before", async () => {
    const at = await ownClick(EVERY_WAY, false);

    expect(at.sent).toEqual(["squash"]);
    expect(at.parents()).toEqual([at.main]);
  });

  it("keeps the project's own rule where it allows no merge commit", async () => {
    const at = await ownClick({ squash: true, rebase: true, merge: false }, true);

    expect(at.sent).toEqual(["squash"]);
    expect(at.mainHolds(at.upstream)).toBe(false);
  });

  it.each([
    [EVERY_WAY, "It goes in as a merge commit, which keeps that history, never as a squash."],
    [
      { ...EVERY_WAY, merge: false },
      "Its merge leaves that history out, since this project allows no merge commit",
    ],
  ])(
    "tells the crewmate how it goes in as the pull request opens, allowing %o",
    async (ways, told) => {
      const at = await ownChange(ways, true);
      at.forge.change = null;
      const opened = await at.service.publication.open(at.task.id, {
        title: "chore: sync upstream",
        body: "Brings upstream's work in.",
      });

      expect(opened).toContain(`this change merges another history, at ${at.upstream}`);
      expect(opened).toContain(told);
    },
  );

  it("tells the crewmate nothing of a change of its own work", async () => {
    const at = await ownChange(EVERY_WAY, false);
    at.forge.change = null;
    const opened = await at.service.publication.open(at.task.id, {
      title: "fix: its own work",
      body: "Fixes it.",
    });

    expect(opened).toContain("Opened");
    expect(opened).not.toContain("merges another history");
  });

  describe("read by its number, from a contributor's fork", () => {
    async function reviewed(merges: boolean) {
      const at = await projectOnHost(EVERY_WAY);
      const head = at.change("sync-upstream", merges);
      at.host.pull = openPull({
        headRepo: "contributor/y",
        branch: "sync-upstream",
        headSha: head,
      });
      const review = await at.prepare();
      return { ...at, head, click: () => at.service.reviews.mergeReview(at.task.id, review.id) };
    }

    it("sends a merge commit, read from the pull request's commits where the project lives", async () => {
      const at = await reviewed(true);

      expect(await at.click()).toMatchObject({ ok: true });
      expect(at.sent).toEqual(["merge"]);
      expect(at.parents()).toEqual([at.main, at.head]);
    });

    it("tells the reviewing crewmate how it goes in, past the branch rules too", async () => {
      const at = await reviewed(true);

      const ordinary = await at.service.checkTool.checkForCrew(at.task.id, { pull: 23 });
      expect(ordinary).toContain("It goes in as a merge commit, which keeps that history");
      at.host.pull = { ...at.host.pull, headRepo: "x/y", readiness: "blocked" };
      const past = await at.service.checkTool.checkForCrew(
        at.task.id,
        at.skipInput({ headSha: at.head }),
      );
      expect(past).toContain(
        "Its merge leaves that history out, since a merge that skips the branch rules is a squash",
      );
    });

    it("squashes one of its own work as before", async () => {
      const at = await reviewed(false);

      expect(await at.click()).toMatchObject({ ok: true });
      expect(at.sent).toEqual(["squash"]);
    });

    it("sends nothing and says so while its commits cannot be read", async () => {
      const at = await reviewed(true);
      git(at.home, "remote", "set-url", "origin", join(at.home, "gone.git"));

      const merged = await at.click();

      expect(merged).toMatchObject({ ok: false });
      expect(merged.text).toContain("the commits of #23 could not be read");
      expect(merged.text).toContain("nothing was sent; merge again");
      expect(at.sent).toEqual([]);
    });
  });
});
