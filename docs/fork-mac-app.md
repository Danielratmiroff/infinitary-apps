# The fork's own Mac app

This fork ships its own Mac app, named Infinitary, which opens the same saved data as the official one.
Every push to the fork's `main` becomes a version that installed copies offer through the update button at the window's top right.
The original project's releases (`docs/alpha.md`) are untouched, and no job of the workflow here runs there.

## From a push to an installed copy

1. `.github/workflows/fork-mac-release.yml` builds the push as version `1.0.<run number>` with `electron-builder.fork.yml` and signs it with the fork's certificate.
2. The same run installs an older copy, updates it to the new zip and stops if that fails ("The update check").
3. Its `publish` job puts the zip in a release tagged `mac-v<version>`, then points the update file at it.
   The update file is alone in the release tagged `mac-updates`, so its address never changes.
4. An installed copy reads the update file when it starts and about every 4 hours, and shows the update button.
   **Update and restart** downloads, checks and installs the new version; nothing installs without that press.

While one push builds, only the newest push waits, since its build holds every push before it.
Neither release is marked as the latest, because the Android app's download address follows that mark (`docs/android-build.md`, "A fork's own app file").
A rerun of an older run never moves the update file back.
The Stable and Alpha channels both offer the same build.

`packaging/mac-update-source.json` names the repository and the tags, and `src/core/update/macUpdateSource.ts` is their one reader.

## The Mac that builds it

The workflow asks for GitHub's Intel Mac, `macos-15-intel`.
GitHub gives a fork's owner one with an Apple chip only now and then, and cancels the job unstarted otherwise (`docs/testing/fork-main-check.md`, "The Macs GitHub never gave it").
The app is universal, so both kinds of Mac build the same one, but the update check starts its Intel half.
GitHub ends its Intel Macs [in fall 2027](https://github.blog/changelog/2025-09-19-github-actions-macos-13-runner-image-is-closing-down/);
the label in `.github/workflows/fork-mac-release.yml` is the one thing to change then.

## The certificate

macOS replaces an installed copy only with an app that meets the copy's own signing requirement.
Without an Apple developer account, that requirement names the app's id and the exact certificate, so every build needs the same certificate and the id in `electron-builder.fork.yml` never changes.
A lost or replaced certificate ends updates for every installed copy: each then needs one more first installation.

Make it once, on any Mac:

```sh
node scripts/fork-mac-signing.ts create <folder>
```

The folder gets `fork-mac-signing.p12` and its `password`, both readable by their owner alone, and the command touches no keychain.
Keep a copy of the folder offline.
The repository's Actions secrets hold the same two values:

- `FORK_MAC_CERT_P12`: the `.p12` file in base64.
- `FORK_MAC_CERT_PASSWORD`: the password.

A build on `main` with either one missing stops within minutes and names them.
Each build restores the certificate under a password of that build's own, because macOS's `security` takes a password only on its command line.
`scripts/sign-fork-mac.mjs` then signs through the local signing of `docs/local-code-signing.md` and refuses a signature made with any other certificate.

## The first installation

The official app cannot update to this one, since its signature is another team's, so the first copy is installed by hand:

1. Download `Infinitary-<version>-universal.zip` from the newest `mac-v` release and open it.
2. Quit Infinitary, and move the new app into Applications in place of the old one.
3. Open it. macOS refuses an app with no Apple developer account once: open System Settings, Privacy & Security, and choose Open Anyway.
4. macOS asks again for the Keychain and for the permissions the old app had, since this is another app to it.

The saved data stays in `~/Library/Application Support/infinitary`.
A newer build can change that data in a way an older or official build cannot read, so copy the folder first to keep a way back.

## The update check

`scripts/check-fork-update.mjs` runs on the disposable Mac that built the version, before anything is published.
It installs a copy of the same build stamped `1.0.0` and signed with the same certificate,
presses the window's update button and **Update and restart**,
and requires the new version to be installed,
started on its own and able to take the next update.
The window runs beside its background first mate, as on a person's Mac (`docs/run.md`, "The window starts it").
The app is sent to a local server in GitHub's place, so the check reads nothing that is published.
Its pictures, logs and observations are kept as the run's `fork-update-evidence` artifact.

A pull request that changes the packaging, signing or update address runs the same build and check with a certificate made for that run alone.
It reads no secret and publishes nothing.

## Limits

- A build GitHub never found a Mac for publishes nothing: run it again from the Actions page, or let the next push hold it.
- Other computers paired with this one find no build of a `1.0.<run number>` version: only the official releases publish those.
- Each version stays in its own release until someone deletes it.
