import type {
  ChangePresentation,
  ChangePresentationRecord,
  PresentationPublication,
  PresentationRecovery,
} from "@shared/changePresentation";
import { appTool } from "../axi/appToolWords";
import {
  changeTitle,
  type Forge,
  type ForgeChange,
  PresentationAroundError,
  presentationLines,
  readPresentationRegion,
  replacePresentationRegion,
  storyAlone,
  type WhichChange,
} from "../forge";
import type { StoryRequest } from "../storage/changeProjection";
import type { PresentationLedger } from "./changePresentations";
import { hostWords } from "./storyHostWords";

/** An earlier publication whose outcome is unknown, settled by reading the change where the project lives. */
export class StoryReconciliation {
  constructor(
    private readonly host: {
      tasks: PresentationLedger;
      ledgerAt: (
        taskId: string,
        branch: string,
        at: StoryRequest | undefined,
      ) => ChangePresentationRecord;
      required: (record: ChangePresentationRecord | undefined) => ChangePresentationRecord;
      confirm: (
        taskId: string,
        branch: string,
        publication: PresentationPublication,
        at: StoryRequest,
      ) => Promise<void>;
    },
  ) {}

  async reconcile(
    story: ChangePresentation,
    publication: PresentationPublication,
    forge: Forge,
    branch: string,
    at: StoryRequest,
    which: WhichChange | undefined,
    recovery?: PresentationRecovery,
    observed?: ForgeChange,
  ): Promise<ForgeChange | undefined> {
    const found = observed ?? (await forge.changeFor(branch, which));
    const ledger = this.host.ledgerAt(story.taskId, branch, at);
    const words = hostWords(forge);
    const written = [publication, ledger.published].map((entry) =>
      entry?.wholeDescription ? undefined : entry?.region,
    );
    if (found && (publication.number === undefined || publication.number === found.number)) {
      const body = presentationLines(found.body ?? "");
      const readRegion = () => readPresentationRegion(body, story.taskId, written);
      const region = publication.wholeDescription ? body : readRegion();
      const lastPublished = ledger.published;
      const restored =
        lastPublished &&
        (lastPublished.wholeDescription ? body : readRegion()) ===
          presentationLines(lastPublished.region);
      if (region === presentationLines(publication.region)) {
        await this.host.confirm(story.taskId, branch, { ...publication, number: found.number }, at);
        return found;
      }
      if (
        restored ||
        (ledger.reconciled && region === presentationLines(ledger.reconciled.region))
      ) {
        this.host.tasks.delivery.updateChangePresentation(
          story.taskId,
          (record) => ({
            ...this.host.required(record),
            publication: ledger.published,
          }),
          branch,
          at,
        );
        const text = restored ? "The last confirmed story" : "The reviewed edit";
        throw new Error(
          `${text} is still on ${words.place}. Its state is restored; call ${appTool("open_change")} deliberately to retry the replacement.`,
        );
      }
      // A deliberate replacement is bound to the exact edit shown on the crewmate’s card.
      if (
        recovery?.replaceRegion !== undefined &&
        region === presentationLines(recovery.replaceRegion) &&
        found.number !== undefined
      ) {
        this.host.tasks.delivery.updateChangePresentation(
          story.taskId,
          (record) => ({
            ...this.host.required(record),
            publication: ledger.published,
            reconciled: {
              number: found.number as number,
              region,
              story:
                (!publication.wholeDescription && storyAlone(region, story.taskId, written)) ||
                undefined,
            },
          }),
          branch,
          at,
        );
        return undefined;
      }
      if (publication.wholeDescription)
        throw new Error(
          `The full description did not read back exactly. Show the current ${words.change} description and the proposed one on a card; after a deliberate replacement choice pass the exact current body as recovery.replaceRegion.`,
        );
      replacePresentationRegion(
        found.body ?? "",
        publication.region,
        publication.region,
        story.taskId,
        written,
      );
    }
    if (publication.number !== undefined || ledger.published) {
      throw new Error(
        `The published ${words.change} is no longer open. Publication stops; it will not be reopened or replaced. Close this task or reopen that ${words.change} deliberately on ${words.place} before continuing.`,
      );
    }
    if (recovery?.retryOpening || publication.retryOpening) {
      // The host permits only one open change for the branch and its target; the fresh read above found none.
      this.host.tasks.delivery.updateChangePresentation(
        story.taskId,
        (record) => ({
          ...this.host.required(record),
          publication: { ...publication, retryOpening: true },
        }),
        branch,
        at,
      );
      return undefined;
    }
    throw new Error(
      `The earlier ${words.change} write remains uncertain; absence is not proof that it failed. No request was resent. A deliberate ${appTool("open_change")} with recovery.retryOpening may try opening again; ${words.oneOpen}.`,
    );
  }
}

/**
 * INF-717: a version-2 story's title is its change's title too. Answers the title
 * to send with the story when the change still carries the one the app left there, or none when
 * it already reads the story's; a person's rename sends nothing and is said.
 */
export function renameFor(
  story: ChangePresentation,
  record: ChangePresentationRecord,
  current: ForgeChange | null,
  forge: Forge,
  title: string,
): string | undefined {
  if (story.version !== 2 || !current) return undefined;
  const hosted = changeTitle(forge.kind, current);
  if (hosted === undefined || hosted === title) return undefined;
  if (forge.storyInComment) return undefined;
  const published = record.published;
  const left = published?.title;
  if (hosted === left) return title;
  // A publication before INF-717 kept no title, and the app set one only on opening. Its own
  // version-2 story's title is the app's; the record no longer keeps any older one.
  if (
    published &&
    left === undefined &&
    record.revisions.find((saved) => saved.revision === published.revision && saved.version === 2)
      ?.title === hosted
  )
    return title;
  const words = hostWords(forge);
  throw new PresentationAroundError(
    `Nothing was sent: the ${words.change}'s title on ${words.place} reads "${hosted}", not the story's "${title}". ${left === undefined ? "The app has no record of setting that title." : `The app last left "${left}" there, so someone renamed it.`} To keep that title, prepare the story with it and call ${appTool("open_change")} again. To use the story's title instead, ask the captain on a card first, then set the title alone with ${appTool("github_write")} and call ${appTool("open_change")} again.`,
  );
}
