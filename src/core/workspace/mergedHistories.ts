import { git } from "./git";

/**
 * The other histories a change merges and the branch it goes onto lacks, as
 * the newest commit of each (docs/forge.md, "A change that merges another
 * history"): a squash would leave git without them, so a later merge from
 * there would meet every earlier conflict again. Read from the merges on the
 * change's own line, oldest first, past `without`, what the branch it goes
 * onto and the changes it is built on already hold.
 *
 * Two copies of the change's own branch joined by a pull are one history: they
 * part at a commit that is the change's own, where another history parts at
 * one already held, by an earlier merge of the change included, or nowhere.
 */
export async function mergedHistories(
  repoDir: string,
  head: string,
  without: readonly string[],
): Promise<string[]> {
  const found: string[] = [];
  const held = async (commit: string) =>
    !(await git(repoDir, [
      "rev-list",
      "--max-count=1",
      commit,
      ...[...without, ...found].map((tip) => `^${tip}`),
      "--",
    ]));
  const merges = await git(repoDir, [
    "rev-list",
    "--reverse",
    "--first-parent",
    "--merges",
    "--parents",
    head,
    ...without.map((tip) => `^${tip}`),
    "--",
  ]);
  for (const line of merges.split("\n").filter(Boolean)) {
    const [, own = "", ...others] = line.split(" ");
    for (const other of others) {
      if (await held(other)) continue;
      const parted = await git(repoDir, ["merge-base", own, other]).catch((caught: unknown) => {
        // `git merge-base` ends with 1 for two commits that share no history.
        if ((caught as { code?: unknown }).code === 1) return undefined;
        throw caught;
      });
      if (parted === undefined || (await held(parted))) found.push(other);
    }
  }
  if (found.length < 2) return found;
  return (await git(repoDir, ["merge-base", "--independent", ...found])).split("\n");
}
