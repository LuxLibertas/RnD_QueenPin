// Finds out whether an AI app can show this extension's "ask me first" question. Not part of the package.
// Run it from the AI app under test: node <path>/elicitation-probe.mts, with PROBE_LOG set to a file for the results.
// It has one tool, touches no database, and asks through the same mechanism that permanent changes will use.
import fs from "node:fs";
import { inputRequired, inputResponse, McpServer, type CallToolResult, type InputRequiredResult } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import * as z from "zod/v4";

function log(entry: object): void {
  const line = JSON.stringify({ at: new Date().toISOString(), ...entry });
  if (process.env.PROBE_LOG) fs.appendFileSync(process.env.PROBE_LOG, `${line}\n`);
  console.error(line);
}

const answerSchema = z.object({ approve: z.boolean().meta({ title: "Yes, go ahead" }) });

serveStdio(() => {
  const server = new McpServer({ name: "elicitation-probe", version: "1.0.0" });
  server.registerTool(
    "ask_test_question",
    { description: "Shows the user one harmless test question and reports their answer. Nothing is changed.", inputSchema: z.object({}) },
    async (_args, ctx): Promise<CallToolResult | InputRequiredResult> => {
      const reply = inputResponse(ctx.mcpReq.inputResponses, "approval");
      if (reply.kind === "missing") {
        log({ event: "asked", envelope: ctx.mcpReq.envelope, client: server.server.getClientVersion(), capabilities: server.server.getClientCapabilities(), protocol: server.server.getNegotiatedProtocolVersion() });
        return inputRequired({ inputRequests: { approval: inputRequired.elicit({ message: "Test question from QueenPin: approve a pretend change? Nothing will happen either way.", requestedSchema: answerSchema }) } });
      }
      log({ event: "answered", reply });
      return { content: [{ type: "text", text: `The question was answered: ${JSON.stringify(reply)}` }] };
    },
  );
  return server;
});
log({ event: "started" });
