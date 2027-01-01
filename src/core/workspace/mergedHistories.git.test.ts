import { execFileSync } from "node:child_process";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { mergedHistories } from "./mergedHistories";

vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

// Integration budget (docs/test-cohorts.md): real git, the slowest case under a second.
vi.setConfig({ testTimeout: 5_000 });

// Intent: a merge card's click keeps the parents of a change that merges another branch's
// history, so git can say which histories a change brings that its target branch lacks.
describe("the histories a change merges that its target branch lacks", () => {
  let dir: string;
  let tree: string;
  /** Commits stay apart only by their message, so each names itself. */
  const commit = (message: string, ...parents: string[]) =>
    git("commit-tree", tree, "-m", message, ...parents.flatMap((parent) => ["-p", parent]));
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", dir, "-c", "user.name=T", "-c", "user.email=t@localhost", ...args], {
      input: "",
    })
      .toString()
      .trim();

  beforeEach(() => {
    dir = scratchDir("infinitary-merged-histories-");
    execFileSync("git", ["init", "--quiet", dir]);
    tree = git("mktree");
  });

  it("names the upstream commit a fork's sync merges, whatever its own commits and merges of main", async () => {
    const start = commit("start");
    const upstream = commit("upstream 2", commit("upstream 1", start));
    const main = commit("the fork's own work", start);
    const sync = commit("merge upstream", commit("before", main), upstream);
    const moved = commit("main moved", main);
    const head = commit("after", commit("merge main", sync, moved));

    expect(await mergedHistories(dir, head, [moved])).toEqual([upstream]);
    // A second sync on the same branch: its newest commit holds the first one's.
    const later = commit("upstream 3", upstream);
    expect(await mergedHistories(dir, commit("sync again", head, later), [moved])).toEqual([later]);
  });

  it("names nothing for a change of its own work, with its target branch merged in or not", async () => {
    const main = commit("start");
    const moved = commit("main moved", main);
    const work = commit("work", main);

    expect(await mergedHistories(dir, work, [moved])).toEqual([]);
    expect(await mergedHistories(dir, commit("merge main", work, moved), [moved])).toEqual([]);
    // A history brought as a squash is the change's own work.
    expect(await mergedHistories(dir, commit("upstream, squashed", work), [moved])).toEqual([]);
    expect(await mergedHistories(dir, moved, [moved])).toEqual([]);
  });

  it("takes two copies of the change's own branch joined by a pull as one history", async () => {
    const main = commit("start");
    const first = commit("first", main);
    const here = commit("here", first);
    const there = commit("there", first);

    expect(await mergedHistories(dir, commit("pull", here, there), [main])).toEqual([]);
  });

  it("names another branch the change merges, a history with no commit in common and each of several", async () => {
    const main = commit("start");
    const work = commit("work", main);
    const branch = commit("another branch", main);
    const apart = commit("imported project");

    expect(await mergedHistories(dir, commit("merge it", work, branch), [main])).toEqual([branch]);
    expect(await mergedHistories(dir, commit("import it", work, apart), [main])).toEqual([apart]);
    expect(
      (await mergedHistories(dir, commit("merge both", work, branch, apart), [main])).sort(),
    ).toEqual([apart, branch].sort());
  });

  it("leaves out a history another of its targets already holds", async () => {
    const main = commit("start");
    const builtOn = commit("the change it is built on", main);
    const head = commit("merge it", commit("work", main), builtOn);

    expect(await mergedHistories(dir, head, [main, builtOn])).toEqual([]);
  });
});
