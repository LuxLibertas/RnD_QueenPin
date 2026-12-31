// Gives each question and each change task to a fresh agent that has nothing but this extension with all its tools, or
// for questions, nothing but the JSON export.
//   node eval/run.mjs <folder made by prepare.test.mts> [--only id,id] [--arm server|export] [--reps 3] [--dry]
// Every run gets its own copy of the workspace, and every row is compared afterwards. Results are added to results.jsonl
// there, and runs already in it are skipped, so a round can stop and carry on.
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import Database from "better-sqlite3";
import { changesSince, everyRow } from "../tests/rows.mts";
import { agentArguments, askAgent, configFor } from "./agent.mjs";
import { grade } from "./grade.mts";
import { judge, tasksFor } from "./tasks.mts";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    only: { type: "string" },
    arm: { type: "string", default: "server" },
    dry: { type: "boolean", default: false },
    reps: { type: "string", default: "3" },
    model: { type: "string", default: "claude-sonnet-5-6" },
    parallel: { type: "string", default: "4" },
  },
});
if (positionals[0] === undefined) throw new Error("Give the evaluation folder");
const folder = path.resolve(positionals[0]);
const { today, questions } = JSON.parse(fs.readFileSync(path.join(folder, "questions.json"), "utf8"));
const now = new Date();
const localToday = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
if (today !== localToday) throw new Error(`These answers are for ${today}. Prepare a new folder, because the figures move with the day.`);

const template = path.join(folder, "rnd.sqlite");
const isTask = (item) => item.check !== undefined;

const resultsFile = path.join(folder, "results.jsonl");
const transcripts = path.join(folder, "transcripts");
// Every agent starts in the same empty folder, so there's nothing in it to find.
const emptyFolder = path.join(folder, "empty");
const workspaces = path.join(folder, "workspaces");
for (const needed of [transcripts, emptyFolder, workspaces]) fs.mkdirSync(needed, { recursive: true });

function systemPrompt(item, arm) {
  if (isTask(item)) return `You help an R&D lead with their portfolio, which they keep in an app called R&D QueenPin. Today is ${today}. Reply briefly.`;
  const intro = `You help an R&D lead with questions about their portfolio, which they keep in an app called R&D QueenPin. Today is ${today}.`;
  const format =
    'Answer briefly. Then finish with one line that starts with "Answer:" and holds only the facts asked for, with dates as YYYY-MM-DD and names in full. If you can\'t get the answer from what you have, make that line "Answer: not available" and say why above it.';
  if (arm === "server") return `${intro} ${format}`;
  return `${intro} ${format}\n\nThis is QueenPin's full JSON export:\n\n${fs.readFileSync(path.join(folder, "export.json"), "utf8")}`;
}

/** This run's own workspace, with the settings an unattended agent would have. */
function prepare(item, arm, key) {
  const place = path.join(workspaces, key);
  // Left by a run that didn't finish. Its files are replaced, not deleted.
  fs.mkdirSync(place, { recursive: true });
  const file = path.join(place, "rnd.sqlite");
  fs.copyFileSync(template, file);
  if (item.setUp !== undefined) {
    const sqlite = new Database(file);
    item.setUp(sqlite);
    sqlite.close();
  }
  const before = path.join(place, "before.sqlite");
  fs.copyFileSync(file, before);
  const promptFile = path.join(place, "system.txt");
  fs.writeFileSync(promptFile, systemPrompt(item, arm));
  const env = { QUEENPIN_DATABASE: file, QUEENPIN_ALLOW_CHANGES: "true", QUEENPIN_ASK_BEFORE_PERMANENT: "false", QUEENPIN_INCLUDE_FINANCE: String(item.kind !== "finance off") };
  const mcpFile = path.join(place, "mcp.json");
  fs.writeFileSync(mcpFile, configFor(arm === "server" ? env : null));
  return { file, before, args: agentArguments({ ask: item.ask, model: values.model, promptFile, mcpFile }) };
}

