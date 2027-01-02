import { expect, it } from "vitest";
import { arrange, BRANCH, HEAD, TASK } from "../../../tests/helpers/changePresentationsHarness";
import type { Forge } from "../forge";
import { stageChangePresentation } from "../pi/changePresentation";
import type { PriorPublishedStory } from "./priorStory";

const description = `## Why

The handoff keeps the report attached to its original review.

## Verification

| Scenario | Result |
| --- | --- |
| Reopen the report | The evidence stays attached. |

Closes #24`;
const squash = {
  subject: "fix(reports): keep evidence attached to its review",
  body: "Retain the evidence reference when reopening a report.\n\nRefs: #24",
};

async function gitLabStory() {
  const at = await arrange();
  if (!at.forge.attachments) throw new Error("The test forge has no attachment interface");
  const forge: Forge = {
    ...at.forge,
    kind: "gitlab",
    host: "gitlab.com",
    place: "GitLab",
    attachments: {
      ...at.forge.attachments,
      upload: async (_destination, asset) => {
        await at.upload();
        return { url: `/uploads/${asset.sha256.slice(0, 32)}/picture.webp` };
      },
      destination: async () => ({
        host: "gitlab.com",
        projectId: 1422452335,
        fullName: "example-studio/evidence-sample",
        visibility: "private",
      }),
    },
  };
  const prepare = async (fullDescription?: string) => {
    const staged = await stageChangePresentation(
      { ...at.draft, projectText: undefined, fullDescription, squash },
      { taskId: TASK, worktree: at.worktree, dir: at.media },
    );
    return at.service.prepare(TASK, staged, forge);
  };
  const publish = (revision: number, reviewedBody?: string, prior?: PriorPublishedStory) =>
    at.service.publish(
      TASK,
      revision,
      forge,
      BRANCH,
      at.draft.title,
      "passed",
      reviewedBody === undefined ? undefined : { replaceRegion: reviewedBody },
      undefined,
      prior && { prior },
    );
  return { at, forge, prepare, publish };
}

it("publishes only the runbook's GitLab text but keeps the saved merge card and squash (PERS-15)", async () => {
  const { at, forge, prepare, publish } = await gitLabStory();
  const revision = await prepare(description);
  const change = await publish(revision);
  expect(change.body).toBe(description);
  expect(at.upload).not.toHaveBeenCalled();

  const card = await at.service.completion(TASK, revision, HEAD, BRANCH, change.number);
  expect(card.body).toContain(at.draft.why[0]);
  expect(card.body).not.toContain(description);
  await expect(at.service.assertPublished(TASK, change, forge)).resolves.toMatchObject({
    squashSubject: squash.subject,
    squashMessage: squash.body,
  });
  await expect(
    at.service.assertPublished(
      TASK,
      { ...change, body: `${description}\n\nNeeds a follow-up.` },
      forge,
    ),
  ).rejects.toThrow("Reconcile the squash subject and body");
});

it("replaces an existing GitLab story only against the reviewed whole body (PERS-15)", async () => {
  const { at, prepare, publish } = await gitLabStory();
  const old = await publish(await prepare());
  const reviewedBody = `${old.body}\n\nReview note: recheck the import.`;
  const newerBody = `${reviewedBody}\n\nImport confirmed.`;
  at.change = { ...old, body: newerBody };
  const revision = await prepare(description);
  await expect(publish(revision, reviewedBody)).rejects.toThrow("exact current body");
  expect(at.change?.body).toBe(newerBody);
  expect((await publish(revision, newerBody)).body).toBe(description);
});

it("recovers an uncertain full-description write only from an exact GitLab reading (PERS-15)", async () => {
  const { at, forge, prepare, publish } = await gitLabStory();
  const open = forge.openChange;
  forge.openChange = async (input) => {
    const opened = await open(input);
    at.change = { ...opened, body: `${description}\n\nReview note: recheck the import.` };
    throw new Error("GitLab did not acknowledge the write");
  };
  const revision = await prepare(description);
  await expect(publish(revision)).rejects.toThrow("did not acknowledge");
  at.restart();
  await expect(publish(revision)).rejects.toThrow("did not read back exactly");
  expect(at.open).toHaveBeenCalledTimes(1);
  expect(at.update).not.toHaveBeenCalled();
  if (!at.change) throw new Error("GitLab has no request to read back");
  at.change = { ...at.change, body: description };
  const recovered = await publish(revision);
  await expect(at.service.assertPublished(TASK, recovered, forge)).resolves.toMatchObject({
    squashMessage: squash.body,
  });
});

it("takes over a closed task's whole GitLab text only while nobody edited it", async () => {
  const { at, prepare, publish } = await gitLabStory();
  const region = "## Why\n\nThe earlier task wrote all of this.";
  const prior: PriorPublishedStory = {
    taskId: "closed-task",
    number: 24,
    region,
    written: [],
    wholeDescription: true,
  };
  const open = { branch: BRANCH, headSha: HEAD, number: 24, url: "https://gitlab.com/24" };
  const adopt = async (fullDescription?: string) =>
    publish(await prepare(fullDescription), undefined, prior);

  at.change = { ...open, title: at.draft.title, body: `${region}\n\nA person's note.` };
  await expect(adopt(description)).rejects.toThrow("differs from the last full description");
  at.change = { ...open, title: at.draft.title, body: region };
  await expect(adopt()).rejects.toThrow("no generated region to replace");
  expect(at.update).not.toHaveBeenCalled();
  expect((await adopt(description)).body).toBe(description);
});
