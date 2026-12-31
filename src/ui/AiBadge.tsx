import { Badge } from "./Badge";

/** Marks something an AI did through the MCP extension. Nothing means a person did it. */
export function AiBadge() {
  return (
    <Badge tone="info">
      <abbr title="Made by an AI through the MCP extension">AI</abbr>
    </Badge>
  );
}
