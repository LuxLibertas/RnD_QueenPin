// Puts the built server together as a user receives it: a folder holding everything it needs, packed once and saved
// under two names. Claude Desktop opens the .mcpb; other AI apps run the server from the unpacked .zip.
// The same source always packs to the same bytes, so anyone can rebuild a release and compare its checksum.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { zipSync } from "fflate";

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

const TEXT = /(\.(md|txt|json|m?js)|LICENSE)$/;

/** Text is packed with LF endings, whatever this checkout uses. */
function contentOf(file) {
  const bytes = fs.readFileSync(file);
  return TEXT.test(file) ? Buffer.from(bytes.toString("utf8").replaceAll("\r\n", "\n")) : bytes;
}

const files = fs
  .readdirSync(folder, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => path.join(entry.parentPath, entry.name))
  .map((file) => [path.relative(folder, file).replaceAll("\\", "/"), contentOf(file)])
  .sort(([a], [b]) => (a < b ? -1 : 1));

const name = `rnd-queenpin-mcp-${version}`;
const bundle = path.join(release, `${name}.mcpb`);
// A fixed local time, which is what the ZIP format stores, so the bytes don't depend on when or where it was packed.
fs.writeFileSync(bundle, zipSync(Object.fromEntries(files), { level: 9, mtime: new Date(1980, 0, 1) }));
fs.copyFileSync(bundle, path.join(release, `${name}.zip`));

const hash = createHash("sha256").update(fs.readFileSync(bundle)).digest("hex");
fs.writeFileSync(path.join(release, "SHA256SUMS.txt"), [`${hash}  ${name}.mcpb`, `${hash}  ${name}.zip`, ""].join("\n"));
console.log(`Packed release/${name}.mcpb and .zip (${Math.round(fs.statSync(bundle).size / 1024)} KB)\n  SHA-256 ${hash}`);
