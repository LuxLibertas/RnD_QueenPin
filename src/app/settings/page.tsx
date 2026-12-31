import { getConnection } from "@/server/db/client";
import { getBackupOverview } from "@/server/queries/backups";
import { getDatabaseStatus } from "@/server/queries/overview";
import { getSettings, resolveBackupDir } from "@/server/queries/settings";
import { formRevision, SETTINGS_ID } from "@/server/revision";
import { pluralise } from "@/ui/format";
import { PageHeader } from "@/ui/PageHeader";
import { BackupPanel, ImportPanel, RestoreFilePanel } from "./DataPanel";
import { Preferences } from "./Preferences";
import styles from "./settings.module.css";

export default function SettingsPage() {
  const { sqlite, db, filePath } = getConnection();
  const status = getDatabaseStatus(sqlite, filePath);
  const backupDir = resolveBackupDir(db);
  const settings = getSettings(db);

  return (
    <>
      <PageHeader title="Settings" intro="Your data lives in one file on this computer. Nothing leaves it unless you export it, or connect an AI through the optional extension." />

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
        {status.schemaDifferences.length > 0 ? (
          <p className={styles.failure}>
            <strong>This database&apos;s structure has been changed.</strong> The rules that protect your history may not all work: {status.schemaDifferences.join(", ")}. To rebuild it, download a full export and import it into an empty database, or restore a backup from before the change.
          </p>
        ) : null}
        {/* A plain link, because this is a file download rather than a page in the app. */}
        <a className={styles.linkButton} href="/api/data/export" download>
          Download a full export (JSON)
        </a>
      </section>

      <BackupPanel {...getBackupOverview({ backupDir, dbPath: filePath, isDatabaseEmpty: status.isEmpty, settings, now: new Date() })} backupDir={backupDir} />
      <ImportPanel isEmpty={status.isEmpty} />
      <RestoreFilePanel />
      <Preferences settings={settings} revision={formRevision(db, "settings", SETTINGS_ID)} />
    </>
  );
}
