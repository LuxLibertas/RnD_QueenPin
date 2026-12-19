import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { archiveArgs, checkVersionMatches, ReleaseError, releaseFiles, sha256SumsLine, versionOfTag } from "./release";

/** Builds release/<tag>/<zip> and SHA256SUMS.txt from a tag, ready to attach to a GitHub Release. */
function main(): void {
  const tag = process.argv[2];
  if (!tag) throw new ReleaseError("Usage: npm run release:zip -- v1.2.3");
  versionOfTag(tag);

  const git = (args: string[]) => execFileSync("git", args, { encoding: "utf8" });
  try {
    git(["rev-parse", "--verify", "--quiet", `refs/tags/${tag}^{commit}`]);
  } catch (error) {
    // rev-parse --quiet reports a missing tag only through exit code 1. Anything else, such as no git, is a real failure.
    if (error instanceof Error && "status" in error && error.status === 1) {
      throw new ReleaseError(`There's no tag ${tag}. Create it with: git tag -a ${tag} -m "${tag}"`);
    }
    throw error;
  }

  const packageJson = z.object({ version: z.string() }).parse(JSON.parse(git(["show", `${tag}:package.json`])));
  const version = checkVersionMatches(tag, packageJson.version);
  const files = releaseFiles(version);

  const outDir = path.resolve("release", tag);
  fs.mkdirSync(outDir, { recursive: true });
  const zipPath = path.join(outDir, files.zip);
  execFileSync("git", archiveArgs(tag, files.folder, zipPath), { stdio: "inherit" });

  const hash = createHash("sha256").update(fs.readFileSync(zipPath)).digest("hex");
  fs.writeFileSync(path.join(outDir, files.sums), sha256SumsLine(hash, files.zip));

  console.log(`${files.zip}\n  SHA-256 ${hash}\n  in ${outDir}`);
  console.log(`Publish with: gh release create ${tag} "${zipPath}" "${path.join(outDir, files.sums)}" --title "${tag}" --notes-file <notes>`);
}

try {
  main();
} catch (error) {
  console.error(error instanceof ReleaseError ? error.message : error);
  process.exitCode = 1;
}
