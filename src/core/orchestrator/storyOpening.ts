import type { RepoView } from "@shared/repos";
import { appTool } from "../axi/appToolWords";
import type { TaskService } from "../tasks/taskService";

/** The key the captain's yes names to open this branch's one request. */
export const storyOpeningKey = (branch: string) => `open-request:${branch}`;

/**
 * Where the project opens one request per story, the words that hold a new
 * request until the captain's click, or undefined once they gave it.
 */
export function storyOpeningHold(
  tasks: TaskService,
  repo: RepoView | undefined,
  taskId: string,
  branch: string,
  title: string,
): string | undefined {
  if (repo?.storyRequests !== true) return undefined;
  const key = storyOpeningKey(branch);
  if (tasks.gateAllowances.find(taskId, key)) return undefined;
  tasks.noteActionVerdict(
    taskId,
    {
      tool: "open_change",
      key,
      run: false,
      step: "ask",
      mode: "ask",
      input: JSON.stringify({ branch, title }),
    },
    // i18n-exempt: the saved verdict, read by agents
    "Held the request until the captain opens it.",
  );
  // i18n-exempt: served to the crewmate in open_change's answer
  return `This project opens one request per story, on the captain's click. Nothing was opened. If this task is one sub-task of a story, commit, push nothing and report it with needs_firstmate, so one last task combines the sub-tasks. Otherwise show the finished work on a card whose yes action carries allows.gate ${key}, then open it again after that click.`;
}

/** Use up the yes once its request is open, so a later request on this branch asks again. */
export function spendStoryYes(tasks: TaskService, taskId: string, branch: string): void {
  const key = storyOpeningKey(branch);
  const card = tasks.gateAllowances.find(taskId, key);
  if (card) tasks.gateAllowances.spend(taskId, card, key);
}

/** GitLab opens a merge request from a push that asks for one, past every hold on open_change. */
export function storyPushRefusal(
  repos: readonly RepoView[],
  isHere: (repo: RepoView) => boolean,
  options: readonly string[],
): string | undefined {
  if (!options.some((option) => option.startsWith("merge_request."))) return undefined;
  if (!repos.some((repo) => repo.storyRequests === true && isHere(repo))) return undefined;
  // i18n-exempt: git prints it to the agent that pushed
  return `this project opens one request per story, on the captain's click; push without merge_request options and open it with ${appTool("open_change")}`;
}
