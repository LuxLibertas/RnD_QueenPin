import Link from "next/link";
import { gateState } from "@/domain/gate-status";
import { gatesAwaitingDecision, milestonesDueSoon, overdueMilestones } from "@/domain/kpis";
import { daysLate, effectiveDate, isOverdue, varianceDays } from "@/domain/milestone-status";
import type { GateFacts, MilestoneFacts } from "@/domain/portfolio";
import { getPageData, type PageData } from "@/server/queries/page-data";
import { Badge } from "@/ui/Badge";
import { FilterTabs } from "@/ui/FilterTabs";
import { formatDate, pluralise } from "@/ui/format";
import { EventMark } from "@/ui/Marks";
import { PageHeader } from "@/ui/PageHeader";
import { MilestoneStatusBadge, OutcomeBadge } from "@/ui/progress-badges";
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

function varianceText(days: number | null): string {
  if (days === null) return "Uncommitted";
  if (days === 0) return "On baseline";
  return days > 0 ? `${pluralise(days, "day")} later` : `${pluralise(-days, "day")} earlier`;
}

function byDate<T>(rows: T[], dateOf: (row: T) => string | null): T[] {
  return [...rows].sort((a, b) => (dateOf(a) ?? "9999").localeCompare(dateOf(b) ?? "9999"));
}

export default async function MilestonesGatesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const filter = parseFilter((await searchParams).filter);
  const data = getPageData();
  const { snapshot, settings, today } = data;

  const parentName = (workItemId: string) => snapshot.workItems.find((item) => item.id === workItemId);
  const personName = (personId: string | null) => snapshot.people.find((person) => person.id === personId)?.name ?? "No owner";
  const parentLink = (workItemId: string) => {
    const parent = parentName(workItemId);
    if (!parent) return null;
    return <Link href={`/${parent.kind === "objective" ? "objectives" : "projects"}/${parent.id}`}>{parent.name}</Link>;
  };

  const header = <PageHeader title="Milestones & Gates" intro="Baseline, forecast and actual dates are separate, and slippage moves the forecast rather than the baseline." />;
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
              <table className={styles.table}>
                <caption className={styles.visuallyHidden}>Milestones, earliest first</caption>
                <thead>
                  <tr>
                    <th scope="col">Milestone</th>
                    <th scope="col">Belongs to</th>
                    <th scope="col">Owner</th>
                    <th scope="col">Baseline</th>
                    <th scope="col">Forecast</th>
                    <th scope="col">Actual</th>
                    <th scope="col">Variance</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {milestones.map((milestone) => (
                    <tr key={milestone.id}>
                      <th scope="row">
                        <Link href={`/milestones/${milestone.id}`}>{milestone.name}</Link>
                        {milestone.isCritical ? <span className={styles.critical}> Critical</span> : null}
                      </th>
                      <td>{parentLink(milestone.workItemId)}</td>
                      <td>{personName(milestone.ownerId)}</td>
                      <td className={styles.date}>{formatDate(milestone.baselineDate)}</td>
                      <td className={styles.date}>{formatDate(milestone.forecastDate)}</td>
                      <td className={styles.date}>{milestone.actualDate ? formatDate(milestone.actualDate) : "Not yet"}</td>
                      <td className={styles.date}>{varianceText(varianceDays(milestone))}</td>
                      <td>
                        <div className={styles.statusCell}>
                          <MilestoneStatusBadge status={milestone.status} />
                          {isOverdue(milestone, today) ? <Badge tone="danger">Overdue</Badge> : null}
                          {!isOverdue(milestone, today) && daysLate(milestone, today) > 0 ? <Badge tone="warn">{pluralise(daysLate(milestone, today), "day")} late</Badge> : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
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
              <table className={styles.table}>
                <caption className={styles.visuallyHidden}>Decision gates, earliest first</caption>
                <thead>
                  <tr>
                    <th scope="col">Gate</th>
                    <th scope="col">Belongs to</th>
                    <th scope="col">Decision owner</th>
                    <th scope="col">Decision due</th>
                    <th scope="col">State</th>
                  </tr>
                </thead>
                <tbody>
                  {gates.map((gate) => {
                    const state = gateState(gate, today);
                    return (
                      <tr key={gate.id}>
                        <th scope="row">
                          <Link href={`/gates/${gate.id}`}>{gate.name}</Link>
                        </th>
                        <td>{parentLink(gate.workItemId)}</td>
                        <td>{personName(gate.decisionOwnerId)}</td>
                        <td className={styles.date}>{state.isAwaitingDecision ? formatDate(state.dueDate) : "Decided"}</td>
                        <td>
                          <div className={styles.statusCell}>
                            {state.latest ? <OutcomeBadge outcome={state.latest.outcome} /> : null}
                            {state.isOverdue ? <Badge tone="danger">Overdue</Badge> : null}
                            {state.isAwaitingDecision && !state.isOverdue ? <Badge tone="neutral">Awaiting decision</Badge> : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className={styles.nothing}>No gates match this filter.</p>
          )}
        </section>
      ) : null}
    </>
  );
}
