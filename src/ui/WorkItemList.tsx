import { isActiveWork, isCurrentWork, type PortfolioRow, type WorkItemFacts } from "@/domain/portfolio";
import { FilterTabs } from "./FilterTabs";
import { PortfolioTable, type CapacityDisplay } from "./PortfolioTable";
import { EmptyPortfolio } from "./SectionPlaceholder";
import styles from "./WorkItemList.module.css";

export type WorkItemFilter = "current" | "active" | "finished";

export function parseWorkItemFilter(value: string | string[] | undefined): WorkItemFilter {
  return value === "active" || value === "finished" ? value : "current";
}

export function matchesWorkItemFilter(filter: WorkItemFilter): (item: WorkItemFacts) => boolean {
  switch (filter) {
    case "current":
      return isCurrentWork;
    case "active":
      return isActiveWork;
    case "finished":
      return (item) => !isCurrentWork(item);
  }
}

interface WorkItemListProps {
  basePath: string;
  noun: string;
  filter: WorkItemFilter;
  rows: readonly PortfolioRow[];
  capacity: CapacityDisplay;
}

export function WorkItemList({ basePath, noun, filter, rows, capacity }: WorkItemListProps) {
  return (
    <>
      <div className={styles.filters}>
        <FilterTabs
          label={`Filter ${noun}`}
          tabs={[
            { label: "Current", href: basePath, isCurrent: filter === "current" },
            { label: "Active", href: `${basePath}?filter=active`, isCurrent: filter === "active" },
            { label: "Finished", href: `${basePath}?filter=finished`, isCurrent: filter === "finished" },
          ]}
        />
      </div>
      {rows.length > 0 ? (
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
