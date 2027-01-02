import { execFile, execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { changedPaths } from "../scripts/affected-probes.ts";
import { hostEnv } from "../src/core/hostEnv";
import { pathWithOwnPython } from "./helpers/ownPython";
import {
  chooserInputs,
  envOf,
  loadCi,
  loadYamlFile,
  outputsOf,
  root,
  type WorkflowStep,
  workflowString,
} from "./helpers/releaseWorkflows";
import { scratchDir } from "./helpers/scratchDirs";

// Each test makes two histories and runs the branch check's base step on them
// with real git (docs/testing/fork-syncs.md).
vi.setConfig({ testTimeout: 10_000 });

const FORK = "meter-fork/app";
const UPSTREAM = "meter/app";
const BRANCH_CHECKOUT = "Check out the branch with main, the batches and the release tags";
const TOKEN = "token-of-this-run";

const { jobs, calls } = loadCi();
const journeysList = (
  loadYamlFile(".github/workflows/ci.yml") as {
    jobs: Record<string, { steps?: WorkflowStep[]; outputs?: Record<string, string> }>;
  }
).jobs["journeys-list"];
const baseStep = (
  loadYamlFile(".github/actions/change-base/action.yml") as { runs: { steps: WorkflowStep[] } }
).runs.steps[0];

type Answer = "real" | "refused" | "no such upstream";

/**
 * A fork's repository and its upstream's, in the one store GitHub keeps for
 * both: the fork's main holds upstream's first version and its own change,
 * and upstream's main has moved two changes on.
 */
function repositories() {
  const dir = scratchDir("infinitary-fork-sync-");
  const env = {
    PATH: pathWithOwnPython(process.env.PATH),
    HOME: dir,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    // GitHub's machines set no identity, so a step that needs one fails here.
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: "user.useConfigOnly",
    GIT_CONFIG_VALUE_0: "true",
  };
  const author = {
    GIT_AUTHOR_NAME: "t",
    GIT_AUTHOR_EMAIL: "t@localhost",
    GIT_COMMITTER_NAME: "t",
    GIT_COMMITTER_EMAIL: "t@localhost",
  };
  const origin = join(dir, "origin.git");
  const work = join(dir, "work");
  const gitIn = (cwd: string, ...args: string[]) =>
    execFileSync("git", args, {
      cwd,
      env: { ...env, ...author },
      encoding: "utf8",
      stdio: "pipe",
    }).trim();
  const git = (...args: string[]) => gitIn(work, ...args);
  const commit = (file: string, text = `${file}\n`) => {
    mkdirSync(dirname(join(work, file)), { recursive: true });
    writeFileSync(join(work, file), text);
    git("add", "-A");
    git("commit", "-q", "-m", `feat: ${file}`);
    return git("rev-parse", "HEAD");
  };
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin], { env });
  // GitHub serves partial clones and any commit a branch holds.
  gitIn(origin, "config", "uploadpack.allowFilter", "true");
  gitIn(origin, "config", "uploadpack.allowAnySHA1InWant", "true");
  execFileSync("git", ["init", "-q", "-b", "main", work], { env });
  git("remote", "add", "origin", origin);
  commit("tests/meter.test.ts");
  git("checkout", "-q", "-b", "upstream");
  git("checkout", "-q", "main");
  commit("tests/fork-own.test.ts");
  git("checkout", "-q", "upstream");
  commit("tests/meter.test.ts", "one\n");
  const upstream = commit("tests/dial.test.ts");
  git("checkout", "-q", "main");

  /** GitHub's answers about the fork, read from the store as it reads them. */
  async function github(answer: Answer) {
    const asked: string[] = [];
    const server = createServer((request, response) => {
      const path = request.url ?? "";
      asked.push(path);
      const compared = /^\/repos\/meter-fork\/app\/compare\/(.+)\.\.\.([0-9a-f]{40})\?/.exec(path);
      const from = compared?.[1] === "meter:main" ? "upstream" : compared?.[1];
      let body: unknown;
      if (path === `/repos/${FORK}`)
        body = { parent: { owner: { login: "meter" }, default_branch: "main" } };
      else if (compared?.[2] && from && !(from === "upstream" && answer === "no such upstream")) {
        const [behind, ahead] = git(
          "rev-list",
          "--left-right",
          "--count",
          `${from}...${compared[2]}`,
        )
          .split("\t")
          .map(Number);
        body = {
          status: behind && ahead ? "diverged" : behind ? "behind" : ahead ? "ahead" : "identical",
          merge_base_commit: { sha: git("merge-base", from, compared[2]) },
        };
      }
      if (request.headers.authorization !== `Bearer ${TOKEN}`) response.writeHead(401).end();
      else if (answer === "refused") response.writeHead(502).end();
      else if (!body) response.writeHead(404).end();
      else
        response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    onTestFinished(() => {
      server.closeAllConnections();
      server.close();
    });
    return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, asked };
  }

  /** What GitHub checks out for the event: a pushed branch's own step, or two commits of a pull request's merge. */
  const checkout = (event: string) => {
    git("push", "-q", "--force", "origin", "main", "HEAD");
    const checked = scratchDir("infinitary-fork-sync-checkout-");
    if (event === "pull_request") {
      const branch = git("rev-parse", "--abbrev-ref", "HEAD");
      git("checkout", "-q", "--detach", "main");
      git("merge", "-q", "--no-ff", "-m", "merge the pull request", branch);
      const merged = git("rev-parse", "HEAD");
      git("push", "-q", "--force", "origin", "HEAD:refs/pull/1/merge");
      git("checkout", "-q", branch);
      gitIn(checked, "init", "-q");
      gitIn(checked, "remote", "add", "origin", origin);
      gitIn(checked, "fetch", "-q", "--no-tags", "--depth=2", "origin", merged);
      gitIn(checked, "checkout", "-q", "--detach", merged);
      return checked;
    }
    execFileSync(
      "bash",
      [
        "--noprofile",
        "--norc",
        "-eo",
        "pipefail",
        "-c",
        jobs["code-checks"]?.steps.find(({ name }) => name === BRANCH_CHECKOUT)?.run ?? "false",
      ],
      {
        cwd: checked,
        env: {
          ...env,
          TOKEN,
          GITHUB_SERVER_URL: dir,
          GITHUB_REPOSITORY: "origin.git",
          GITHUB_SHA: git("rev-parse", "HEAD"),
          GITHUB_REF_NAME: git("rev-parse", "--abbrev-ref", "HEAD"),
        },
        stdio: "pipe",
      },
    );
    return checked;
  };

  /** Runs the base step as `job` does, on the work repository's checked-out branch. */
  const measure = async (
    job: string,
    {
      event = "push",
      answer = "real",
      fork = true,
    }: { event?: string; answer?: Answer; fork?: boolean } = {},
  ) => {
    const api = await github(answer);
    const cwd = checkout(event);
    const github_ = {
      event_name: event,
      event: { repository: { fork, default_branch: "main" } },
      ref_name: git("rev-parse", "--abbrev-ref", "HEAD"),
      token: TOKEN,
    };
    const step = jobs[job]?.steps.find(({ uses }) => uses === "./.github/actions/change-base");
    const inputs = Object.fromEntries(
      Object.entries(step?.with ?? {}).map(([name, value]) => [
        name,
        workflowString(String(value), { github: github_ }),
      ]),
    );
    const files = { GITHUB_ENV: join(dir, "env"), GITHUB_OUTPUT: join(dir, "output") };
    for (const file of Object.values(files)) writeFileSync(file, "");
    const ran = await promisify(execFile)(
      "bash",
      ["--noprofile", "--norc", "-eo", "pipefail", "-c", baseStep?.run ?? "false"],
      {
        cwd,
        env: {
          ...env,
          ...Object.fromEntries(
            Object.entries(baseStep?.env ?? {}).map(([name, value]) => [
              name,
              workflowString(value, { github: github_, inputs }),
            ]),
          ),
          GITHUB_API_URL: api.url,
          GITHUB_REPOSITORY: fork ? FORK : UPSTREAM,
          GITHUB_ACTION_PATH: join(root, ".github/actions/change-base"),
          PRACTICE_LIST_PAUSE_SECONDS: "0",
          GIT_TERMINAL_PROMPT: "0",
          ...files,
        },
      },
    ).then(
      ({ stdout, stderr }) => ({ code: 0, log: stdout + stderr }),
      (error: { code: number; stdout: string; stderr: string }) => ({
        code: error.code,
        log: error.stdout + error.stderr,
      }),
    );
    const handed = outputsOf(files.GITHUB_ENV);
    return {
      ...ran,
      handed,
      outputs: outputsOf(files.GITHUB_OUTPUT),
      // What the selectors of a job with this base read as the change.
      changed: changedPaths(handed.CHANGE_BASE ?? "", "HEAD", cwd)?.sort(),
      askedUpstream: api.asked.filter((path) => !path.includes("/actions/")),
    };
  };

  /** The branch that merges upstream's main into the fork and repairs one test. */
  const sync = () => {
    git("checkout", "-q", "-b", "sync-upstream");
    git("merge", "-q", "--no-ff", "-m", "chore: merge upstream", "upstream");
    commit("tests/repaired.test.ts");
  };
  return { git, commit, upstream, measure, sync };
}

