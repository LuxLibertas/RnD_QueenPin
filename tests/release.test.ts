import { describe, expect, it } from "vitest";
import { archiveArgs, checkVersionMatches, ReleaseError, releaseFiles, sha256SumsLine, versionOfTag } from "../scripts/release";

describe("versionOfTag", () => {
  it("reads the version from a release tag", () => {
    expect(versionOfTag("v0.1.0")).toBe("0.1.0");
    expect(versionOfTag("v12.0.3")).toBe("12.0.3");
  });

  it.each(["0.1.0", "v0.1", "v0.1.0-beta", "release-0.1.0", "v0.1.0 ", ""])("refuses %j", (tag) => {
    expect(() => versionOfTag(tag)).toThrow(ReleaseError);
  });
});

describe("checkVersionMatches", () => {
  it("passes when package.json carries the tag's version", () => {
    expect(checkVersionMatches("v0.2.0", "0.2.0")).toBe("0.2.0");
  });

  it("refuses a tag made before package.json was bumped", () => {
    expect(() => checkVersionMatches("v0.2.0", "0.1.0")).toThrow(/Bump package.json to 0.2.0/);
  });
});

describe("releaseFiles", () => {
  it("names the ZIP and its folder after the version, so an update extracts beside the old copy", () => {
    expect(releaseFiles("0.1.0")).toEqual({ folder: "RnD_QueenPin-0.1.0", zip: "RnD_QueenPin-0.1.0.zip", sums: "SHA256SUMS.txt" });
  });
});

describe("archiveArgs", () => {
  it("pins line endings, so the checksum doesn't depend on the builder's git config", () => {
    const args = archiveArgs("v0.1.0", "RnD_QueenPin-0.1.0", "out.zip");
    expect(args.slice(0, 4)).toEqual(["-c", "core.autocrlf=false", "-c", "core.eol=lf"]);
    expect(args).toContain("--prefix=RnD_QueenPin-0.1.0/");
    expect(args.at(-1)).toBe("v0.1.0");
  });
});

describe("sha256SumsLine", () => {
  const hash = "a".repeat(64);

  it("writes the format sha256sum -c reads", () => {
    expect(sha256SumsLine(hash, "RnD_QueenPin-0.1.0.zip")).toBe(`${hash}  RnD_QueenPin-0.1.0.zip\n`);
  });

  it.each(["A".repeat(64), "a".repeat(63), "not a hash"])("refuses %j", (bad) => {
    expect(() => sha256SumsLine(bad, "x.zip")).toThrow(ReleaseError);
  });
});
