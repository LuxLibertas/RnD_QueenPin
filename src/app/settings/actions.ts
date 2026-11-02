"use server";

import fs from "node:fs";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { backupDatabase, InvalidDataFileError, listBackups, restoreDatabase } from "@/server/data-transfer/backup";
import { ImportRejectedError, importIntoEmptyDatabase, parseExport } from "@/server/data-transfer/export-import";
import { closeConnection, getConnection } from "@/server/db/client";
import { defaultDbPath, migrationsDir } from "@/server/paths";
import { resolveBackupDir } from "@/server/queries/settings";
import type { ActionResult } from "@/ui/action-result";

function replaceOptions() {
  return {
    dbPath: defaultDbPath(),
    backupDir: resolveBackupDir(getConnection().db),
    migrationsDir: migrationsDir(),
    closeCurrent: closeConnection,
  };
}

/** Turns an expected rejection into a message on the page. Anything else is a bug, and reaches the error page. */
function asRejection(error: unknown): ActionResult {
  if (error instanceof InvalidDataFileError || error instanceof ImportRejectedError) {
    return { status: "error", message: error.message };
  }
  throw error;
}

const uploadedFile = z.instanceof(File).refine((file) => file.size > 0, "Choose a file first.");

export async function backupNow(): Promise<ActionResult> {
  const { sqlite, db } = getConnection();
  const backupPath = await backupDatabase(sqlite, resolveBackupDir(db), "manual");
  revalidatePath("/settings");
  return { status: "success", message: `Backed up to ${backupPath}` };
}

export async function importExportFile(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  const parsed = uploadedFile.safeParse(formData.get("file"));
  if (!parsed.success) return { status: "error", message: "Choose an export file first." };

  try {
    const file = parseExport(await parsed.data.text());
    importIntoEmptyDatabase(file, replaceOptions());
  } catch (error) {
    return asRejection(error);
  }
  revalidatePath("/", "layout");
  return { status: "success", message: "Export imported." };
}

function restoredMessage(safetyBackupPath: string | null): string {
  return safetyBackupPath ? `Restored. Your previous data was saved to ${safetyBackupPath}` : "Restored.";
}

/** Only a name from the backup list is accepted, so a crafted value can't reach a file outside that folder. */
export async function restoreBackup(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  const fileName = z.string().min(1).safeParse(formData.get("fileName"));
  if (!fileName.success) return { status: "error", message: "Choose a backup first." };
  const backup = listBackups(resolveBackupDir(getConnection().db)).find((candidate) => candidate.fileName === fileName.data);
  if (!backup) return { status: "error", message: "That backup no longer exists." };

  try {
    const { safetyBackupPath } = await restoreDatabase(backup.filePath, replaceOptions());
    revalidatePath("/", "layout");
    return { status: "success", message: restoredMessage(safetyBackupPath) };
  } catch (error) {
    return asRejection(error);
  }
}

export async function restoreUploadedFile(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  const parsed = uploadedFile.safeParse(formData.get("file"));
  if (!parsed.success) return { status: "error", message: "Choose a backup file first." };

  const staged = `${defaultDbPath()}.upload`;
  fs.writeFileSync(staged, Buffer.from(await parsed.data.arrayBuffer()));
  try {
    const { safetyBackupPath } = await restoreDatabase(staged, replaceOptions());
    revalidatePath("/", "layout");
    return { status: "success", message: restoredMessage(safetyBackupPath) };
  } catch (error) {
    return asRejection(error);
  } finally {
    fs.rmSync(staged, { force: true });
  }
}
