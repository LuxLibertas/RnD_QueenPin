import Link from "next/link";
import { buildAttention } from "@/domain/attention";
import { decisionsNeeded, type DecisionNeeded } from "@/domain/decisions-needed";
import { computeKpis } from "@/domain/kpis";
import { buildPortfolioRows } from "@/domain/portfolio";
import { getPageData } from "@/server/queries/page-data";
import { AttentionPanel } from "@/ui/AttentionPanel";
import { Badge, ToneIcon } from "@/ui/Badge";
import { FilterTabs } from "@/ui/FilterTabs";
import { formatDate, formatPercent } from "@/ui/format";
import { GettingStarted } from "@/ui/GettingStarted";
import { EventMark, WorkTypeMark } from "@/ui/Marks";
import { PageHeader } from "@/ui/PageHeader";
import { PortfolioTable } from "@/ui/PortfolioTable";
import styles from "./dashboard.module.css";

type View = "combined" | "objectives" | "projects";

function parseView(value: string | string[] | undefined): View {
  return value === "objectives" || value === "projects" ? value : "combined";
}

function KpiCard({ href, label, value, note, alert }: { href: string; label: string; value: string; note?: string; alert?: "warn" | "danger" }) {
  return (
    <Link href={href} className={`${styles.kpi} ${alert ? styles[alert] : ""}`}>
      <span className={styles.kpiLabel}>
        {alert ? <ToneIcon tone={alert} size={12} className={styles.kpiIcon} /> : null}
        {label}
      </span>
      <span className={styles.kpiValue}>{value}</span>
      {note ? <span className={styles.kpiNote}>{note}</span> : null}
    </Link>
  );
}

function DecisionRow({ item }: { item: DecisionNeeded }) {
  return (
    <li className={styles.decision}>
      <div className={styles.decisionDate}>
        {item.isOverdue ? <Badge tone="danger">Overdue</Badge> : <Badge tone="neutral">{item.date === null ? "No due date" : "Upcoming"}</Badge>}
        {item.date === null ? null : <div>{formatDate(item.date)}</div>}
      </div>
      <div>
        <div className={styles.decisionTitle}>
          <EventMark kind="gate" />
          <Link href={`/gates/${item.gateId}`}>{item.title}</Link>
          <span className={styles.decisionParent}>in {item.workItemName}</span>
        </div>
        <div className={styles.decisionWhy}>{item.why}</div>
      </div>
    </li>
  );
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const view = parseView((await searchParams).view);
  const { snapshot, settings, today } = getPageData();

  const guide =
    snapshot.people.length === 0 || snapshot.workItems.length === 0 || snapshot.allocations.length === 0 ? (
      <GettingStarted hasPerson={snapshot.people.length > 0} hasObjective={snapshot.workItems.some((item) => item.kind === "objective")} hasAllocation={snapshot.allocations.length > 0} />
    ) : null;

  if (snapshot.workItems.length === 0 && snapshot.people.length === 0) {
    return (
      <>
        <PageHeader title="Executive Dashboard" intro="What we are working on, whether it is progressing, which decisions are approaching, and what needs your attention." />
        {guide}
      </>
    );
  }

  const kpis = computeKpis(snapshot, today, settings);
  const { objectives, projects } = buildPortfolioRows(snapshot, today, settings);
  const decisions = decisionsNeeded(snapshot, today, settings);
  const capacity = { unit: settings.capacityDisplay, standardHoursPerWeek: settings.standardHoursPerWeek };
  const utilisation = kpis.teamUtilisationPercent;
  const isOverCapacity = utilisation !== null && utilisation > 100 + settings.overAllocationTolerancePercent;

  return (
    <>
      <PageHeader title="Executive Dashboard" actions={<Link href="/trends">Trends</Link>} />
      {guide}

      <section aria-label="Key figures" className={styles.kpis}>
        <KpiCard href="/objectives?filter=active" label="Active objectives" value={String(kpis.activeObjectives)} />
        <KpiCard href="/projects?filter=active" label="Active projects" value={String(kpis.activeProjects)} />
        <KpiCard href="/milestones-gates?filter=due-soon" label={`Milestones due in ${settings.milestoneLookaheadDays} days`} value={String(kpis.milestonesDueSoon)} />
        <KpiCard
          href="/milestones-gates?filter=awaiting"
          label="Gates awaiting decision"
          value={String(kpis.gatesAwaitingDecision)}
          note={`Overdue or within ${settings.gateLookaheadDays} days`}
          alert={decisions.some((item) => item.kind === "gate" && item.isOverdue) ? "danger" : undefined}
        />
        <KpiCard
          href="/milestones-gates?filter=overdue"
          label="Overdue milestones"
          value={String(kpis.overdueMilestones)}
          alert={kpis.overdueMilestones > 0 ? "danger" : undefined}
        />
        <KpiCard
          href="/people"
          label="Team utilisation"
          value={formatPercent(utilisation)}
          note={isOverCapacity ? `Over capacity, next ${settings.utilisationWindowDays} days` : `Next ${settings.utilisationWindowDays} days`}
          alert={isOverCapacity ? "warn" : undefined}
        />
      </section>

      <section aria-labelledby="decisions-title" className={styles.section}>
        <h2 id="decisions-title" className={styles.sectionTitle}>
          Decisions needed
        </h2>
        {decisions.length > 0 ? (
          <ol className={styles.decisions}>
            {decisions.map((item) => (
              <DecisionRow key={`${item.kind}-${item.gateId}-${item.title}`} item={item} />
            ))}
          </ol>
        ) : (
          <p className={styles.nothing}>No decisions due in the next {settings.gateLookaheadDays} days.</p>
        )}
      </section>

      <section aria-labelledby="attention-title" className={styles.section}>
        <h2 id="attention-title" className={styles.sectionTitle}>
          Needs attention
        </h2>
        <AttentionPanel attention={buildAttention(snapshot, today, settings)} />
      </section>

      <section aria-labelledby="portfolio-title" className={styles.section}>
        <div className={styles.sectionHeader}>
          <h2 id="portfolio-title" className={styles.sectionTitle}>
            Portfolio
          </h2>
          <FilterTabs
            label="Portfolio view"
            tabs={[
              { label: "Combined", href: "/", isCurrent: view === "combined" },
              { label: "Objectives", href: "/?view=objectives", isCurrent: view === "objectives" },
              { label: "Projects", href: "/?view=projects", isCurrent: view === "projects" },
            ]}
          />
        </div>
        {view !== "projects" ? (
          <>
            <h3 className={styles.groupTitle}>
              <WorkTypeMark kind="objective" /> Objectives
            </h3>
            {objectives.length > 0 ? <PortfolioTable rows={objectives} capacity={capacity} caption="Current objectives" /> : <p className={styles.nothing}>No current objectives.</p>}
          </>
        ) : null}
        {view !== "objectives" ? (
          <>
            <h3 className={styles.groupTitle}>
              <WorkTypeMark kind="project" /> Projects
            </h3>
            {projects.length > 0 ? <PortfolioTable rows={projects} capacity={capacity} caption="Current projects" /> : <p className={styles.nothing}>No current projects.</p>}
          </>
        ) : null}
      </section>
    </>
  );
}