describe("a fork's branch that brings upstream in (ci.yml)", () => {
  const OWN = ["tests/fork-own.test.ts", "tests/repaired.test.ts"];

  it("counts only the fork's own files as changed on a push", async () => {
    const at = repositories();
    at.sync();
    const read = await at.measure("reached-tests");
    expect(read.code, read.log).toBe(0);
    expect(read.changed).toEqual(OWN);
    expect(read.handed).toEqual({ CHANGE_BASE: at.upstream });
    expect(read.outputs).toEqual({ upstream: at.upstream });
    expect(read.log).toContain("::notice title=Measured from upstream::");
  });

  it("counts only the fork's own files on a pull request's two-commit checkout", async () => {
    const at = repositories();
    at.sync();
    const read = await at.measure("reached-tests", { event: "pull_request" });
    expect(read.code, read.log).toBe(0);
    expect(read.changed).toEqual(OWN);
    expect(read.outputs).toEqual({ upstream: at.upstream });
  });

  it("keeps the code checks' records on the fork's main and names the version apart", async () => {
    const at = repositories();
    at.sync();
    const main = at.git("merge-base", "main", "HEAD");
    const { handed, outputs, changed } = await at.measure("code-checks");
    expect(handed.CHANGE_BASE).toBe(main);
    expect(outputs).toEqual({ upstream: at.upstream });
    expect(changed).toEqual([
      "tests/dial.test.ts",
      "tests/meter.test.ts",
      "tests/repaired.test.ts",
    ]);

    // The code checks' part count agrees with the jobs that run the parts, and the
    // size headroom counts only the lines the fork adds to upstream's files.
    const steps = jobs["code-checks"]?.steps ?? [];
    const count = steps.find(({ id }) => id === "reach-parts");
    const headroom = steps.find(({ run }) => run?.includes("--headroom"));
    const bin = scratchDir("infinitary-fork-sync-bin-");
    writeFileSync(join(bin, "node"), '#!/bin/sh\necho "$@"\n');
    chmodSync(join(bin, "node"), 0o755);
    const counted = (base: Record<string, string>, step = count) =>
      spawnSync("bash", ["-euc", step?.run ?? "false"], {
        env: {
          ...hostEnv(),
          ...handed,
          ...envOf(step ?? {}, { env: handed, steps: { base: { outputs: base } } }),
          PATH: `${bin}:${process.env.PATH}`,
        },
        encoding: "utf8",
      }).stdout;
    expect(counted(outputs)).toContain(`--base ${at.upstream} `);
    expect(counted({})).toContain(`--base ${main} `);
    expect(counted(outputs, headroom).trim()).toMatch(new RegExp(`--base ${at.upstream}$`));
    expect(counted({}, headroom).trim()).toMatch(new RegExp(`--base ${main}$`));
  });

  it("measures the fork's other branches from its main", async () => {
    const at = repositories();
    at.git("checkout", "-q", "-b", "own-change");
    at.commit("tests/own-change.test.ts");
    const main = at.git("rev-parse", "main");
    for (const event of ["push", "pull_request"]) {
      const read = await at.measure("reached-tests", { event });
      expect(read.code, read.log).toBe(0);
      expect(read.handed, event).toEqual({ CHANGE_BASE: main });
      expect(read.changed, event).toEqual(["tests/own-change.test.ts"]);
      // A push that adds no merge spends none of the hourly requests.
      if (event === "push") expect(read.askedUpstream).toEqual([]);
    }
  });

  it("measures a merge that brings in nothing new of upstream from the fork's main", async () => {
    const at = repositories();
    at.git("checkout", "-q", "-b", "side");
    at.commit("tests/side.test.ts");
    at.git("checkout", "-q", "-b", "own-merge", "main");
    at.git("merge", "-q", "--no-ff", "-m", "chore: merge side", "side");
    const read = await at.measure("reached-tests");
    expect(read.askedUpstream).toHaveLength(3);
    expect(read.handed).toEqual({ CHANGE_BASE: at.git("rev-parse", "main") });
  });

  it("asks nothing in a repository that is no fork", async () => {
    const at = repositories();
    at.sync();
    const read = await at.measure("reached-tests", { fork: false });
    expect(read.askedUpstream).toEqual([]);
    expect(read.handed).toEqual({ CHANGE_BASE: at.git("rev-parse", "main") });
  });

  it("fails the step while GitHub gives no answer, so no job counts other parts than the rest", async () => {
    const at = repositories();
    at.sync();
    const read = await at.measure("reached-tests", { answer: "refused" });
    expect(read.code).toBe(1);
    expect(read.log).toContain("run this check again");
    expect(read.handed).toEqual({});
  });

  it("measures from the fork's main where the run's token sees no upstream", async () => {
    const at = repositories();
    at.sync();
    const read = await at.measure("reached-tests", { answer: "no such upstream" });
    expect(read.code, read.log).toBe(0);
    expect(read.handed).toEqual({ CHANGE_BASE: at.git("rev-parse", "main") });
    expect(read.log).toContain("::warning title=Upstream version unknown::");
  });

  it("repeats the journeys the fork edits, never those upstream alone edited", () => {
    const repeats = (upstream: string) => {
      const steps = {
        base: { outputs: { upstream } },
        journeys: { outputs: {} },
        place: { outputs: {} },
      };
      const handed = workflowString(journeysList?.outputs?.["journeys-repeat-base"] ?? "", {
        steps,
      });
      const called = workflowString(String(calls.journeys?.with?.base ?? ""), {
        needs: { "journeys-list": { outputs: { "journeys-repeat-base": handed } } },
      });
      return { chosen: chooserInputs(journeysList, { steps })["repeat-base"], called };
    };
    expect(repeats("816e891")).toEqual({ chosen: "816e891", called: "816e891" });
    expect(repeats("")).toEqual({ chosen: "origin/main", called: "origin/main" });
  });
});
