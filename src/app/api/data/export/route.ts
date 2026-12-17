import { localCalendarDate } from "@/domain/calendar-date";
import { exportDatabase, serialiseExport } from "@/server/data-transfer/export-import";
import { getConnection } from "@/server/db/client";
import { migrationsDir } from "@/server/paths";

export function GET(): Response {
  const file = exportDatabase(getConnection().sqlite, migrationsDir());
  return new Response(serialiseExport(file), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="rnd-export-${localCalendarDate(new Date())}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
