import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";
import { beforeAll, describe, expect, it, onTestFinished } from "vitest";
import { buildLoadSupervisor } from "../../../scripts/build-load-supervisor";
import { AXI_BIN } from "../../../tests/helpers/loadWrapperAnswers";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { AXI_ADDRESS_ENV, AXI_KEY_ENV } from "../axi/channel";
import { hostEnv } from "../hostEnv";

const ROOT = resolve(__dirname, "../../..");
const SUPERVISOR = join(ROOT, "vendor/load-bin/infinitary-load-supervisor");

beforeAll(() => buildLoadSupervisor(), 60_000);

/** A program that never ends by itself and loses the first termination signal, as one that comes just after a fork can be. */
const LOSES_ONE = `
const { appendFileSync, writeFileSync } = require("node:fs");
process.once("SIGTERM", () => appendFileSync(process.env.STAND_IN_LOST, "lost\\n"));
setInterval(() => {}, 60_000);
writeFileSync(process.env.STAND_IN_UP, "");
`;

/**
 * A run as its wrapper hands it to the native supervisor, with the real receipt worker. `stand`
 * puts the program above in place of one helper: the whole request, the pause between two
 * requests, or the real launcher's curl.
 */
function startRun(
  supervisor: string,
  stand: "request" | "pause" | "curl",
  program: (up: string) => string,
) {
  const dir = scratchDir("load-lost-stop-");
  const up = join(dir, "up");
  const lost = join(dir, "lost");
  const asked = join(dir, "asked");
  writeFileSync(lost, "");
  writeFileSync(join(dir, "key"), "");
  writeFileSync(join(dir, "loses-one.cjs"), LOSES_ONE);
  const losesOne = `exec '${process.execPath}' '${join(dir, "loses-one.cjs")}'\n`;
  const script = (name: string, text: string) =>
    writeFileSync(join(dir, name), text, { mode: 0o755 });
  copyFileSync(join(AXI_BIN, "infinitary-load-run"), join(dir, "infinitary-load-run"));
  script("sleep", `#!/bin/sh\n${losesOne}`);
  script("curl", `#!/bin/sh\n${losesOne}`);
  const launcher = {
    request: `#!/bin/sh\n: > '${asked}'\n${losesOne}`,
    pause: "#!/bin/sh\nprintf 'error: lost\\ncode: RECEIPT_UNREACHED\\n'\nexit 1\n",
    curl: readFileSync(join(AXI_BIN, "infinitary-load-axi"), "utf8").replace(
      "curl=/usr/bin/curl",
      `curl='${join(dir, "curl")}'`,
    ),
  };
  script("infinitary-load-axi", launcher[stand]);
  const env = hostEnv({
    STAND_IN_UP: up,
    STAND_IN_LOST: lost,
    [AXI_ADDRESS_ENV]: "127.0.0.1:9",
    [AXI_KEY_ENV]: join(dir, "key"),
  });
  const run = spawn(
    supervisor,
    [join(dir, "infinitary-load-run"), "stand-in", "/bin/sh", "-c", program(up)],
    { env: { ...env, PATH: `${dir}${delimiter}${env.PATH}` }, detached: true, stdio: "ignore" },
  );
  const group = run.pid;
  if (group === undefined) throw new Error("the supervisor did not start");
  onTestFinished(() => {
    if (run.exitCode === null && run.signalCode === null) process.kill(-group, "SIGKILL");
  });
  return {
    ended: once(run, "exit").then(([code]) => code as number | null),
    groupLeft: () => {
      try {
        return process.kill(-group, 0);
      } catch {
        return false;
      }
    },
    lost: () => readFileSync(lost, "utf8"),
    asked: () => existsSync(asked),
  };
}

/**
 * The bug: a termination signal that comes just after a fork runs the parent's handler in the new
 * child and is lost, so a run whose program had ended, or was cancelled, stayed for up to five
 * minutes while the app was away or silent. A heavy run ends as its program does, whichever helper
 * lost the signal. A cancel ends the program first, so it takes the same way from there.
 * Failure: the run never ends, ends with a status that is not its program's, or leaves a helper.
 */
describe("a heavy run whose program ended while a helper loses the signal that stops it", () => {
  it.each([
    ["the receipt's request", "request"],
    ["the pause between two requests", "pause"],
    ["the request's curl", "curl"],
  ] as const)("ends when %s loses it", async (_, stand) => {
    const run = startRun(
      SUPERVISOR,
      stand,
      (up) => `until [ -e '${up}' ]; do /bin/sleep 0.01; done; exit 3`,
    );
    expect(await run.ended).toBe(3);
    expect(run.lost()).toBe("lost\n");
    expect(run.groupLeft()).toBe(false);
  });

  // The supervisor's own source, whose second child, the receipt worker, gets the signal as its
  // fork returns. That worker ends there: asking for a program that ended would be refused.
  it("ends before the receipt worker asks anything when the signal comes as that worker forks", async () => {
    const dir = scratchDir("load-lost-stop-fork-");
    const source = join(dir, "supervisor.c");
    writeFileSync(
      source,
      `#include <signal.h>
#include <unistd.h>
static pid_t signalled_fork(void) {
  static int forks;
  pid_t child = fork();
  if (child == 0 && forks == 1) kill(getpid(), SIGTERM);
  forks++;
  return child;
}
#define fork signalled_fork
#include "${join(ROOT, "scripts/load-supervisor.c")}"
`,
    );
    const supervisor = join(dir, "supervisor");
    const built = spawnSync("cc", ["-O2", "-o", supervisor, source], {
      encoding: "utf8",
      env: hostEnv({ TMPDIR: dir }),
    });
    expect(built.stderr).toBe("");
    const run = startRun(supervisor, "request", () => "exit 3");
    expect(await run.ended).toBe(3);
    expect(run.asked()).toBe(false);
    expect(run.groupLeft()).toBe(false);
  });
});
