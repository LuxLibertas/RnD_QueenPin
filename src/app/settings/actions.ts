"use server";

import fs from "node:fs";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { CAPACITY_DISPLAY_UNITS, CURRENCIES } from "@/domain/vocabulary";
import { fields, runAction } from "@/server/action-helpers";
import { saveSettings } from "@/server/services/settings";
import { backupDatabase, describeBackupFolderError, exclusive, InvalidDataFileError, listBackups, restoreDatabase } from "@/server/data-transfer/backup";
import { ImportRejectedError, importIntoEmptyDatabase, parseExport } from "@/server/data-transfer/export-import";
import { DatabaseInUseError, stagedPath } from "@/server/data-transfer/replace-database";
import { closeConnection, getConnection } from "@/server/db/client";
import { ReplaceInProgressError } from "@/server/db/replace-lock";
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
  if (error instanceof InvalidDataFileError || error instanceof ImportRejectedError || error instanceof ReplaceInProgressError || error instanceof DatabaseInUseError) {
    return { status: "error", message: error.message };
  }
  throw error;
}

const uploadedFile = z.instanceof(File).refine((file) => file.size > 0, "Choose a file first.");

export async function savePreferences(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(
    z.object({
      capacityDisplay: z.enum(CAPACITY_DISPLAY_UNITS),
      standardHoursPerWeek: z.coerce.number().positive("Standard hours must be more than zero."),
      milestoneLookaheadDays: z.coerce.number().int().min(0, "A look-ahead can't be negative."),
      gateLookaheadDays: z.coerce.number().int().min(0, "A look-ahead can't be negative."),
      staleAfterDays: z.coerce.number().int().min(1, "Staleness needs at least one day."),
      utilisationWindowDays: z.coerce.number().int().min(1, "The utilisation window needs at least one day."),
      maxSimultaneousPriorities: z.coerce.number().int().min(1, "The priority limit needs to be at least one."),
      overAllocationTolerancePercent: z.coerce.number().min(0, "The tolerance can't be negative."),
      criticalRiskScore: z.coerce.number().int().min(1, "The critical risk score must be between 1 and 25.").max(25, "The critical risk score must be between 1 and 25."),
      hotspotMinEvents: z.coerce.number().int().min(2, "A hotspot needs at least two events."),
      hotspotWindowDays: z.coerce.number().int().min(1, "The hotspot window needs at least one day."),
      planningHorizonMonths: z.coerce.number().int().min(1, "The planning horizon must be between 1 and 24 months.").max(24, "The planning horizon must be between 1 and 24 months."),
      snapshotIntervalDays: z.coerce.number().int().min(1, "Snapshots need to be at least a day apart."),
      currency: z.enum(CURRENCIES),
      budgetTolerancePercent: z.coerce.number().int("The budget tolerance must be a whole percentage.").min(0, "The budget tolerance must be between 0 and 100%.").max(100, "The budget tolerance must be between 0 and 100%."),
      backupDir: fields.optionalText,
      autoBackupIntervalDays: z.coerce.number().int("Days between automatic backups must be a whole number.").min(0, "Days between automatic backups can't be negative. Use 0 to turn them off."),
      autoBackupsKept: z.coerce.number().int("Automatic backups kept must be a whole number.").min(1, "Keep at least one automatic backup."),
    }),
    formData,
    (input, { ctx }) => {
      saveSettings(ctx, input);
      return { message: "Settings saved." };
    },
  );
}

/** A folder that can't be written to, such as a removed drive, is a message on the page. Anything else is a bug. */
export async function backupNow(): Promise<ActionResult> {
  // The connection is fetched inside the lock: a restore that ran first will have replaced it.
  let backupDir = "";
  let backupPath: string;
  try {
    backupPath = await exclusive(async () => {
      const { sqlite, db } = getConnection();
      backupDir = resolveBackupDir(db);
      return backupDatabase(sqlite, backupDir, "manual");
    });
  } catch (error) {
    const message = describeBackupFolderError(error, backupDir);
    if (message === null) throw error;
    return { status: "error", message };
  }
  revalidatePath("/settings");
  return { status: "success", message: `Backed up to ${backupPath}` };
}

export async function importExportFile(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  const parsed = uploadedFile.safeParse(formData.get("file"));
  if (!parsed.success) return { status: "error", message: "Choose an export file first." };

  try {
    const file = parseExport(await parsed.data.text());
    await exclusive(async () => importIntoEmptyDatabase(file, replaceOptions()));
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
    const { safetyBackupPath } = await exclusive(() => restoreDatabase(backup.filePath, replaceOptions()));
    revalidatePath("/", "layout");
    return { status: "success", message: restoredMessage(safetyBackupPath) };
  } catch (error) {
    return asRejection(error);
  }
}

export async function restoreUploadedFile(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  const parsed = uploadedFile.safeParse(formData.get("file"));
  if (!parsed.success) return { status: "error", message: "Choose a backup file first." };

  const staged = stagedPath(defaultDbPath(), "upload");
  fs.writeFileSync(staged, Buffer.from(await parsed.data.arrayBuffer()));
  try {
    const { safetyBackupPath } = await exclusive(() => restoreDatabase(staged, replaceOptions()));
    revalidatePath("/", "layout");
    return { status: "success", message: restoredMessage(safetyBackupPath) };
  } catch (error) {
    return asRejection(error);
  } finally {
    fs.rmSync(staged, { force: true });
  }
}
