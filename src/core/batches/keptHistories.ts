import type { BatchChange, BatchMember } from "@shared/batches";
import { nearestAncestor, readableCommits } from "../workspace/ancestry";
import { mergedHistories } from "../workspace/mergedHistories";
import type { BatchBranchVersion } from "./branchVersions";
import type { CombineInput } from "./combine";

/**
 * The other histories (`mergedHistories`) a change's commit keeps. A batch or practice version the
 * change was rebuilt on is none of them: it holds other changes, whose commits the batch writes.
 */
export async function keptHistories(
  repoDir: string,
  head: string,
  without: readonly string[],
  versions: readonly BatchBranchVersion[],
): Promise<string[]> {
  const written = versions.map((version) => version.head);
  const kept: string[] = [];
  for (const history of await mergedHistories(repoDir, head, without))
    if (!written.includes(history) && !(await nearestAncestor(repoDir, history, written)))
      kept.push(history);
  return kept;
}

/**
 * A change as a combine carries it past the commits of `without`: the generated files and the
 * histories an earlier combine kept are read again.
 */
export async function carriedChange<
  T extends BatchChange & Pick<BatchMember, "generatedKept" | "histories">,
>(
  { repoDir, mergeCommits, versions }: Pick<CombineInput, "repoDir" | "mergeCommits" | "versions">,
  change: T,
  without: readonly (string | undefined)[],
): Promise<Omit<T, "generatedKept" | "histories"> & Pick<BatchMember, "histories">> {
  const { generatedKept: _kept, histories: _merged, ...rest } = change;
  // The merge a project that allows no merge commit takes would leave them out.
  if (mergeCommits === false) return rest;
  // A version this clone cannot read is in no history it holds, and git refuses to leave it out.
  const held = await readableCommits(
    repoDir,
    without.filter((commit) => commit !== undefined),
  );
  const histories = await keptHistories(repoDir, change.head, held, versions ?? []);
  return histories.length ? { ...rest, histories } : rest;
}
