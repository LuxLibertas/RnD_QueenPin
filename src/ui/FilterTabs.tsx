import Link from "next/link";
import styles from "./FilterTabs.module.css";

export interface FilterTab {
  label: string;
  href: string;
  isCurrent: boolean;
  count?: number;
}

/** Filters and views as links, so they survive a reload and the back button works. */
export function FilterTabs({ label, tabs }: { label: string; tabs: readonly FilterTab[] }) {
  return (
    <nav aria-label={label} className={styles.tabs}>
      {tabs.map((tab) => (
        <Link key={tab.href} href={tab.href} className={styles.tab} aria-current={tab.isCurrent ? "true" : undefined}>
          {tab.label}
          {tab.count === undefined ? null : <span className={styles.count}>{tab.count}</span>}
        </Link>
      ))}
    </nav>
  );
}
