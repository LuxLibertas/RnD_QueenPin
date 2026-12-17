import Link from "next/link";
import { Badge } from "./Badge";
import styles from "./AutoBackupNotice.module.css";

/** Shown on every page while automatic backups are failing, because nobody may open Settings for weeks. */
export function AutoBackupNotice({ failure }: { failure: string }) {
  return (
    <p className={styles.notice} role="status">
      <span className={styles.label}>
        <Badge tone="warn">Backups</Badge>
      </span>
      The automatic backup didn&apos;t work: {failure} <Link href="/settings#backup-title">Back up from Settings</Link>
    </p>
  );
}
