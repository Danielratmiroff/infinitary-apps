import { nearestAncestor } from "../workspace/ancestry";
import { mergedHistories } from "../workspace/mergedHistories";
import type { BatchBranchVersion } from "./branchVersions";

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
