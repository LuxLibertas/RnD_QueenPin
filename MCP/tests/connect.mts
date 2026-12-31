import { Client, type ElicitResult } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { onCleanup, PACKAGED_SERVER, tempFolder } from "./helpers.mts";

/** The person's side of a scripted AI app: how they answer each question. Left out, the app can't show questions. */
export type Answerer = (question: string, form: unknown) => ElicitResult | Promise<ElicitResult>;

export function scriptedClient(mode: "auto" | "legacy", answerer?: Answerer): Client {
  const client = new Client({ name: "test", version: "1.0.0" }, { versionNegotiation: { mode }, capabilities: answerer === undefined ? {} : { elicitation: { form: {} } } });
  if (answerer !== undefined) client.setRequestHandler("elicitation/create", (request) => answerer(request.params.message, "requestedSchema" in request.params ? request.params.requestedSchema : undefined));
  return client;
}

/** Starts the package as a user receives it, as its own process, from an unrelated folder. */
export async function connect(env: Record<string, string>, mode: "auto" | "legacy" = "legacy", answerer?: Answerer) {
  const cwd = tempFolder();
  const client = scriptedClient(mode, answerer);
  const transport = new StdioClientTransport({ command: process.execPath, args: [PACKAGED_SERVER], cwd, env: { ...process.env, ...env } as Record<string, string>, stderr: "pipe" });
  await client.connect(transport);
  onCleanup(() => client.close());
  return { client, cwd, transport };
}
