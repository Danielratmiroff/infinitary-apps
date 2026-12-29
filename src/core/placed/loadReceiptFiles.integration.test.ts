import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { delimiter, join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { AXI_BIN } from "../../../tests/helpers/loadWrapperAnswers";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { AXI_ADDRESS_ENV, AXI_KEY_ENV } from "../axi/channel";
import { hostEnv } from "../hostEnv";

/**
 * The receipt worker of a started run, as its supervisor starts it: the real wrapper, launcher
 * and curl, with this process as its living program and an app that takes the receipt and never
 * answers. The `mktemp` first on its search path makes the file with the system's own, keeps it
 * in `files`, and signals the whole group as a cancel does before it says the name of file number
 * `cancelAt`. No timing decides where the signal lands.
 */
async function startReceipt(cancelAt: number) {
  const dir = scratchDir("load-receipt-files-");
  const files = join(dir, "files");
  const standIns = join(dir, "bin");
  for (const folder of [files, standIns]) mkdirSync(folder);
  const made = join(dir, "made");
  writeFileSync(made, "");
  writeFileSync(
    join(standIns, "mktemp"),
    `#!/bin/sh
name=$(/usr/bin/mktemp "$@" "$STAND_IN_FILES/tmp.XXXXXXXXXX") || exit 1
echo made >> "$STAND_IN_MADE"
[ $(wc -l < "$STAND_IN_MADE") -ne "$STAND_IN_CANCEL_AT" ] || kill -TERM 0
printf '%s\\n' "$name"
`,
    { mode: 0o755 },
  );
  const key = join(dir, "key");
  writeFileSync(key, "");
  const app = createServer();
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  onTestFinished(() => {
    app.close();
    app.closeAllConnections();
  });
  const env = hostEnv({
    INFINITARY_LOAD_HOLD: "",
    STAND_IN_FILES: files,
    STAND_IN_MADE: made,
    STAND_IN_CANCEL_AT: String(cancelAt),
    [AXI_ADDRESS_ENV]: `127.0.0.1:${(app.address() as AddressInfo).port}`,
    [AXI_KEY_ENV]: key,
  });
  const asked = once(app, "request");
  const worker = spawn(
    "/bin/bash",
    [
      join(AXI_BIN, "infinitary-load-run"),
      ...["_receipt", "stand-in", String(process.ppid), String(process.pid)],
    ],
    { cwd: dir, env: { ...env, PATH: `${standIns}${delimiter}${env.PATH}` }, detached: true },
  );
  const group = worker.pid;
  if (group === undefined) throw new Error("the receipt worker did not start");
  const kill = () => process.kill(-group, "SIGKILL");
  onTestFinished(() => {
    if (worker.exitCode === null && worker.signalCode === null) kill();
  });
  return {
    asked,
    kill,
    ended: once(worker, "exit"),
    left: () => readdirSync(files),
    made: () => readFileSync(made, "utf8").split("\n").filter(Boolean).length,
  };
}

/**
 * The bug: a heavy run cancelled as it started left an empty file in the temp folder, which failed
 * an integration run on Linux whose 3,137 tests had all passed. A cancel at any moment of a run's
 * start leaves none. A cancel is a termination signal to the run's group, then a kill if the group
 * is still there after five seconds (docs/heavy-runs.md, "Cancelling a run").
 * Failure: a file whose maker ended before it said the name, or one still named when the kill
 * ends the only shells that would remove it.
 */
describe("the files a cancelled run's receipt keeps", () => {
  it.each([
    ["the worker's", 1],
    ["the request's", 2],
  ])("go when the cancel comes between %s file and its name", async (_, cancelAt) => {
    const receipt = await startReceipt(cancelAt);
    await receipt.ended;
    expect(receipt.made()).toBe(cancelAt);
    expect(receipt.left()).toEqual([]);
  });

  it("are gone before the kill that follows a cancel", async () => {
    const receipt = await startReceipt(0);
    await receipt.asked;
    receipt.kill();
    await receipt.ended;
    expect(receipt.made()).toBe(2);
    expect(receipt.left()).toEqual([]);
  });
});
