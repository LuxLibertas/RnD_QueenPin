import { getConnection } from "@/server/db/client";
import { getSearchIndex } from "@/server/queries/details";

export function GET(): Response {
  return Response.json(getSearchIndex(getConnection().db), { headers: { "Cache-Control": "no-store" } });
}
