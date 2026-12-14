import Link from "next/link";
import { buildAttention } from "@/domain/attention";
import { decisionRunway, teamLoadRows } from "@/domain/dashboard-summary";
import { decisionsNeeded } from "@/domain/decisions-needed";
import { computeKpis } from "@/domain/kpis";
import { buildPortfolioRows, personLoads } from "@/domain/portfolio";
import { getPageData } from "@/server/queries/page-data";
import { ToneIcon } from "@/ui/Badge";
import { AttentionSummary } from "@/ui/dashboard/AttentionSummary";
import { DecisionRunway } from "@/ui/dashboard/DecisionRunway";
import { PortfolioHealth } from "@/ui/dashboard/PortfolioHealth";
import { TeamLoad } from "@/ui/dashboard/TeamLoad";
import { formatPercent } from "@/ui/format";
import { GettingStarted } from "@/ui/GettingStarted";
import { PageHeader } from "@/ui/PageHeader";
import styles from "./dashboard.module.css";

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

export default function DashboardPage() {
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
  const team = teamLoadRows(snapshot.people, personLoads(snapshot, today, settings), settings.overAllocationTolerancePercent);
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

      <div className={styles.pair}>
        <section aria-labelledby="decisions-title" className={styles.section}>
          <div className={styles.sectionHeader}>
            <h2 id="decisions-title" className={styles.sectionTitle}>
              Decisions needed
            </h2>
            <Link href="/milestones-gates?filter=awaiting" className={styles.sectionLink}>
              All gates
            </Link>
          </div>
          {decisions.length > 0 ? (
            <DecisionRunway runway={decisionRunway(decisions, today, settings.gateLookaheadDays)} />
          ) : (
            <p className={styles.nothing}>
              <ToneIcon tone="ok" size={12} /> No decisions due in the next {settings.gateLookaheadDays} days.
            </p>
          )}
        </section>

        <section aria-labelledby="team-title" className={styles.section}>
          <div className={styles.sectionHeader}>
            <h2 id="team-title" className={styles.sectionTitle}>
              Team load
            </h2>
            <Link href="/people" className={styles.sectionLink}>
              People &amp; Resources
            </Link>
          </div>
          {team.length > 0 ? <TeamLoad rows={team} windowDays={settings.utilisationWindowDays} /> : <p className={styles.nothing}>No people yet.</p>}
        </section>
      </div>

      <section aria-labelledby="attention-title" className={styles.section}>
        <div className={styles.sectionHeader}>
          <h2 id="attention-title" className={styles.sectionTitle}>
            Needs attention
          </h2>
          <Link href="/attention" className={styles.sectionLink}>
            Every flag, with reasons
          </Link>
        </div>
        <AttentionSummary attention={buildAttention(snapshot, today, settings)} />
      </section>

      <section aria-labelledby="portfolio-title" className={styles.section}>
        <h2 id="portfolio-title" className={styles.sectionTitle}>
          Portfolio
        </h2>
        <PortfolioHealth objectives={objectives} projects={projects} />
      </section>
    </>
  );
}
