import { spawnSync } from "node:child_process";
import { X509Certificate } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  CERTIFICATE_FILE,
  createCertificate,
  PASSWORD_FILE,
  restoreCertificate,
} from "../scripts/fork-mac-signing";
import {
  designatedRequirement,
  LOCAL_SIGNING_IDENTIFIER,
  localCodesignPaths,
} from "../scripts/local-codesign.mjs";
import { forkRequirement } from "../scripts/sign-fork-mac.mjs";
import { macUpdateSourceFor } from "../src/core/update/macUpdateSource";
import { packagedFlavor } from "../src/main/userDataDir";
import { loadYamlFile, read, root, workflowValue } from "./helpers/releaseWorkflows";
import { scratchDir } from "./helpers/scratchDirs";

// The fork's own Mac app and its updates (docs/fork-mac-app.md). What only a Mac can show, the update of an
// installed copy by a press of its button, is the workflow's own step (scripts/check-fork-update.mjs).

/** The certificate inside a PKCS#12 file, opened with the password in `password`. */
function certificateIn(bundle: string, password: string): X509Certificate {
  const opened = spawnSync(
    "/usr/bin/openssl",
    ["pkcs12", "-in", bundle, "-nokeys", "-passin", `file:${password}`],
    { encoding: "utf8" },
  );
  expect(opened.status, opened.stderr).toBe(0);
  return new X509Certificate(opened.stdout);
}

describe("the fork's signing certificate", () => {
  let made: string;
  let p12: Buffer;
  let password: string;
  beforeAll(() => {
    made = scratchDir("fork-mac-signing-");
    createCertificate(made);
    p12 = readFileSync(join(made, CERTIFICATE_FILE));
    password = readFileSync(join(made, PASSWORD_FILE), "utf8");
  });

  it("restores the same certificate for every build, under a password of that build's own", () => {
    const own = certificateIn(join(made, CERTIFICATE_FILE), join(made, PASSWORD_FILE));
    const builds = ["first", "second"].map((name) => {
      const folder = join(scratchDir("fork-mac-build-"), name);
      const sha1 = restoreCertificate(p12, password, folder);
      const paths = localCodesignPaths(folder);
      expect(certificateIn(paths.bundle, paths.secret).fingerprint256).toBe(own.fingerprint256);
      return { sha1, secret: readFileSync(paths.secret, "utf8") };
    });
    expect(builds[0]?.sha1).toBe(own.fingerprint.replaceAll(":", "").toLowerCase());
    expect(builds[1]?.sha1).toBe(builds[0]?.sha1);
    expect(new Set([password, ...builds.map(({ secret }) => secret)]).size).toBe(3);
  });

  it("signs code for 20 years, so no build outlives it", () => {
    const own = certificateIn(join(made, CERTIFICATE_FILE), join(made, PASSWORD_FILE));
    expect(own.keyUsage).toEqual(["1.3.6.1.5.5.7.3.3"]);
    const years = (Date.parse(own.validTo) - Date.parse(own.validFrom)) / (365 * 86_400_000);
    expect(years).toBeCloseTo(20, 1);
  });

  it("never replaces a certificate that is already there", () => {
    expect(() => createCertificate(made)).toThrow("already holds files");
    expect(readFileSync(join(made, CERTIFICATE_FILE)).equals(p12)).toBe(true);
  });

  it("refuses a password that does not open it, and a repository with no certificate", () => {
    const folder = join(scratchDir("fork-mac-build-"), "wrong");
    expect(() => restoreCertificate(p12, "not-the-password", folder)).toThrow(
      "does not open with its password",
    );
    const { FORK_MAC_CERT_P12: _p12, FORK_MAC_CERT_PASSWORD: _password, ...env } = process.env;
    const ran = spawnSync(
      process.execPath,
      [join(root, "scripts/fork-mac-signing.ts"), "restore"],
      {
        encoding: "utf8",
        env: { ...env, INFINITARY_LOCAL_CODESIGN_DIR: folder },
      },
    );
    expect(ran.status).toBe(1);
    expect(ran.stderr).toContain("FORK_MAC_CERT_P12 and FORK_MAC_CERT_PASSWORD are both needed");
  });

  it("holds the signed app to the restored certificate, and signs with no other", () => {
    onTestFinished(() => void vi.unstubAllEnvs());
    vi.stubEnv("INFINITARY_LOCAL_CODESIGN_DIR", undefined);
    expect(() => forkRequirement()).toThrow("must name the restored signing folder");
    const folder = join(scratchDir("fork-mac-build-"), "signing");
    vi.stubEnv("INFINITARY_LOCAL_CODESIGN_DIR", folder);
    expect(() => forkRequirement()).toThrow("is not restored");
    const sha1 = restoreCertificate(p12, password, folder);
    expect(forkRequirement()).toBe(designatedRequirement(sha1));
  });
});

describe("the fork's Mac package", () => {
  const fork = loadYamlFile("electron-builder.fork.yml");
  const mac = fork.mac as Record<string, unknown>;

  it("is the release's app, with its name and data folder, under the id its signature names", () => {
    expect(fork.extends).toBe("./electron-builder.yml");
    expect(fork.productName).toBeUndefined();
    expect(packagedFlavor(() => JSON.stringify(fork.extraMetadata ?? {}))).toBe("release");
    expect(fork.appId).toBe(LOCAL_SIGNING_IDENTIFIER);
  });

  it("signs with the fork's certificate, which has no Apple team to harden for", () => {
    expect(mac.sign).toBe("./scripts/sign-fork-mac.mjs");
    expect(existsSync(join(root, "scripts/sign-fork-mac.mjs"))).toBe(true);
    expect(mac.hardenedRuntime).toBe(false);
  });

  it("refuses an update address that names no repository or tag", () => {
    const source = JSON.parse(read("packaging/mac-update-source.json"));
    expect(() => macUpdateSourceFor({ ...source, repository: "example.com/a/b" })).toThrow();
    expect(() => macUpdateSourceFor({ ...source, feedTag: "../latest" })).toThrow();
  });
});

