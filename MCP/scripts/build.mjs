// Bundles the server, with the app's own code taken from ../src. Three imports are swapped, because the app's versions
// need Next.js or would create database files. The build stops if the app starts importing anything else from Next.js.
import fs from "node:fs";
import path from "node:path";
import { build } from "esbuild";
import { licenceNotices } from "./licences.mjs";

const root = path.resolve(import.meta.dirname, "..");
const appRoot = path.resolve(root, "..");
const appSource = path.join(appRoot, "src");
const substitutes = path.join(root, "src", "substitutes");
const originalClient = path.join(appSource, "server", "db", "client.ts");

const SWAPPED = {
  "next/cache": path.join(substitutes, "next-cache.mts"),
  "next/navigation": path.join(substitutes, "next-navigation.mts"),
  "@/server/db/client": path.join(substitutes, "db-client.mts"),
};

/** @type {import("esbuild").Plugin} */
const appCode = {
  name: "app-code",
  setup(builder) {
    builder.onResolve({ filter: /^(next|react|react-dom)(\/|$)/ }, ({ path: request, importer }) => {
      const swapped = SWAPPED[request];
      return swapped ? { path: swapped } : { errors: [{ text: `${request} has no substitute, and is now imported by ${path.relative(appRoot, importer)}` }] };
    });
    builder.onResolve({ filter: /^@\// }, ({ path: request, importer, kind }) => {
      const swapped = SWAPPED[request];
      if (swapped) return { path: swapped };
      return builder.resolve(`./${request.slice(2)}`, { resolveDir: appSource, importer, kind });
    });
  },
};

if (!fs.existsSync(originalClient)) throw new Error("src/server/db/client.ts has moved, so its substitute no longer applies");

fs.rmSync(path.join(root, "build"), { recursive: true, force: true });
const result = await build({
  entryPoints: { "server/index": path.join(root, "src", "main.mts") },
  outdir: path.join(root, "build"),
  outExtension: { ".js": ".mjs" },
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  external: ["better-sqlite3"],
  // App files resolve packages from here, so the bundle holds one copy of each and needs only this folder's install.
  nodePaths: [path.join(root, "node_modules")],
  alias: Object.fromEntries(["drizzle-orm", "zod"].map((name) => [name, path.join(root, "node_modules", name)])),
  plugins: [appCode],
  banner: { js: "/* eslint-disable */" },
  // Licence notices go into one file instead, below.
  legalComments: "none",
  metafile: true,
  logLevel: "warning",
});

// A relative import in the app would slip past the swap above.
const importsOfClient = Object.entries(result.metafile.inputs).filter(([, input]) => input.imports.some((used) => path.resolve(used.path) === originalClient));
const unexpected = importsOfClient.map(([file]) => file).filter((file) => path.resolve(file) !== SWAPPED["@/server/db/client"]);
if (unexpected.length > 0) throw new Error(`These files reach the app's own database connection: ${unexpected.join(", ")}`);

const journal = path.join("migrations", "meta", "_journal.json");
fs.mkdirSync(path.join(root, "build", "migrations", "meta"), { recursive: true });
fs.copyFileSync(path.join(appRoot, journal), path.join(root, "build", journal));

const bundled = Object.values(result.metafile.outputs).flatMap((output) => Object.keys(output.inputs));
fs.writeFileSync(path.join(root, "build", "THIRD-PARTY-LICENCES.txt"), licenceNotices(root, bundled));

const bytes = Object.values(result.metafile.outputs).reduce((sum, output) => sum + output.bytes, 0);
console.log(`Built build/server/index.mjs (${Math.round(bytes / 1024)} KB)`);
