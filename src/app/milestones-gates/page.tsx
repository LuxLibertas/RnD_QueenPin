import { gateState } from "@/domain/gate-status";
import { gatesAwaitingDecision, milestonesDueSoon, overdueMilestones } from "@/domain/kpis";
import { effectiveDate } from "@/domain/milestone-status";
import { personNameOf, type GateFacts, type MilestoneFacts } from "@/domain/portfolio";
import { getPageData, type PageData } from "@/server/queries/page-data";
import { GateTable, MilestoneTable } from "@/ui/detail/parts";
import { FilterTabs } from "@/ui/FilterTabs";
import { EventMark } from "@/ui/Marks";
import { PageHeader } from "@/ui/PageHeader";
import { EmptyPortfolio } from "@/ui/SectionPlaceholder";
import styles from "./milestones-gates.module.css";

type Filter = "open" | "due-soon" | "overdue" | "awaiting" | "all";

function parseFilter(value: string | string[] | undefined): Filter {
  return value === "due-soon" || value === "overdue" || value === "awaiting" || value === "all" ? value : "open";
}

function selectRows(filter: Filter, { snapshot, settings, today }: PageData): { milestones: MilestoneFacts[]; gates: GateFacts[] } {
  switch (filter) {
    case "due-soon":
      return { milestones: milestonesDueSoon(snapshot, today, settings), gates: [] };
    case "overdue":
      return { milestones: overdueMilestones(snapshot, today), gates: [] };
    case "awaiting":
      return { milestones: [], gates: gatesAwaitingDecision(snapshot, today, settings) };
    case "open":
      return {
        milestones: snapshot.milestones.filter((milestone) => milestone.status !== "completed"),
        gates: snapshot.gates.filter((gate) => gateState(gate, today).isAwaitingDecision),
      };
    case "all":
      return { milestones: [...snapshot.milestones], gates: [...snapshot.gates] };
  }
}

function byDate<T>(rows: T[], dateOf: (row: T) => string | null): T[] {
  return [...rows].sort((a, b) => (dateOf(a) ?? "9999").localeCompare(dateOf(b) ?? "9999"));
}

export default async function MilestonesGatesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const filter = parseFilter((await searchParams).filter);
  const data = getPageData();
  const { snapshot, settings, today } = data;

  const parentOf = (workItemId: string) => snapshot.workItems.find((item) => item.id === workItemId) ?? null;
  const personName = (personId: string | null) => personNameOf(snapshot, personId);

  const header = (
    <PageHeader
      title="Milestones & Gates"
      intro="Baseline, forecast and actual dates are separate, and slippage moves the forecast rather than the baseline. Add new ones from their objective or project."
    />
  );
  if (snapshot.milestones.length === 0 && snapshot.gates.length === 0) {
    return (
      <>
        {header}
        <EmptyPortfolio />
      </>
    );
  }

  const rows = selectRows(filter, data);
  const milestones = byDate(rows.milestones, effectiveDate);
  const gates = byDate(rows.gates, (gate) => gateState(gate, today).dueDate ?? gate.forecastDate ?? gate.baselineDate);

  return (
    <>
      {header}
      <div className={styles.filters}>
        <FilterTabs
          label="Filter milestones and gates"
          tabs={[
            { label: "Open", href: "/milestones-gates", isCurrent: filter === "open" },
            { label: `Due in ${settings.milestoneLookaheadDays} days`, href: "/milestones-gates?filter=due-soon", isCurrent: filter === "due-soon" },
            { label: "Overdue", href: "/milestones-gates?filter=overdue", isCurrent: filter === "overdue" },
            { label: "Awaiting decision", href: "/milestones-gates?filter=awaiting", isCurrent: filter === "awaiting" },
            { label: "All", href: "/milestones-gates?filter=all", isCurrent: filter === "all" },
          ]}
        />
      </div>

      {filter !== "awaiting" ? (
        <section aria-labelledby="milestones-title" className={styles.section}>
          <h2 id="milestones-title" className={styles.title}>
            <EventMark kind="milestone" /> Milestones <span className={styles.count}>{milestones.length}</span>
          </h2>
          {milestones.length > 0 ? (
            <div className={styles.wrap}>
              <MilestoneTable rows={milestones.map((row) => ({ ...row, ownerName: personName(row.ownerId), parent: parentOf(row.workItemId) }))} today={today} showParent />
            </div>
          ) : (
            <p className={styles.nothing}>No milestones match this filter.</p>
          )}
        </section>
      ) : null}

      {filter !== "due-soon" && filter !== "overdue" ? (
        <section aria-labelledby="gates-title" className={styles.section}>
          <h2 id="gates-title" className={styles.title}>
            <EventMark kind="gate" /> Decision gates <span className={styles.count}>{gates.length}</span>
          </h2>
          {gates.length > 0 ? (
            <div className={styles.wrap}>
              <GateTable rows={gates.map((row) => ({ ...row, ownerName: personName(row.decisionOwnerId), parent: parentOf(row.workItemId) }))} today={today} showParent />
            </div>
          ) : (
            <p className={styles.nothing}>No gates match this filter.</p>
          )}
        </section>
      ) : null}
    </>
  );
}
