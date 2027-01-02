import { execFileSync } from "node:child_process";
import { X509Certificate } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { copyPath, copySignOptions, stampVersion } from "./installer-copies.ts";
import {
  assertSatisfiesRequirement,
  designatedRequirement,
  localCodesignPaths,
} from "./local-codesign.mjs";
import { sign as signLocal } from "./sign-local-mac.mjs";

/** The version of the copy the update check installs first; every build's own version is newer. */
export const OLDER_VERSION = "1.0.0";

/**
 * What the fork's certificate, as `fork-mac-signing.ts restore` laid it out, makes a signature
 * satisfy. Read before signing: local signing makes a new certificate when one is missing or broken,
 * and no installed copy takes an app signed with a new one.
 */
export function forkRequirement() {
  if (!process.env.INFINITARY_LOCAL_CODESIGN_DIR)
    throw new Error("INFINITARY_LOCAL_CODESIGN_DIR must name the restored signing folder: the fork's app is never signed with this Mac's own development certificate.");
  const { certificate } = localCodesignPaths();
  if (!existsSync(certificate))
    throw new Error("The fork's signing certificate is not restored: run scripts/fork-mac-signing.ts restore first.");
  const { fingerprint } = new X509Certificate(readFileSync(certificate));
  return designatedRequirement(fingerprint.replaceAll(":", "").toLowerCase());
}

/**
 * electron-builder's `mac.sign` hook for electron-builder.fork.yml. With FORK_MAC_OLDER_COPY naming a
 * folder, it also makes the older copy the update check starts from: the same app with an older version,
 * signed with the same certificate.
 */
export async function sign(configuration, signApp = signLocal) {
  const requirement = forkRequirement();
  const apps = [configuration];
  const root = process.env.FORK_MAC_OLDER_COPY;
  if (root) {
    const copy = copyPath(root, OLDER_VERSION);
    mkdirSync(dirname(copy), { recursive: true });
    // Keeps every link, mode and extended attribute; the installation receipt is one.
    execFileSync("/bin/cp", ["-cRp", configuration.app, copy]);
    stampVersion(copy, OLDER_VERSION);
    apps.push(copySignOptions(configuration, copy));
  }
  for (const each of apps) {
    await signApp(each);
    assertSatisfiesRequirement(each.app, requirement);
  }
}

export default sign;
