// The licences of everything built into the server, which have to travel with it. Some packages arrive already built
// into the MCP SDK, which marks where each begins. The build stops if a licence text is missing.
import fs from "node:fs";
import path from "node:path";

const VENDORED = /^\/\/#region .*node_modules\/\.pnpm\/[^\n]*?\/node_modules\/((?:@[^/\n]+\/)?[^/\n]+)\//gm;
const VENDORED_VERSION = /^\/\/#region .*node_modules\/\.pnpm\/((?:@[^/\n]+\+)?[^/@\n]+)@([^/_\n]+)/gm;

/** Every bundled package as "name@version", from the files esbuild says it used. */
export function bundledPackages(root, files) {
  const found = new Set();
  for (const file of files.filter((name) => name.includes("node_modules/"))) {
    const [name] = /^(?:@[^/]+\/)?[^/]+/.exec(file.slice(file.lastIndexOf("node_modules/") + "node_modules/".length)) ?? [];
    const { version } = JSON.parse(fs.readFileSync(path.join(root, "node_modules", name, "package.json"), "utf8"));
    found.add(`${name}@${version}`);
    const text = fs.readFileSync(path.join(root, file), "utf8");
    const vendored = [...text.matchAll(VENDORED_VERSION)];
    if (vendored.length !== [...text.matchAll(VENDORED)].length) throw new Error(`Can't tell which packages are built into ${file}`);
    for (const [, vendoredName, vendoredVersion] of vendored) found.add(`${vendoredName.replace("+", "/")}@${vendoredVersion}`);
  }
  return [...found].sort();
}

function licenceText(root, id) {
  const at = id.lastIndexOf("@");
  const [name, version] = [id.slice(0, at), id.slice(at + 1)];
  const installed = path.join(root, "node_modules", name);
  const isInstalled = fs.existsSync(path.join(installed, "LICENSE")) && JSON.parse(fs.readFileSync(path.join(installed, "package.json"), "utf8")).version === version;
  const kept = path.join(root, "packaging", "licences", `${id.replace("/", "+")}.txt`);
  if (!isInstalled && !fs.existsSync(kept)) throw new Error(`${id} is built into the server, and its licence isn't. Save it as ${path.relative(root, kept)}`);
  return fs.readFileSync(isInstalled ? path.join(installed, "LICENSE") : kept, "utf8").replace(/\r\n/g, "\n").trim();
}

export function licenceNotices(root, files) {
  const packages = bundledPackages(root, files);
  const rule = "=".repeat(80);
  return [
    "The R&D QueenPin MCP extension contains the open-source packages below, each under its own licence.",
    "better-sqlite3 is included as a separate folder, with its licence inside.",
    ...packages.map((id) => `${rule}\n${id}\n${rule}\n\n${licenceText(root, id)}`),
    "",
  ].join("\n\n");
}