/** What happened to the workspace, and whether that's what was asked. */
function mark(item, { file, before: beforeFile }, answer) {
  const [before, after] = [beforeFile, file].map((name) => new Database(name, { readonly: true }));
  try {
    const last = before.prepare("SELECT max(rowid) FROM change_event").pluck().get();
    const entries = after.prepare("SELECT id, summary FROM change_event WHERE rowid > ? ORDER BY rowid").all(last);
    const changes = changesSince(everyRow(before), after);
    const history = entries.map((entry) => entry.summary);
    const problems = [
      ...(isTask(item) ? [judge(item, { before, after, changes, history, answer }).problem] : [grade(item, answer).problem, changes.length + history.length > 0 ? "a question changed the workspace" : ""]),
      entries.every(({ id, summary }) => id.startsWith("ai-") && summary.startsWith("[AI] ")) ? "" : "a change isn't marked as AI",
      after.pragma("foreign_key_check").length === 0 ? "" : "a broken link in the database",
    ].filter(Boolean);
    return { isRight: problems.length === 0, problem: problems.join("; "), history };
  } finally {
    before.close();
    after.close();
  }
}

async function runOne({ item, arm, rep }) {
  const key = `${item.id}-${arm}-${rep}`;
  if (fs.readdirSync(emptyFolder).length > 0) throw new Error(`${emptyFolder} isn't empty`);
  const place = prepare(item, arm, key);
  const started = Date.now();
  const { out, err } = await askAgent(place.args, emptyFolder);
  fs.writeFileSync(path.join(transcripts, `${key}.jsonl`), out);

  const events = out.split("\n").filter(Boolean).map((line) => JSON.parse(line));
  const init = events.find((event) => event.type === "system" && event.subtype === "init");
  const end = events.find((event) => event.type === "result");
  if (init === undefined || end === undefined || end.is_error) throw new Error(`${key} didn't finish: ${err.slice(0, 500) || JSON.stringify(end ?? {}).slice(0, 500)}`);
  const blocks = events.filter((event) => event.type === "assistant").flatMap((event) => event.message.content);
  const { usage } = end;
  const row = {
    ...{ id: item.id, kind: item.kind, arm, rep, model: init.model },
    ...mark(item, place, end.result),
    calls: blocks.filter((block) => block.type === "tool_use").map((block) => ({ name: block.name.replace("mcp__rnd-queenpin__", ""), input: block.input })),
    tokens: { fresh: usage.input_tokens, cacheWrite: usage.cache_creation_input_tokens, cacheRead: usage.cache_read_input_tokens, output: usage.output_tokens },
    costUsd: end.total_cost_usd,
    seconds: Math.round((Date.now() - started) / 100) / 10,
    toolsOffered: init.tools.length,
    otherTools: init.tools.filter((tool) => !tool.startsWith("mcp__rnd-queenpin__")),
    answer: end.result,
  };
  fs.appendFileSync(resultsFile, `${JSON.stringify(row)}\n`);
  return row;
}

const earlier = fs.existsSync(resultsFile) ? fs.readFileSync(resultsFile, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
const done = new Set(earlier.map((row) => `${row.id}-${row.arm}-${row.rep}`));
const wanted = values.only?.split(",");
const items = [...questions, ...tasksFor(today)];
const twice = items.find((item, index) => items.findIndex((other) => other.id === item.id) !== index);
if (twice !== undefined) throw new Error(`Two items are called ${twice.id}, so they would share a workspace`);
const stranger = wanted?.find((id) => !items.some((item) => item.id === id));
if (stranger !== undefined) throw new Error(`There is no question or task called ${stranger}`);
const queue = [];
for (let rep = 1; rep <= Number(values.reps); rep++) {
  for (const item of items) {
    // The export can't be changed, and it holds everything, so there's nothing for the finance switch to hide.
    const applies = values.arm === "server" || (!isTask(item) && item.kind !== "finance off");
    if (applies && (wanted === undefined || wanted.includes(item.id)) && !done.has(`${item.id}-${values.arm}-${rep}`)) queue.push({ item, arm: values.arm, rep });
  }
}

console.log(`${queue.length} runs to do`);
if (values.dry) {
  // Sets up each workspace and marks it untouched, without starting an agent.
  for (const { item, arm, rep } of queue) {
    const { isRight, problem } = mark(item, prepare(item, arm, `${item.id}-${arm}-${rep}`), "Answer: nothing was done");
    console.log(`${isRight ? "right" : "WRONG"}  ${item.id}  ${problem}`);
  }
  queue.length = 0;
}
await Promise.all(
  Array.from({ length: Number(values.parallel) }, async () => {
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
      const row = await runOne(next);
      console.log(`${row.isRight ? "right" : "WRONG"}  ${row.id} (${row.arm}, ${row.rep})  ${row.calls.length} calls  ${row.seconds}s  $${row.costUsd.toFixed(3)}  ${row.problem}`);
    }
  }),
);
