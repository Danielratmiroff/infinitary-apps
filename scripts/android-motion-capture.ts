/**
 * Records the Android app's Home and home screen widget motion on one emulator, at real speed, with the journeys that
 * drive them (docs/android-build.md, "Recording Home and widget motion"):
 *
 *   ANDROID_SERIAL=emulator-5580 node scripts/android-motion-capture.ts <folder>
 *
 * For each class in `CLASSES` it starts `adb shell screenrecord` on the emulator, runs the class through
 * scripts/android-journeys.ts on a fresh install, stops the recording and copies both the recording and the class's
 * journey pictures into `<folder>/<class>/`, which the journey runner keeps only for a failed class. `<folder>/manifest.json`
 * names the commit, the APK hashes and each class's result. Exits non-zero when any class failed; its recording and
 * pictures are kept either way.
 *
 * Before it runs: the emulator is booted and ANDROID_SERIAL names it, the APKs and journey inputs are built
 * (`./gradlew :app:assembleDebug :app:assembleDebugAndroidTest :app:fetchJourneyInputs` in android/), and the shell lines
 * of scripts/android-tools.ts are evaluated in this shell.
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { once } from "node:events";

const REPO = resolve(import.meta.dirname, "..");
const PACKAGE = "com.getinfinitary.app";
const PICTURES = `/sdcard/Android/data/${PACKAGE}/files/journey-pictures`;
const APP_APK = join(REPO, "android/app/build/outputs/apk/debug/app-debug.apk");
const TEST_APK = join(REPO, "android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk");
/** The widget journey places the widget on the launcher; the scene-drift journey drags the Home crew scene and closes cards. */
const CLASSES = ["WidgetJourney", "SceneDriftJourney"] as const;
/** A screenrecord file holds three minutes at most; each class runs well under that. */
const TIME_LIMIT_S = 170;

const folder = process.argv[2];
const serial = process.env.ANDROID_SERIAL;
if (!folder || !serial) {
  console.error("usage: ANDROID_SERIAL=<emulator serial> node scripts/android-motion-capture.ts <folder>");
  process.exit(2);
}
const out = resolve(folder);
mkdirSync(out, { recursive: true });

const adb = (...args: string[]) => spawnSync("adb", ["-s", serial, ...args], { encoding: "utf8" });
const sha256 = (file: string) => (existsSync(file) ? createHash("sha256").update(readFileSync(file)).digest("hex") : "missing");
const commit = spawnSync("git", ["rev-parse", "HEAD"], { cwd: REPO, encoding: "utf8" }).stdout.trim();

const results: Record<string, { status: number | null; folder: string }> = {};
let failed = false;
for (const name of CLASSES) {
  const fullName = `com.getinfinitary.app.journeys.${name}`;
  const video = `/sdcard/motion-${name}.mp4`;
  const classFolder = join(out, name);
  mkdirSync(classFolder, { recursive: true });
  adb("shell", "rm", "-f", video);

  const recorder = spawn("adb", ["-s", serial, "shell", "screenrecord", "--time-limit", String(TIME_LIMIT_S), video], {
    stdio: "ignore",
  });
  const run = spawnSync("node", ["scripts/android-journeys.ts", fullName], {
    cwd: REPO,
    env: process.env,
    stdio: "inherit",
  });
  // SIGINT makes screenrecord finish its file; a recording that already reached its time limit has exited on its own.
  adb("shell", "pkill", "-INT", "screenrecord");
  if (recorder.exitCode === null) await once(recorder, "exit");

  adb("pull", video, join(classFolder, `${name}.mp4`));
  adb("shell", "rm", "-f", video);
  const pictures = adb("shell", "ls", PICTURES);
  if (pictures.status === 0) {
    spawnSync("adb", ["-s", serial, "pull", PICTURES, classFolder], { encoding: "utf8" });
  }
  results[name] = { status: run.status, folder: classFolder };
  if (run.status !== 0) failed = true;
}

writeFileSync(
  join(out, "manifest.json"),
  `${JSON.stringify(
    {
      commit,
      apk: { app: sha256(APP_APK), test: sha256(TEST_APK) },
      device: adb("shell", "getprop", "ro.product.cpu.abi").stdout.trim(),
      classes: results,
    },
    null,
    2,
  )}\n`,
);
process.exit(failed ? 1 : 0);
