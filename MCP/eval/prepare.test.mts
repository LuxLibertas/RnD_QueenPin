// Not a test: makes a fresh demo workspace, its JSON export and the expected answers, all for today, in EVAL_OUT.
import fs from "node:fs";
import path from "node:path";
import { it } from "vitest";
import { exportDatabase, serialiseExport } from "@/server/data-transfer/export-import";
import { bothSides } from "../tests/app-side.mts";
import { MIGRATIONS } from "../tests/helpers.mts";
import { questionsFor } from "./questions.mts";

it("prepares the evaluation", () => {
  const out = process.env.EVAL_OUT;
  if (out === undefined) throw new Error("Set EVAL_OUT");
  const sides = bothSides("demo");
  fs.mkdirSync(out, { recursive: true });
  fs.copyFileSync(sides.file, path.join(out, "rnd.sqlite"));
  fs.writeFileSync(path.join(out, "export.json"), serialiseExport(exportDatabase(sides.sqlite, MIGRATIONS)));
  fs.writeFileSync(path.join(out, "questions.json"), JSON.stringify({ today: sides.today, questions: questionsFor(sides) }, null, 2));
});
