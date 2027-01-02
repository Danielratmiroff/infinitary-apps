/** The common name of every certificate the local signer looks for. */
export const LOCAL_IDENTITY_NAME: string;
/** The identifier a locally signed app carries in its signature. */
export const LOCAL_SIGNING_IDENTIFIER: string;
/** The files of one signing folder: the developer's own when none is named. */
export function localCodesignPaths(dir?: string): {
  dir: string;
  keychain: string;
  certificate: string;
  bundle: string;
  secret: string;
};
/** What a signature made with the certificate of this SHA-1 satisfies. */
export function designatedRequirement(certificateSha1: string, identifier?: string): string;
