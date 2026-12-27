import { spawnSync } from "node:child_process";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadYamlFile, workflowValue } from "./helpers/releaseWorkflows";
import { scratchDir } from "./helpers/scratchDirs";

// A fork's own Android app (the ask: the captain's fork, "never the original project", builds the app and publishes an
// installable APK with its SHA-256 as a release; docs/android-build.md, "A fork's own app file").

type Step = { name?: string; run?: string };
type Job = { if: string; needs?: string; permissions?: Record<string, string>; steps: Step[] };
const workflow = loadYamlFile(".github/workflows/android-publish.yml") as {
  on: { workflow_dispatch: unknown; push: { branches: string[]; paths: string[] } };
  permissions: Record<string, string>;
  jobs: { build: Job; publish: Job };
};
const { build, publish } = workflow.jobs;

const runs = (job: Job, repository: string, ref: string) =>
  workflowValue(job.if, { github: { repository, ref } });

describe("the Android app file's workflow", () => {
  it("starts by hand and after a push to main that changes the Android app", () => {
    expect(Object.keys(workflow.on).toSorted()).toEqual(["push", "workflow_dispatch"]);
    expect(workflow.on.push.branches).toEqual(["main"]);
    expect(workflow.on.push.paths).toContain("android/**");
  });

  it("runs nothing on the original project and publishes only from a fork's main", () => {
    expect(runs(build, "infinitary-labs/infinitary-apps", "refs/heads/main")).toBe(false);
    expect(runs(build, "someone/infinitary-apps", "refs/heads/main")).toBe(true);
    // Publishing needs the build, so a skipped build publishes nothing.
    expect(publish.needs).toBe("build");
    expect(runs(publish, "someone/infinitary-apps", "refs/heads/main")).toBe(true);
    expect(runs(publish, "someone/infinitary-apps", "refs/heads/a-change")).toBe(false);
  });

  it("gives a write token to the publishing job alone", () => {
    expect(workflow.permissions).toEqual({ contents: "read" });
    expect(build.permissions).toBeUndefined();
    expect(publish.permissions).toEqual({ contents: "write" });
  });

  it("publishes the APK and its SHA-256 as a new release at the built commit", () => {
    const work = scratchDir("infinitary-android-publish-");
    const said = join(work, "gh-arguments");
    writeFileSync(join(work, "gh"), `#!/bin/sh\nprintf '%s\\n' "$@" > '${said}'\n`);
    chmodSync(join(work, "gh"), 0o755);
    const step = publish.steps.find((each) => each.run);
    const ran = spawnSync(
      "bash",
      ["--noprofile", "--norc", "-e", "-o", "pipefail", "-c", step?.run ?? ""],
      {
        env: {
          PATH: `${work}:${process.env.PATH}`,
          RUNNER_TEMP: "/runner",
          GITHUB_RUN_NUMBER: "7",
          GITHUB_REPOSITORY: "someone/infinitary-apps",
          GITHUB_SHA: "2238bb7a4",
        },
        encoding: "utf8",
      },
    );
    expect(ran.status, ran.stderr).toBe(0);
    const args = readFileSync(said, "utf8").split("\n");
    expect(args.slice(0, 5)).toEqual([
      "release",
      "create",
      "android-app-7",
      "/runner/app-file/infinitary-android.apk",
      "/runner/app-file/infinitary-android.apk.sha256",
    ]);
    expect(args.join(" ")).toContain("--repo someone/infinitary-apps --target 2238bb7a4 --latest");
  });
});
