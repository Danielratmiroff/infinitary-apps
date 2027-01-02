import type { MacSignConfiguration } from "./sign-release-mac.mjs";

/** The version of the copy the update check installs first; every build's own version is newer. */
export const OLDER_VERSION: string;
/** What a signature made with the restored certificate satisfies; throws when none is restored. */
export function forkRequirement(): string;
/** electron-builder's `mac.sign` hook for the fork's app. */
export function sign(configuration: MacSignConfiguration): Promise<void>;
export default sign;
