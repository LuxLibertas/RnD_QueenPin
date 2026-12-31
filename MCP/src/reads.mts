import { createDatabase, withConnection } from "@/server/db/client";
import { inTurn } from "./queue.mts";
import { explainSqliteError, openWorkspace, type WorkspaceLocation } from "./workspace.mts";

/** Runs one read on a connection that can't write, inside one transaction, so every figure is from the same moment. */
export function readWorkspace<T>(location: WorkspaceLocation, work: () => T, signal?: AbortSignal): Promise<T> {
  return inTurn(async () => {
    const { sqlite, filePath } = openWorkspace(location, "read");
    try {
      return await withConnection({ sqlite, filePath, db: createDatabase(sqlite) }, () => sqlite.transaction(work).deferred());
    } catch (error) {
      throw explainSqliteError(error, "read");
    } finally {
      sqlite.close();
    }
  }, signal);
}
