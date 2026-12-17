"use client";

import { useActionState, useRef, useState } from "react";
import type { BackupInfo } from "@/server/data-transfer/backup";
import type { BackupSummary } from "@/server/queries/backups";
import { IDLE_RESULT, type ActionResult } from "@/ui/action-result";
import { Badge } from "@/ui/Badge";
import { formatAge, formatBytes, formatDateTime } from "@/ui/format";
import { BACKUP_LABELS_TEXT } from "@/ui/labels";
import { backupNow, importExportFile, restoreBackup, restoreUploadedFile } from "./actions";
import styles from "./settings.module.css";

function ResultMessage({ result }: { result: ActionResult }) {
  if (result.status === "idle") return null;
  return (
    <p className={result.status === "success" ? styles.success : styles.failure} role={result.status === "error" ? "alert" : "status"}>
      <strong>{result.status === "success" ? "Done: " : "Not done: "}</strong>
      {result.message}
    </p>
  );
}

/** Restoring replaces everything, so it asks first. The native dialog handles focus and Escape. */
function ConfirmRestoreButton({ label, summary, formId, disabled }: { label: string; summary: string; formId: string; disabled?: boolean }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className={styles.dangerButton} disabled={disabled} onClick={() => dialogRef.current?.showModal()}>
        {label}
      </button>
      <dialog ref={dialogRef} className={styles.dialog} aria-labelledby={`${formId}-title`}>
        <h3 id={`${formId}-title`}>Replace all current data?</h3>
        <p>{summary}</p>
        <p>Your current data is backed up first, so you can return to it.</p>
        <div className={styles.dialogActions}>
          <button type="button" className={styles.button} onClick={() => dialogRef.current?.close()} autoFocus>
            Cancel
          </button>
          <button type="submit" form={formId} className={styles.dangerButton} onClick={() => dialogRef.current?.close()}>
            Replace data
          </button>
        </div>
      </dialog>
    </>
  );
}

function BackupRow({ backup }: { backup: BackupInfo }) {
  const [result, action, isPending] = useActionState(restoreBackup, IDLE_RESULT);
  const formId = `restore-${backup.fileName}`;
  return (
    <tr>
      <td>{formatDateTime(backup.modifiedAt)}</td>
      <td>{backup.fileName}</td>
      <td>{backup.label === null ? "Other" : BACKUP_LABELS_TEXT[backup.label]}</td>
      <td className={styles.number}>{formatBytes(backup.sizeBytes)}</td>
      <td className={styles.rowAction}>
        <form id={formId} action={action}>
          <input type="hidden" name="fileName" value={backup.fileName} />
        </form>
        <ConfirmRestoreButton
          label={isPending ? "Restoring…" : "Restore"}
          summary={`This replaces everything in the app with the backup from ${formatDateTime(backup.modifiedAt)}.`}
          formId={formId}
          disabled={isPending}
        />
        <ResultMessage result={result} />
      </td>
    </tr>
  );
}

function autoBackupWording(intervalDays: number, kept: number): string {
  const every = intervalDays === 1 ? "Every day" : `Every ${intervalDays} days`;
  const keeps = kept === 1 ? "Only the newest automatic backup is kept." : `The newest ${kept} automatic backups are kept.`;
  return `${every} while the app is running. ${keeps}`;
}

