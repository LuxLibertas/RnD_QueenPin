// The three switches and the workspace path. Read once when the server starts, from settings that only the AI host's
// own configuration can supply, so nothing an agent does through QueenPin can change them.
import path from "node:path";

export interface ExtensionConfig {
  /** Null when not set. The server still starts, so the person sees the reason in the chat. */
  databasePath: string | null;
  allowChanges: boolean;
  includeFinance: boolean;
  askBeforePermanent: boolean;
}

export const SETTING_NAMES = {
  databasePath: "QUEENPIN_DATABASE",
  allowChanges: "QUEENPIN_ALLOW_CHANGES",
  includeFinance: "QUEENPIN_INCLUDE_FINANCE",
  askBeforePermanent: "QUEENPIN_ASK_BEFORE_PERMANENT",
} as const;

export class ConfigError extends Error {}

function readSwitch(env: NodeJS.ProcessEnv, name: string, fallback: boolean): boolean {
  const value = env[name]?.trim().toLowerCase() ?? "";
  if (value === "") return fallback;
  if (value === "true" || value === "on") return true;
  if (value === "false" || value === "off") return false;
  // Guessing could grant more access than was meant, so a typo stops the server.
  throw new ConfigError(`${name} must be "true" or "false".`);
}

/** Without the quotes that Windows' "Copy as path" puts round it. Whether it can be used is for openWorkspace to say. */
function readPath(value: string | undefined): string | null {
  const given = (value ?? "").trim().replace(/^"(.*)"$/, "$1").trim();
  return given === "" ? null : path.normalize(given);
}

export function readConfig(env: NodeJS.ProcessEnv): ExtensionConfig {
  return {
    databasePath: readPath(env[SETTING_NAMES.databasePath]),
    allowChanges: readSwitch(env, SETTING_NAMES.allowChanges, false),
    includeFinance: readSwitch(env, SETTING_NAMES.includeFinance, false),
    askBeforePermanent: readSwitch(env, SETTING_NAMES.askBeforePermanent, true),
  };
}
