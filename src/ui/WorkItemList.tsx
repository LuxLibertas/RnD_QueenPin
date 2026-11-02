import Link from "next/link";
import { isActiveWork, isCurrentWork, type PortfolioRow, type WorkItemFacts } from "@/domain/portfolio";
import { FilterTabs } from "./FilterTabs";
import { formatDateTime } from "./format";
import { PortfolioTable, type CapacityDisplay } from "./PortfolioTable";
import { EmptyPortfolio } from "./SectionPlaceholder";
import styles from "./WorkItemList.module.css";

export type WorkItemFilter = "current" | "active" | "finished" | "archived";

export function parseWorkItemFilter(value: string | string[] | undefined): WorkItemFilter {
  return value === "active" || value === "finished" || value === "archived" ? value : "current";
}

export function matchesWorkItemFilter(filter: WorkItemFilter): (item: WorkItemFacts) => boolean {
  switch (filter) {
    case "current":
      return isCurrentWork;
    case "active":
      return isActiveWork;
    case "finished":
      return (item) => !isCurrentWork(item);
    case "archived":
      // Archived records aren't in the portfolio snapshot; the page lists them separately.
      return () => false;
  }
}

interface WorkItemListProps {
  basePath: string;
  noun: string;
  filter: WorkItemFilter;
  rows: readonly PortfolioRow[];
  archived: readonly { id: string; name: string; archivedAt: string }[];
  capacity: CapacityDisplay;
}

export function WorkItemList({ basePath, noun, filter, rows, archived, capacity }: WorkItemListProps) {
  return (
    <>
      <div className={styles.filters}>
        <FilterTabs
          label={`Filter ${noun}`}
          tabs={[
            { label: "Current", href: basePath, isCurrent: filter === "current" },
            { label: "Active", href: `${basePath}?filter=active`, isCurrent: filter === "active" },
            { label: "Finished", href: `${basePath}?filter=finished`, isCurrent: filter === "finished" },
            { label: "Archived", href: `${basePath}?filter=archived`, isCurrent: filter === "archived" },
          ]}
        />
      </div>
      {filter === "archived" ? (
        archived.length > 0 ? (
          <ul className={styles.archived}>
            {archived.map((item) => (
              <li key={item.id}>
                <Link href={`${basePath}/${item.id}`}>{item.name}</Link> <span className={styles.nothing}>Archived {formatDateTime(item.archivedAt)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.nothing}>Nothing archived.</p>
        )
      ) : rows.length > 0 ? (
        <PortfolioTable rows={rows} capacity={capacity} caption={`${filter} ${noun}`} />
      ) : filter === "current" ? (
        <EmptyPortfolio />
      ) : (
        <p className={styles.nothing}>
          No {filter} {noun}.
        </p>
      )}
    </>
  );
}
