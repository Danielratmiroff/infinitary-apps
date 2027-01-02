import configuration from "../../../packaging/mac-update-source.json" with { type: "json" };

/**
 * Where a direct Mac copy of this fork reads its updates (docs/fork-mac-app.md):
 * the fork's own GitHub Releases, never the project's download host, whose
 * builds would replace the fork's changes. One release, `feedTag`, holds only
 * the update file, so its address never moves; each version's ZIP is in a
 * release of its own. GitHub's "latest release" is not read: the Android app's
 * releases take it.
 */
export function macUpdateSourceFor(source: {
  repository: string;
  feedTag: string;
  versionTagPrefix: string;
}) {
  if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(source.repository))
    throw new Error("Invalid Mac update repository");
  if (![source.feedTag, source.versionTagPrefix].every((tag) => /^[a-z][a-z0-9-]*$/.test(tag)))
    throw new Error("Invalid Mac update tag");
  const releases = `https://github.com/${source.repository}/releases`;
  const tagOf = (version: string) => `${source.versionTagPrefix}${version}`;
  return {
    feedUrl: `${releases}/download/${source.feedTag}/`,
    releasesUrl: `${releases}?q=${encodeURIComponent(source.versionTagPrefix)}`,
    releaseUrl: (version: string) => `${releases}/tag/${tagOf(version)}`,
    downloadUrl: (version: string, asset: string) =>
      `${releases}/download/${tagOf(version)}/${asset}`,
  };
}

export const macUpdateSource = macUpdateSourceFor(configuration);
