/**
 * The captain's ask for a third choice beside pull requests and local merge;
 * the limits on it: one settings flag per project, the saved delivery stays
 * direct-pr, and a project with nothing saved behaves as before.
 */
import { expect, it } from "vitest";
import { freshDatabase } from "../../../tests/helpers/database";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { RepoRegistry } from "./repoRegistry";

it("keeps the choice beside a saved delivery of direct-pr, until another delivery is chosen", async () => {
  const db = freshDatabase();
  const fleet = `${scratchDir("story-flag-")}/fleet`;
  const repos = new RepoRegistry(db, fleet);
  const { repo } = await repos.setup({ kind: "init", name: "meter" });
  repos.configure(repo.id, { delivery: "direct-pr" });
  expect(repos.get(repo.id)?.storyRequests).toBe(false);

  repos.configure(repo.id, { storyRequests: true });
  expect(new RepoRegistry(db, fleet).get(repo.id)).toMatchObject({
    delivery: "direct-pr",
    storyRequests: true,
  });

  repos.configure(repo.id, { delivery: "local-only" });
  repos.configure(repo.id, { delivery: "direct-pr" });
  expect(repos.get(repo.id)?.storyRequests).toBe(false);
});
