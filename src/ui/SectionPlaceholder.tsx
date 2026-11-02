import Link from "next/link";
import styles from "./SectionPlaceholder.module.css";

export function EmptyPortfolio() {
  return (
    <div className={styles.empty}>
      <h2>Nothing here yet</h2>
      <p>
        You can explore with demo data by running <code>npm run seed</code>, or bring your own with an export on the{" "}
        <Link href="/settings">Settings</Link> page.
      </p>
    </div>
  );
}