export function BackupPanel({ backups, backupDir, summary }: { backups: BackupInfo[]; backupDir: string; summary: BackupSummary }) {
  const [result, action, isPending] = useActionState(backupNow, IDLE_RESULT);
  return (
    <section className={styles.card} aria-labelledby="backup-title">
      <h2 id="backup-title">Backups</h2>
      <p className={styles.help}>
        A backup is a complete copy of the database, saved to <code>{backupDir}</code>.
      </p>
      <dl className={styles.facts}>
        <div>
          <dt>Last backup</dt>
          <dd>
            {summary.lastBackupAt === null ? "None yet" : `${formatDateTime(summary.lastBackupAt)} (${formatAge(summary.lastBackupAgeDays).toLowerCase()})`}{" "}
            {summary.isOverdue ? <Badge tone="warn">Overdue</Badge> : null}
          </dd>
        </div>
        <div>
          <dt>Automatic backups</dt>
          <dd>
            {summary.autoBackupIntervalDays === 0 ? (
              <>
                <Badge tone="warn">Off</Badge> Turn them on in Preferences and thresholds.
              </>
            ) : (
              autoBackupWording(summary.autoBackupIntervalDays, summary.autoBackupsKept)
            )}
          </dd>
        </div>
      </dl>
      {summary.folderProblem !== null ? (
        <p className={styles.failure}>
          <strong>Backup folder problem: </strong>
          {summary.folderProblem}
        </p>
      ) : null}
      {summary.autoBackupFailure !== null && summary.autoBackupFailure !== summary.folderProblem ? (
        <p className={styles.failure}>
          <strong>The last automatic backup failed: </strong>
          {summary.autoBackupFailure}
        </p>
      ) : null}
      {summary.isOnSameDisk === true ? (
        <p className={styles.help}>
          <Badge tone="warn">Same disk</Badge> These backups are on the same disk as the database, so one disk failure would lose both. Choose a synced or
          external <strong>Backup folder</strong> in Preferences and thresholds.
        </p>
      ) : null}
      <form action={action}>
        <button type="submit" className={styles.primaryButton} disabled={isPending}>
          {isPending ? "Backing up…" : "Back up now"}
        </button>
      </form>
      <ResultMessage result={result} />
      {backups.length > 0 ? (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <caption className={styles.visuallyHidden}>Backups, newest first</caption>
            <thead>
              <tr>
                <th scope="col">Taken</th>
                <th scope="col">File</th>
                <th scope="col">Kind</th>
                <th scope="col" className={styles.number}>
                  Size
                </th>
                <th scope="col">
                  <span className={styles.visuallyHidden}>Action</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {backups.map((backup) => (
                <BackupRow key={backup.fileName} backup={backup} />
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className={styles.help}>No backups yet.</p>
      )}
    </section>
  );
}

export function ImportPanel({ isEmpty }: { isEmpty: boolean }) {
  const [result, action, isPending] = useActionState(importExportFile, IDLE_RESULT);
  return (
    <section className={styles.card} aria-labelledby="import-title">
      <h2 id="import-title">Import an export</h2>
      <p className={styles.help}>
        Loads a JSON export into an empty database.
        {isEmpty ? " This database is empty, so it's ready." : " This database already holds data, so an import will be refused. To go back to earlier data, restore a backup instead."}
      </p>
      <form action={action} className={styles.fileForm}>
        <label htmlFor="import-file">Export file (.json)</label>
        <input id="import-file" type="file" name="file" accept=".json,application/json" required />
        <button type="submit" className={styles.button} disabled={isPending}>
          {isPending ? "Importing…" : "Import"}
        </button>
      </form>
      <ResultMessage result={result} />
    </section>
  );
}

export function RestoreFilePanel() {
  const [result, action, isPending] = useActionState(restoreUploadedFile, IDLE_RESULT);
  const [hasFile, setHasFile] = useState(false);
  return (
    <section className={styles.card} aria-labelledby="restore-title">
      <h2 id="restore-title">Restore from a backup file</h2>
      <p className={styles.help}>For a backup kept somewhere else, such as on another drive. The file is checked before anything changes.</p>
      <form id="restore-upload" action={action} className={styles.fileForm}>
        <label htmlFor="restore-file">Backup file (.sqlite)</label>
        <input
          id="restore-file"
          type="file"
          name="file"
          accept=".sqlite"
          required
          onChange={(event) => setHasFile((event.target.files?.length ?? 0) > 0)}
        />
        <ConfirmRestoreButton
          label={isPending ? "Restoring…" : "Restore"}
          summary="This replaces everything in the app with the contents of the file you chose."
          formId="restore-upload"
          disabled={isPending || !hasFile}
        />
      </form>
      <ResultMessage result={result} />
    </section>
  );
}
