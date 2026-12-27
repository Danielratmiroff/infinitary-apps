import { spawnSync } from "node:child_process";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadYamlFile, workflowString, workflowValue } from "./helpers/releaseWorkflows";
import { scratchDir } from "./helpers/scratchDirs";

// A fork's own Android app (the ask: the captain's fork, "never the original project", builds the app and publishes an
// installable APK with its SHA-256 as a release; docs/android-build.md, "A fork's own app file").

type Step = { name?: string; run?: string };
type Job = {
  if: string;
  needs?: string | string[];
  permissions?: Record<string, string>;
  steps: Step[];
};
const workflow = loadYamlFile(".github/workflows/android-publish.yml") as {
  on: { workflow_dispatch: unknown; push: { branches: string[]; paths: string[] } };
  permissions: Record<string, string>;
  concurrency: { group: string };
  jobs: { build: Job; launch: Job & { with: Record<string, string> }; publish: Job };
};
const { build, launch, publish } = workflow.jobs;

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
    expect(publish.needs).toContain("build");
    expect(runs(publish, "someone/infinitary-apps", "refs/heads/main")).toBe(true);
    expect(runs(publish, "someone/infinitary-apps", "refs/heads/a-change")).toBe(false);
  });

  it("publishes only the file the release launch check started", () => {
    expect(launch.with).toMatchObject({
      bundle: "android-app-file",
      file: "infinitary-android.apk",
    });
    expect(publish.needs).toContain("launch");
  });

  it("keeps a run of another branch from displacing main's waiting release", () => {
    const group = (ref: string) => workflowString(workflow.concurrency.group, { github: { ref } });
    expect(group("refs/heads/main")).not.toBe(group("refs/heads/a-change"));
  });

  it("gives a write token to the publishing job alone", () => {
    expect(workflow.permissions).toEqual({ contents: "read" });
    expect(build.permissions).toBeUndefined();
    expect(publish.permissions).toEqual({ contents: "write" });
  });

  /** Each `gh` call the publishing step makes, against a `gh` that refuses a release targeting `refused`. */
  const published = (refused: string) => {
    const work = scratchDir("infinitary-android-publish-");
    const said = join(work, "gh-calls");
    writeFileSync(
      join(work, "gh"),
      `#!/bin/sh\necho "$*" | tr '\\n' ' ' >> '${said}'\necho >> '${said}'\ncase "$*" in *"--target ${refused} "*) exit 1 ;; esac\n`,
    );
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
    return readFileSync(said, "utf8").trim().split("\n");
  };

  const release = (target: string) =>
    "release create android-app-7 /runner/app-file/infinitary-android.apk " +
    "/runner/app-file/infinitary-android.apk.sha256 " +
    `--repo someone/infinitary-apps --target ${target} --latest`;

  it("publishes the APK and its SHA-256 as a new release at the built commit", () => {
    const calls = published("nothing");
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain(release("2238bb7a4"));
  });

  it("publishes on main when GitHub refuses the built commit, still naming it", () => {
    const calls = published("2238bb7a4");
    expect(calls).toHaveLength(2);
    expect(calls[1]).toContain(release("main"));
    expect(calls[1]).toContain("Built from 2238bb7a4.");
  });
});