describe("the fork's Mac app workflow", () => {
  type Step = { name?: string; run?: string; env?: Record<string, string> };
  type Job = { if: string; needs?: string; permissions?: Record<string, string>; steps: Step[] };
  const workflow = loadYamlFile(".github/workflows/fork-mac-release.yml") as {
    on: { push: Record<string, unknown>; pull_request: { paths: string[] } };
    permissions: Record<string, string>;
    jobs: { build: Job; publish: Job };
  };
  const { build, publish } = workflow.jobs;
  const step = (job: Job, name: string) => {
    const found = job.steps.find((each) => each.name === name);
    if (!found) throw new Error(`no step named ${name}`);
    return found;
  };

  it("builds every push to the fork's main, and nothing on the original project", () => {
    expect(workflow.on.push).toEqual({ branches: ["main"] });
    const runs = (repository: string) => workflowValue(build.if, { github: { repository } });
    expect(runs("infinitary-labs/infinitary-apps")).toBe(false);
    expect(runs("someone/infinitary-apps")).toBe(true);
  });

  it("gives a pull request a certificate of its own, never the fork's, and publishes nothing from it", () => {
    const { env } = step(build, "Restore the signing certificate");
    const secrets = {
      FORK_MAC_CERT_P12: "the certificate",
      FORK_MAC_CERT_PASSWORD: "its password",
    };
    const given = (event_name: string) =>
      ["THROWAWAY", "FORK_MAC_CERT_P12", "FORK_MAC_CERT_PASSWORD"].map((name) =>
        workflowValue(env?.[name] ?? "", { github: { event_name }, secrets }),
      );
    expect(given("pull_request")).toEqual(["--throwaway", "", ""]);
    expect(given("push")).toEqual(["", "the certificate", "its password"]);
    const publishes = (ref: string) => workflowValue(publish.if, { github: { ref } });
    expect([publishes("refs/pull/7/merge"), publishes("refs/heads/main")]).toEqual([false, true]);
  });

  it("publishes only what the update check installed, from the one job whose token may write", () => {
    expect(publish.needs).toBe("build");
    const names = build.steps.map((each) => each.name);
    expect(names.indexOf("Update an installed older copy to this zip")).toBeGreaterThan(0);
    expect(names.indexOf("Keep the checked app")).toBeGreaterThan(
      names.indexOf("Update an installed older copy to this zip"),
    );
    expect(workflow.permissions).toEqual({ contents: "read" });
    expect(build.permissions).toBeUndefined();
    expect(publish.permissions).toEqual({ contents: "write" });
  });

  /** The publishing step's `gh` calls, on a repository holding `releases`, its update file offering `offered`. */
  function published(releases: string[], offered?: string) {
    const work = scratchDir("fork-mac-publish-");
    const calls = join(work, "calls");
    writeFileSync(calls, "");
    writeFileSync(
      join(work, "gh"),
      `#!/bin/bash
printf '%s\\n' "$(tr '\\n' ' ' <<< "$*")" >> '${calls}'
case "$2" in
  view) [[ ' ${releases.join(" ")} ' == *" $3 "* ]] || exit 1; echo latest-mac.yml ;;
  download) echo '{"version": "${offered}"}' ;;
esac
`,
    );
    chmodSync(join(work, "gh"), 0o755);
    mkdirSync(join(work, "mac-app"));
    writeFileSync(join(work, "mac-app/latest-mac.yml"), "{}");
    const script = step(publish, "Publish the release, then offer it").run ?? "";
    const ran = spawnSync("bash", ["--noprofile", "--norc", "-e", "-o", "pipefail", "-c", script], {
      env: {
        PATH: `${work}:${process.env.PATH}`,
        RUNNER_TEMP: work,
        VERSION: "1.0.10",
        GITHUB_SHA: "2238bb7a4",
      },
      encoding: "utf8",
    });
    expect(ran.status, ran.stderr).toBe(0);
    return readFileSync(calls, "utf8")
      .split("\n")
      .filter((call) => /^release (create|upload) /.test(call));
  }
  const zip = "Infinitary-1.0.10-universal.zip";
  const files = "latest-mac.yml alpha-mac.yml";

  it("publishes the app before the update file that offers it, and marks neither as latest", () => {
    const first = published([]);
    expect(first).toEqual([
      expect.stringMatching(`^release create mac-v1.0.10 ${zip} --target 2238bb7a4 --latest=false`),
      expect.stringMatching(`^release create mac-updates ${files} --target main --latest=false`),
    ]);
    const next = published(["mac-updates"], "1.0.9");
    expect(next).toEqual([
      expect.stringContaining("release create mac-v1.0.10"),
      expect.stringContaining(`release upload mac-updates ${files} --clobber`),
    ]);
  });

  it("never offers an older build than installed copies were offered", () => {
    expect(published(["mac-updates", "mac-v1.0.10"], "1.0.11")).toEqual([
      expect.stringContaining(`release upload mac-v1.0.10 ${zip} --clobber`),
    ]);
  });
});
