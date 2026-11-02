import { listBackups } from "@/server/data-transfer/backup";
import { getConnection } from "@/server/db/client";
import { getDatabaseStatus } from "@/server/queries/overview";
import { resolveBackupDir } from "@/server/queries/settings";
import { pluralise } from "@/ui/format";
import { PageHeader } from "@/ui/PageHeader";
import { BackupPanel, ImportPanel, RestoreFilePanel } from "./DataPanel";
import styles from "./settings.module.css";

export default function SettingsPage() {
  const { sqlite, db, filePath } = getConnection();
  const status = getDatabaseStatus(sqlite, filePath);
  const backupDir = resolveBackupDir(db);

  return (
    <>
      <PageHeader title="Settings" intro="Your data lives in one file on this computer. Nothing leaves it unless you export it." />

      <section className={styles.card} aria-labelledby="data-title">
        <h2 id="data-title">Your data</h2>
        <dl className={styles.facts}>
          <div>
            <dt>Database file</dt>
            <dd>
              <code>{status.filePath}</code>
            </dd>
          </div>
          <div>
            <dt>Records</dt>
            <dd>{status.isEmpty ? "None yet" : pluralise(status.totalRecords, "record")}</dd>
          </div>
          <div>
            <dt>Schema version</dt>
            <dd>
              <code>{status.schemaVersion ?? "None"}</code>
            </dd>
          </div>
        </dl>
        {/* A plain link, because this is a file download rather than a page in the app. */}
        <a className={styles.linkButton} href="/api/data/export" download>
          Download a full export (JSON)
        </a>
      </section>

      <BackupPanel backups={listBackups(backupDir).slice(0, 10)} backupDir={backupDir} />
      <ImportPanel isEmpty={status.isEmpty} />
      <RestoreFilePanel />

      <p className={styles.help}>Capacity units, thresholds and the colour legend will appear here alongside the screens that use them.</p>
    </>
  );
}
