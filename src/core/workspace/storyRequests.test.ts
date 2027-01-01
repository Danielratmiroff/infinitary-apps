/**
 * The captain's ask for a third choice beside pull requests and local merge;
 * the limits on it: one settings flag per project, the saved delivery stays
 * direct-pr, and a project with nothing saved behaves as before.
 */
import { expect, it } from "vitest";
import { freshDatabase } from "../../../tests/helpers/database";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { parseInvokeRequest } from "../../shared/ipc";
import { projectSettingsRead } from "../../shared/projectSettingsRead";
import type { CoreServices } from "../coreServices";
import { repoHandlers } from "../dispatcher/repoHandlers";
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

it("saves the value a phone sends as the delivery, and drops the choice on its next pick", async () => {
  const db = freshDatabase();
  const repos = new RepoRegistry(db, `${scratchDir("story-phone-")}/fleet`);
  const { repo } = await repos.setup({ kind: "init", name: "meter" });
  repos.configure(repo.id, { origin: "https://github.com/examples/meter.git" });
  const configure = repoHandlers({
    repos,
    tasks: { invalidatePresentation: () => {} },
    broadcastEvent: () => {},
    projectContributions: { clearPushAddress: async () => {} },
  } as unknown as CoreServices)["inf:repos:configure"];
  // The native pickers know no switch: they send what was picked as the delivery,
  // and every request is read against the contract before its handler runs.
  const send = async (changes: object) =>
    configure(...parseInvokeRequest("inf:repos:configure", [repo.id, changes]));
  const pick = (delivery: string) => send({ delivery });

  await pick("story-pr");
  expect(repos.get(repo.id)).toMatchObject({ delivery: "direct-pr", storyRequests: true });
  // The first mate reads the choice with the project's other settings.
  expect(projectSettingsRead(repos.list())).toContainEqual(
    expect.objectContaining({ id: repo.id, storyRequests: true }),
  );

  await pick("direct-pr");
  expect(repos.get(repo.id)?.storyRequests).toBe(false);

  await expect(send({ delivery: "local-only", storyRequests: true })).rejects.toThrow(
    "storyRequests needs delivery direct-pr",
  );
});
