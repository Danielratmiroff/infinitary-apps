import { spawnSync } from "node:child_process";
import { randomBytes, X509Certificate } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { LOCAL_IDENTITY_NAME, localCodesignPaths } from "./local-codesign.mjs";

/**
 * The fork's self-made signing certificate (docs/fork-mac-app.md, "The certificate").
 *
 *   node scripts/fork-mac-signing.ts create <folder>
 *     Makes the one certificate every build signs with. An installed copy takes only an update
 *     signed with the same one, so this runs once and its folder is kept.
 *
 *   node scripts/fork-mac-signing.ts restore [--throwaway]
 *     Lays the certificate out of FORK_MAC_CERT_P12 (the file, in base64) and
 *     FORK_MAC_CERT_PASSWORD as the signing folder INFINITARY_LOCAL_CODESIGN_DIR names, where
 *     scripts/local-codesign.mjs reads it. `--throwaway` makes a certificate for this run alone.
 *
 * Neither touches a keychain. openssl reads each password from a file only its owner can read, so
 * none is ever on a command line.
 */
export const CERTIFICATE_FILE = "fork-mac-signing.p12";
export const PASSWORD_FILE = "password";

const OWNER_ONLY = { mode: 0o600 };

function openssl(...args: string[]): void {
  const result = spawnSync("/usr/bin/openssl", args, { encoding: "utf8" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`openssl ${args[0]} failed: ${result.stderr.trim()}`);
}

/** Runs `work` in an owner-only folder that is gone afterwards, for the unencrypted key. */
function withKeyFolder<T>(work: (folder: string) => T): T {
  const folder = mkdtempSync(join(tmpdir(), "fork-mac-signing-"));
  try {
    return work(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const newPassword = () => `${randomBytes(32).toString("base64url")}\n`;

export function createCertificate(folder: string): void {
  if (existsSync(folder) && readdirSync(folder).length > 0)
    throw new Error(
      `${folder} already holds files. An installed app takes updates signed with its own certificate alone, so an existing one is never replaced.`,
    );
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  withKeyFolder((work) => {
    const [config, key, certificate] = ["openssl.cnf", "key.pem", "certificate.pem"].map((name) =>
      join(work, name),
    ) as [string, string, string];
    writeFileSync(
      config,
      `[req]
distinguished_name = dn
prompt = no
x509_extensions = v3
[dn]
CN = ${LOCAL_IDENTITY_NAME}
[v3]
basicConstraints = critical,CA:false
keyUsage = critical,digitalSignature
extendedKeyUsage = critical,codeSigning
subjectKeyIdentifier = hash
`,
    );
    // 20 years, as the local certificate: a replaced one ends every installed copy's updates.
    openssl(
      ...["req", "-x509", "-newkey", "rsa:2048", "-sha256", "-nodes", "-days", "7300"],
      ...["-config", config, "-keyout", key, "-out", certificate],
    );
    const password = join(folder, PASSWORD_FILE);
    writeFileSync(password, newPassword(), OWNER_ONLY);
    const bundle = join(folder, CERTIFICATE_FILE);
    writeFileSync(bundle, "", OWNER_ONLY);
    openssl(
      ...["pkcs12", "-export", "-inkey", key, "-in", certificate],
      ...["-name", LOCAL_IDENTITY_NAME, "-out", bundle, "-passout", `file:${password}`],
    );
  });
}

/** Lays one certificate out as the local signing folder, and answers its SHA-1. */
export function restoreCertificate(p12: Buffer, password: string, folder: string): string {
  const paths = localCodesignPaths(folder);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  return withKeyFolder((work) => {
    const [given, givenPassword, opened] = ["given.p12", "given-password", "opened.pem"].map(
      (name) => join(work, name),
    ) as [string, string, string];
    writeFileSync(given, p12, OWNER_ONLY);
    writeFileSync(givenPassword, `${password.trim()}\n`, OWNER_ONLY);
    writeFileSync(opened, "", OWNER_ONLY);
    try {
      openssl("pkcs12", "-in", given, "-nodes", "-passin", `file:${givenPassword}`, "-out", opened);
    } catch (error) {
      throw new Error("The signing certificate does not open with its password.", { cause: error });
    }
    openssl("x509", "-in", opened, "-out", paths.certificate);
    // `security` takes a password on its command line only, so the local signing folder gets one of
    // its own for this run and the certificate's real password stays in the file above.
    writeFileSync(paths.secret, newPassword(), OWNER_ONLY);
    writeFileSync(paths.bundle, "", OWNER_ONLY);
    openssl(
      ...["pkcs12", "-export", "-in", opened, "-name", LOCAL_IDENTITY_NAME],
      ...["-out", paths.bundle, "-passout", `file:${paths.secret}`],
    );
    return new X509Certificate(readFileSync(paths.certificate)).fingerprint
      .replaceAll(":", "")
      .toLowerCase();
  });
}

function restore(throwaway: boolean): void {
  const folder = process.env.INFINITARY_LOCAL_CODESIGN_DIR;
  if (!folder) throw new Error("INFINITARY_LOCAL_CODESIGN_DIR must name the folder to restore into.");
  let p12: Buffer;
  let password: string;
  if (throwaway) {
    [p12, password] = withKeyFolder((work) => {
      createCertificate(work);
      return [readFileSync(join(work, CERTIFICATE_FILE)), readFileSync(join(work, PASSWORD_FILE), "utf8")];
    });
  } else {
    const { FORK_MAC_CERT_P12, FORK_MAC_CERT_PASSWORD } = process.env;
    if (!FORK_MAC_CERT_P12 || !FORK_MAC_CERT_PASSWORD)
      throw new Error(
        "This repository holds no signing certificate: its Actions secrets FORK_MAC_CERT_P12 and FORK_MAC_CERT_PASSWORD are both needed (docs/fork-mac-app.md, \"The certificate\").",
      );
    p12 = Buffer.from(FORK_MAC_CERT_P12, "base64");
    password = FORK_MAC_CERT_PASSWORD;
  }
  console.log(`Signing with certificate ${restoreCertificate(p12, password, folder)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, argument] = process.argv.slice(2);
  try {
    if (command === "create" && argument) {
      createCertificate(resolve(argument));
      console.log(`Made the signing certificate in ${resolve(argument)}. Keep a copy of that folder offline.`);
    } else if (command === "restore") restore(argument === "--throwaway");
    else throw new Error("usage: fork-mac-signing.ts create <folder> | restore [--throwaway]");
  } catch (error) {
    console.error(`::error title=Signing certificate::${(error as Error).message}`);
    process.exitCode = 1;
  }
}
