/**
 * The captain's ask for the third delivery choice: a project that opens one
 * request per story "does not create a bunch of MRs automatically"; the
 * request opens on the captain's click.
 */
import { expect, it } from "vitest";
import { FakeForge, insertDirectPrTask, setup } from "../../../tests/helpers/prCiHarness";
import { stoppedCall } from "../policy/actionGateService";
import { git } from "../workspace/git";

const input = { title: "feat: ship the story", body: "One request." };

/** `elsewhere` is the forge of a second project, which the task may open a change in. */
async function readyTask(storyRequests: boolean, elsewhere?: FakeForge) {
  const forge = new FakeForge();
  forge.change = null;
  const h = setup({
    forge,
    forgeFor: (repo) => (repo?.origin?.includes("octo/dotfiles") && elsewhere) || forge,
  });
  await insertDirectPrTask(h.tasks, h.repos);
  const task = h.tasks.get("ab12cd34");
  if (!task?.repoId || !task.branch) throw new Error("no task");
  h.repos.configure(task.repoId, { storyRequests });
  const branch = task.branch;
  const dir = task.repoDir;
  // A CI machine has no git identity of its own.
  await git(dir, ["config", "user.name", "Test"]);
  await git(dir, ["config", "user.email", "test@localhost"]);
  await git(dir, ["commit", "--allow-empty", "-m", "chore: start"]);
  await git(dir, ["branch", branch]);
  forge.opened = { ...forge.opened, headSha: await git(dir, ["rev-parse", branch]) };
  const click = () =>
    h.tasks.delivery.recordAllowance(task.id, {
      words: 'Open the request, on the card "Ready"',
      covers: "opening it",
      card: "ready",
      at: 1,
      gate: `open-request:${branch}`,
    });
  return { ...h, task, branch, click };
}

it("holds a new request until the captain's click, which opens that one request", async () => {
  const { service, tasks, forge, task, branch, click } = await readyTask(true);

  expect(await service.publication.open(task.id, input)).toContain("Nothing was opened");
  expect(forge.drafts).toHaveLength(0);
  expect(stoppedCall(tasks.timeline(task.id), `open-request:${branch}`)).toMatchObject({
    tool: "open_change",
  });

  click();
  expect(await service.publication.open(task.id, input)).toContain("Opened pull request #42");
  expect(forge.bases).toEqual(["main"]);
  // The click was for that request: once it is closed, another on the branch needs its own.
  forge.change = null;
  expect(await service.publication.open(task.id, input)).toContain("Nothing was opened");
  expect(forge.drafts).toHaveLength(1);
});

it("uses up the click when the retry finds the request the lost answer opened", async () => {
  const { service, tasks, forge, task, branch, click } = await readyTask(true);
  const open = forge.openChange.bind(forge);
  forge.openChange = async (request) => {
    await open(request);
    forge.openChange = open;
    throw new Error("The host's answer was lost.");
  };
  click();
  await service.publication.open(task.id, input);

  await service.publication.open(task.id, input);

  expect(forge.drafts).toHaveLength(1);
  expect(tasks.gateAllowances.find(task.id, `open-request:${branch}`)).toBeUndefined();
});

it("opens at once where the project has the choice off", async () => {
  const { service, forge, task } = await readyTask(false);
  await service.publication.open(task.id, input);
  expect(forge.drafts).toHaveLength(1);
});

it("holds a request into another project that has the choice on", async () => {
  const dotfiles = new FakeForge();
  dotfiles.change = null;
  const { service, repos, task } = await readyTask(false, dotfiles);
  const { repo: other } = await repos.setup({ kind: "init", name: "dotfiles" });
  repos.configure(other.id, {
    origin: "https://github.com/octo/dotfiles.git",
    delivery: "direct-pr",
    storyRequests: true,
  });

  const answer = await service.publication.open(task.id, {
    ...input,
    repository: "dotfiles",
    branch: "feat/aliases",
  });

  expect(answer).toContain("Nothing was opened");
  expect(dotfiles.calls.filter((call) => call.startsWith("openChange"))).toEqual([]);
});
