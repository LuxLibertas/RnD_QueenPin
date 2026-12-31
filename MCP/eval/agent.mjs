// Starts a fresh Claude Code agent that has this extension, or nothing, and no files, settings or memory.
import { spawn } from "node:child_process";
import path from "node:path";

const server = path.resolve(import.meta.dirname, "../release/rnd-queenpin-mcp/server/index.mjs");

/** The MCP settings file: the packaged extension with these settings, or no server at all. */
export function configFor(env) {
  return JSON.stringify({ mcpServers: env === null ? {} : { "rnd-queenpin": { type: "stdio", command: process.execPath, args: [server], env } } });
}

export function agentArguments({ ask, model, promptFile, mcpFile }) {
  return [
    ...["-p", ask, "--model", model, "--system-prompt-file", promptFile],
    ...["--restricted", "--setting-sources", "", "--strict-mcp-config", "--mcp-config", mcpFile, "--tools", "", "--allowedTools", "mcp__rnd-queenpin"],
    ...["--disable-slash-commands", "--no-session-persistence", "--output-format", "stream-json", "--verbose"],
  ];
}

// A run started from inside Claude Code would otherwise take on that session's settings.
const inherited = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^CLAUDE/i.test(name)));
const childEnv = { ...inherited, ENABLE_TOOL_SEARCH: "false", CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1", DISABLE_AUTOUPDATER: "1" };

export function askAgent(args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn("claude", args, { cwd, env: childEnv, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, timeout: 240_000 });
    let out = "";
    let err = "";
    child.stdout.setEncoding("utf8").on("data", (text) => (out += text));
    child.stderr.setEncoding("utf8").on("data", (text) => (err += text));
    child.on("error", reject);
    child.on("close", () => resolve({ out, err }));
  });
}
