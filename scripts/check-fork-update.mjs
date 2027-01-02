import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash, X509Certificate } from "node:crypto";
import { once } from "node:events";
import { appendFileSync, closeSync, createReadStream, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:https";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { chromium, expect } from "@playwright/test";
import { macUpdateSource } from "../src/core/update/macUpdateSource.ts";
import { userDataFolderOf } from "../src/shared/userDataFolders.ts";
import { virtualMacSwitches } from "../tests/e2e/virtualMac.ts";
import { readInstalledVersion } from "../tests/fixtures/installed-updates/readVersion.ts";
import { CHROMIUM_LOG_SWITCHES, keepAppRecords, keepNoPageEvidence, lingering, readAppProcesses, startedPage } from "./installer-app.ts";
import { runInstallerCommand, WHOLE_APP_COMMAND_MS } from "./installer-command.ts";
import { assertInstallerEnvironment } from "./installer-environment.ts";
import { keepShipItLogs } from "./installer-update-trace.ts";
import { readDesignatedRequirement, satisfiesRequirement } from "./local-codesign.mjs";

// The fork's update check (docs/fork-mac-app.md, "The update check"). A disposable Mac installs an older
// copy signed with the same certificate, presses the window's own update button, and the very zip to be
// published must replace it. GitHub is stood in by a local server, which only the launched app is sent to.
assertInstallerEnvironment();
const [olderArg, feedArg, zipArg, evidenceArg] = process.argv.slice(2);
assert(olderArg && feedArg && zipArg && evidenceArg, "usage: check-fork-update.mjs <older app> <update file> <zip> <evidence folder>");
const [older, feedFile, zip, evidence] = [olderArg, feedArg, zipArg, evidenceArg].map((path) => resolve(path));
const feed = JSON.parse(readFileSync(feedFile, "utf8"));
const target = feed.version;
const ownership = JSON.parse(readFileSync("packaging/mac-installation.json", "utf8"));
const installed = "/Applications/Infinitary.app";
// The machine's own home, as the copy Squirrel restarts gets no environment of ours.
const data = join(homedir(), "Library/Application Support", userDataFolderOf("inf", "release"));
const work = join(process.env.RUNNER_TEMP, "fork-update");
assert(!existsSync(installed), "The disposable Mac must have no Infinitary installation");
mkdirSync(work, { recursive: true });
mkdirSync(evidence, { recursive: true });
const env = Object.fromEntries(["HOME", "TMPDIR", "LANG", "USER", "LOGNAME", "SHELL"].flatMap((name) => (process.env[name] ? [[name, process.env[name]]] : [])));
env.PATH = "/usr/bin:/bin:/usr/sbin:/sbin";
const run = (command, args, options) => runInstallerCommand(command, args, env, options);
function record(check, result) {
  appendFileSync(join(evidence, "observed.jsonl"), `${JSON.stringify({ check, result })}\n`);
  console.log(`${check}: ${result}`);
}
const installedVersion = () => readInstalledVersion(installed, join(work, "observed.asar"));
const running = () => lingering(readAppProcesses(installed));

// A certificate for this run alone. The app is told its public key's digest, so no system trust changes.
const [certificate, key] = [join(work, "github.pem"), join(work, "github.key")];
run("/usr/bin/openssl", ["req", "-x509", "-nodes", "-newkey", "rsa:2048", "-days", "1", "-subj", "/CN=github.com", "-keyout", key, "-out", certificate]);
const publicKey = new X509Certificate(readFileSync(certificate)).publicKey.export({ type: "spki", format: "der" });
const trusted = createHash("sha256").update(publicKey).digest("base64");
const published = new Map([
  [new URL("latest-mac.yml", macUpdateSource.feedUrl).pathname, feedFile],
  [new URL(feed.path).pathname, zip],
]);
const downloads = [];
const server = createServer({ cert: readFileSync(certificate), key: readFileSync(key) }, (request, response) => {
  const path = new URL(request.url, "https://github.com").pathname;
  const file = published.get(path);
  appendFileSync(join(evidence, "github.log"), `${request.method} ${path} ${file ? 200 : 404}\n`);
  if (!file) return void response.writeHead(404).end();
  if (file === zip) downloads.push(path);
  response.writeHead(200, { "Content-Length": statSync(file).size });
  createReadStream(file).on("error", () => response.destroy()).pipe(response);
});
server.listen(0, "127.0.0.1");
await once(server, "listening");

let browser;
let launches = 0;
async function launch() {
  const label = `launch-${++launches}`;
  rmSync(join(data, "DevToolsActivePort"), { force: true });
  const log = openSync(join(evidence, "application.log"), "a");
  spawn(
    `${installed}/Contents/MacOS/Infinitary`,
    ["--remote-debugging-port=0", `--host-resolver-rules=MAP github.com 127.0.0.1:${server.address().port}`, `--ignore-certificate-errors-spki-list=${trusted}`, ...CHROMIUM_LOG_SWITCHES, ...virtualMacSwitches()],
    { env, stdio: ["ignore", log, log] },
  );
  closeSync(log);
  let port;
  try {
    await expect.poll(() => existsSync(join(data, "DevToolsActivePort")), { timeout: 120_000 }).toBe(true);
    port = readFileSync(join(data, "DevToolsActivePort"), "utf8").split("\n")[0];
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    await expect.poll(() => browser.contexts()[0]?.pages().length ?? 0, { timeout: 60_000 }).toBeGreaterThan(0);
    const page = browser.contexts()[0].pages()[0];
    await page.waitForFunction(() => typeof window.infinitary?.update?.status === "function");
    return page;
  } catch (error) {
    record("Launch with no page", await keepNoPageEvidence({ bundle: installed, data, evidence, label, port }));
    throw error;
  }
}
async function stop() {
  await browser?.close().catch(() => {});
  browser = undefined;
  for (const signal of ["SIGTERM", "SIGKILL"]) {
    for (const { pid } of running()) try { process.kill(pid, signal); } catch { /* It ended meanwhile. */ }
    const ended = await expect.poll(() => running().length, { timeout: 30_000 }).toBe(0).then(() => true, () => false);
    if (ended) return;
  }
  throw new Error("The installed app did not stop");
}

try {
  run("/usr/bin/ditto", [older, installed], { timeout: WHOLE_APP_COMMAND_MS });
  const from = installedVersion();
  const requirement = readDesignatedRequirement(installed);
  assert(requirement?.includes("certificate leaf"), `The installed copy must ask for its certificate, not for one build: ${requirement}`);
  let page = await launch();
  const offer = await page.evaluate(() => window.infinitary.update.status());
  assert.equal(offer.problem, undefined);
  assert.deepEqual([offer.currentVersion, offer.latestVersion, offer.updateAvailable], [from, target, true]);
  const button = page.getByRole("button", { name: /Update available/ });
  await button.click({ timeout: 60_000 });
  const restart = page.locator("[data-update-channel]").getByRole("button", { name: "Update and restart" });
  await expect(restart).toBeVisible();
  await page.screenshot({ path: join(evidence, "update-offered.png") });
  assert.deepEqual(downloads, [], "Nothing may download before the press");
  record("Offer", `The installed ${from} shows the update button for ${target} and downloaded nothing yet.`);

  // The window closes as the app is replaced, so the press's own answer proves nothing.
  await restart.click();
  await expect.poll(installedVersion, { timeout: 300_000, message: "The pressed update must replace the installed app" }).toBe(target);
  record("Replacement", `One press downloaded ${target} and replaced the installed ${from}.`);
  await expect.poll(() => startedPage(readAppProcesses(installed)), { timeout: 120_000, message: "The updated app must start its window on its own" }).toBe(true);
  record("Restart", `${target} started its window on its own.`);

  await stop();
  page = await launch();
  const updated = await page.evaluate(() => window.infinitary.update.status());
  assert.deepEqual([updated.currentVersion, updated.updateAvailable, updated.problem], [target, false, undefined]);
  await page.screenshot({ path: join(evidence, "updated.png") });
  run("/usr/bin/codesign", ["--verify", "--deep", "--strict", installed], { timeout: WHOLE_APP_COMMAND_MS });
  assert(satisfiesRequirement(installed, requirement), `The updated copy must satisfy ${requirement}`);
  assert.equal(run("/usr/bin/xattr", ["-p", ownership.attribute, join(installed, ownership.path)]), ownership.direct);
  record("Next update", `The updated copy keeps the signing requirement and the receipt the next update needs: ${requirement}`);
} catch (error) {
  record("Failure", error.stack ?? String(error));
  keepAppRecords(data, evidence, "failed");
  throw error;
} finally {
  const bundleId = existsSync(installed) ? run("/usr/bin/plutil", ["-extract", "CFBundleIdentifier", "raw", "-o", "-", join(installed, "Contents/Info.plist")]) : undefined;
  if (bundleId) record("ShipIt logs", keepShipItLogs(homedir(), bundleId, evidence, basename(installed, ".app")).join(", ") || "none");
  await stop().catch((error) => record("Cleanup", error.message));
  server.closeAllConnections();
  server.close();
  rmSync(installed, { recursive: true, force: true });
}
