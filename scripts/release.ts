/** Pure rules for building a release ZIP. No side effects, so the tests can import them. */

export const REPO_FOLDER = "RnD_QueenPin";

export class ReleaseError extends Error {}

/** The version in a release tag such as v0.1.0. */
export function versionOfTag(tag: string): string {
  const match = /^v(\d+\.\d+\.\d+)$/.exec(tag);
  if (!match?.[1]) throw new ReleaseError(`"${tag}" isn't a release tag. Use the form v1.2.3.`);
  return match[1];
}

/** Refuses a tag whose package.json carries a different version, so the About page can't disagree with the release. */
export function checkVersionMatches(tag: string, packageVersion: string): string {
  const version = versionOfTag(tag);
  if (version !== packageVersion) {
    throw new ReleaseError(`${tag} has version ${packageVersion} in its package.json. Bump package.json to ${version} before tagging.`);
  }
  return version;
}

export interface ReleaseFiles {
  /** The folder the ZIP extracts to. */
  folder: string;
  zip: string;
  sums: string;
}

export function releaseFiles(version: string): ReleaseFiles {
  return { folder: `${REPO_FOLDER}-${version}`, zip: `${REPO_FOLDER}-${version}.zip`, sums: "SHA256SUMS.txt" };
}

/**
 * git arguments that build the ZIP. The line-ending settings are pinned so the bytes depend only on the tag and
 * .gitattributes (CRLF for .bat files), not on the builder's own git config: anyone can rebuild it and get the same checksum.
 */
export function archiveArgs(tag: string, folder: string, output: string): string[] {
  return ["-c", "core.autocrlf=false", "-c", "core.eol=lf", "archive", "--format=zip", `--prefix=${folder}/`, "-o", output, tag];
}

/** One line in the format `sha256sum -c` reads: the hash, two spaces, the file name. */
export function sha256SumsLine(hash: string, fileName: string): string {
  if (!/^[0-9a-f]{64}$/.test(hash)) throw new ReleaseError(`"${hash}" isn't a SHA-256 hash.`);
  return `${hash}  ${fileName}\n`;
}
