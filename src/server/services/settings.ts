import type { AppSettings } from "@/domain/settings";
import { settings } from "@/server/db/schema";
import { inTransaction, logChange, type ServiceContext } from "./context";

export function saveSettings(ctx: ServiceContext, values: AppSettings): void {
  inTransaction(ctx, (tx) => {
    tx.db
      .insert(settings)
      .values({ id: 1, ...values })
      .onConflictDoUpdate({ target: settings.id, set: values })
      .run();
    logChange(tx, { entityType: "settings", entityId: "1", workItemId: null, action: "changed", summary: "Settings changed" });
  });
}
