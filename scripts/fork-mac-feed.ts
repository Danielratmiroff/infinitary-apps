import { createHash } from "node:crypto";
import { createReadStream, statSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";
import { macUpdateSource } from "../src/core/update/macUpdateSource.ts";

/**
 * The update file an installed copy reads to learn of a newer version (docs/fork-mac-app.md), in
 * electron-updater's own shape, as JSON, which is also valid YAML.
 *
 *   node scripts/fork-mac-feed.ts <version> <zip> <out>
 */
export async function forkMacFeed(version: string, zip: string): Promise<string> {
  const digest = createHash("sha512");
  for await (const chunk of createReadStream(zip)) digest.update(chunk);
  const sha512 = digest.digest("base64");
  const url = macUpdateSource.downloadUrl(version, basename(zip));
  const feed = {
    version,
    files: [{ url, sha512, size: statSync(zip).size }],
    path: url,
    sha512,
    // electron-updater compares this with os.release(): Electron's macOS 12 floor is Darwin 21.
    minimumSystemVersion: "21.0.0",
  };
  return `${JSON.stringify(feed, null, 2)}\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [version, zip, out] = process.argv.slice(2);
  if (!version || !zip || !out) throw new Error("usage: fork-mac-feed.ts <version> <zip> <out>");
  writeFileSync(out, await forkMacFeed(version, zip));
}
