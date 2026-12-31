// Puts the built server together as a user receives it: a folder holding everything it needs, packed once and saved
// under two names. Claude Desktop opens the .mcpb; other AI apps run the server from the unpacked .zip.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { packExtension } from "@anthropic-ai/mcpb";

const root = path.resolve(import.meta.dirname, "..");
const release = path.join(root, "release");
const folder = path.join(release, "rnd-queenpin-mcp");

const manifest = JSON.parse(fs.readFileSync(path.join(root, "packaging", "manifest.json"), "utf8"));
const { version } = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
if (manifest.version !== version) throw new Error(`manifest.json says ${manifest.version} and package.json says ${version}`);

fs.rmSync(release, { recursive: true, force: true });
fs.cpSync(path.join(root, "build"), folder, { recursive: true });
fs.copyFileSync(path.join(root, "packaging", "manifest.json"), path.join(folder, "manifest.json"));
fs.copyFileSync(path.join(root, "README.md"), path.join(folder, "README.md"));
fs.copyFileSync(path.join(root, "..", "LICENSE"), path.join(folder, "LICENSE"));

// The SQLite module is native code, so it can't be bundled. Its source and build files aren't needed to run it.
for (const part of ["package.json", "LICENSE", "lib", "prebuilds"]) {
  fs.cpSync(path.join(root, "node_modules", "better-sqlite3", part), path.join(folder, "node_modules", "better-sqlite3", part), { recursive: true });
}

const name = `rnd-queenpin-mcp-${version}`;
const bundle = path.join(release, `${name}.mcpb`);
if (!(await packExtension({ extensionPath: folder, outputPath: bundle, silent: true }))) throw new Error("The package wasn't made. Run: npx mcpb validate packaging/manifest.json");
fs.copyFileSync(bundle, path.join(release, `${name}.zip`));

const hash = createHash("sha256").update(fs.readFileSync(bundle)).digest("hex");
fs.writeFileSync(path.join(release, "SHA256SUMS.txt"), [`${hash}  ${name}.mcpb`, `${hash}  ${name}.zip`, ""].join("\n"));
console.log(`Packed release/${name}.mcpb and .zip (${Math.round(fs.statSync(bundle).size / 1024)} KB)\n  SHA-256 ${hash}`);
