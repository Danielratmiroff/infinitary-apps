import type { SeatToolName } from "./seatRegistry";

/**
 * The changes a first mate asked for on a line that did not run
 * (docs/axi-commands/call-that-never-ran.md). A line is refused whole, so
 * one bad command on it stops a good request beside it, and a first mate that
 * fixes only the bad one goes on as if the request went out. Each is kept here
 * until it runs or the first mate is told of it by name, once: by the refusal of
 * the next card that leaves it out, or by a wake when the turn ends first.
 */

/** A call as its line wrote it; one whose flags did not parse has no params. */
export type LineCall = {
  tool: string;
  command: string;
  verb: string;
  params?: Record<string, unknown>;
};

/** Calls that only look: nothing is missing when one did not run. Any other tool counts as a change. */
const READS: ReadonlySet<string> = new Set<SeatToolName>([
  "app_state",
  "crew_status",
  "integrations",
  "knowledge",
  "locate_project",
  "open_work",
  "read_project_file",
  "search_project",
  "sql",
  "supervision_log",
  "tasks",
]);

/** Calls whose words the captain reads or hears, where a request that never went out would be told as sent. */
const TELLS_CAPTAIN: ReadonlySet<string> = new Set<SeatToolName>(["emit_card", "say_on_call"]);

function targetOf({ params }: LineCall): string | undefined {
  const target = params?.task_id ?? params?.card_id;
  return typeof target === "string" ? target : undefined;
}

/** A call in the words a refusal names it by, such as "infinitary-crew-axi steer for INF-12". */
export function callNamed(call: LineCall): string {
  const target = targetOf(call);
  // i18n-exempt: served to the first mate in English
  return `${call.command} ${call.verb}${target ? ` for ${target}` : ""}`;
}

/** `held` less the one call `call` makes again: the same tool, about the same task or card where both name one. */
function without(held: readonly LineCall[], call: LineCall): LineCall[] {
  const at = held.findIndex((each) => {
    if (each.tool !== call.tool) return false;
    const [was, is] = [targetOf(each), targetOf(call)];
    return was === undefined || is === undefined || was === is;
  });
  return at < 0 ? [...held] : held.toSpliced(at, 1);
}

export class UnrunCalls {
  private held: LineCall[] = [];

  /** These did not run. One held already from an earlier line is held once. */
  keep(calls: readonly LineCall[]): void {
    this.held = [
      ...calls.reduce(without, this.held),
      ...calls.filter(({ tool }) => !READS.has(tool) && !TELLS_CAPTAIN.has(tool)),
    ];
  }

  ran(call: LineCall): void {
    this.held = without(this.held, call);
  }

  /** What a line that speaks to the captain leaves out, each named once: after that the choice is the first mate's. */
  leftOutOf(line: readonly LineCall[]): string[] {
    if (!line.some(({ tool }) => TELLS_CAPTAIN.has(tool))) return [];
    const left = line.reduce(without, this.held);
    this.held = this.held.filter((call) => !left.includes(call));
    return left.map(callNamed);
  }

  /** Everything still held, named, as the turn ends. */
  take(): string[] {
    const left = this.held.map(callNamed);
    this.held = [];
    return left;
  }
}
