import Link from "next/link";
import { NewEvidencePanel } from "@/app/_panels/evidence-panels";
import { CorrectLogDecisionPanel, NewDecisionPanel, NewRiskPanel } from "@/app/_panels/register-panels";
import { filterDecisions, type DecisionFilter } from "@/domain/decision-log";
import { EVIDENCE_SUPPORT_TYPES, type EvidenceFilter, type EvidenceSupportType } from "@/domain/evidence";
import { parseRiskCell } from "@/domain/risks";
import { CHANGE_ORIGINS, DECISION_CATEGORIES, EVIDENCE_KINDS, type ChangeOrigin, type DecisionCategory, type EvidenceKind } from "@/domain/vocabulary";
import { getConnection } from "@/server/db/client";
import { listPeopleOptions, listWorkItemRefs } from "@/server/queries/details";
import { listEvidence, listEvidenceTargets } from "@/server/queries/evidence";
import { getPageData } from "@/server/queries/page-data";
import { getActivity, getDecisionLog, getRiskRegister } from "@/server/queries/register";
import { AiBadge } from "@/ui/AiBadge";
import { DecisionListItem, workItemHref } from "@/ui/detail/parts";
import { FilterTabs } from "@/ui/FilterTabs";
import { formatDateTime, pluralise } from "@/ui/format";
import { DECISION_CATEGORY_LABELS } from "@/ui/labels";
import { PageHeader } from "@/ui/PageHeader";
import { EvidenceTab } from "./EvidenceTab";
import styles from "./register.module.css";
import { RisksTab } from "./RisksTab";

const ACTIVITY_PAGE = 100;

type Tab = "risks" | "decisions" | "gates" | "evidence" | "activity";

function parseTab(value: unknown): Tab {
  return value === "decisions" || value === "gates" || value === "evidence" || value === "activity" ? value : "risks";
}

/** Nonsense in the URL means no filter, rather than an empty list that looks like missing evidence. */
function parseEvidenceFilter(params: Record<string, string | string[] | undefined>): EvidenceFilter {
  const kind = firstOf(params.kind);
  const supports = firstOf(params.supports);
  const age = firstOf(params.age);
  return {
    query: firstOf(params.q)?.trim() ?? "",
    kind: EVIDENCE_KINDS.includes(kind as EvidenceKind) ? (kind as EvidenceKind) : null,
    supports: EVIDENCE_SUPPORT_TYPES.includes(supports as EvidenceSupportType) ? (supports as EvidenceSupportType) : null,
    age: age === "recent" || age === "older" ? age : null,
    includeArchived: firstOf(params.archived) === "1",
  };
}

function parseOrigin(value: unknown): ChangeOrigin | null {
  return CHANGE_ORIGINS.includes(value as ChangeOrigin) ? (value as ChangeOrigin) : null;
}

function parseFilter(value: unknown): DecisionFilter {
  if (value === "gate") return "gate";
  return DECISION_CATEGORIES.includes(value as DecisionCategory) ? (value as DecisionCategory) : null;
}

function firstOf(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Where a history entry's subject lives, for the types that have a page of their own. */
function entityHref(entityType: string, entityId: string): string | null {
  switch (entityType) {
    case "objective":
      return `/objectives/${entityId}`;
    case "project":
      return `/projects/${entityId}`;
    case "milestone":
      return `/milestones/${entityId}`;
    case "gate":
      return `/gates/${entityId}`;
    case "person":
      return `/people/${entityId}`;
    case "scenario":
      return `/people/scenarios/${entityId}`;
    default:
      return null;
  }
}

export default async function RisksDecisionsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const tab = parseTab(params.tab);
  const { db } = getConnection();
  const { settings, today } = getPageData();

  const risks = getRiskRegister(db);
  const decisions = getDecisionLog(db);
  const gateDecisions = decisions.filter((entry) => entry.kind === "gate");
  const people = listPeopleOptions(db);
  const workItems = listWorkItemRefs(db);

  const query = firstOf(params.q)?.trim() ?? "";
  const filter = parseFilter(firstOf(params.category));
  const matching = filterDecisions(decisions, query, filter);
  const shown = Number.parseInt(firstOf(params.show) ?? "", 10);
  const origin = parseOrigin(firstOf(params.by));
  const activity = getActivity(db, Number.isInteger(shown) && shown > 0 ? shown : ACTIVITY_PAGE, origin);
  const activityHref = (by: ChangeOrigin | null) => `/risks-decisions?tab=activity${by === null ? "" : `&by=${by}`}`;
  const evidence = listEvidence(db);
  const evidenceTargets = listEvidenceTargets(db);

  return (
    <>
      <PageHeader
        title="Risks & Decisions"
        intro="What could go wrong, what we decided and why, what supports it, and what changed."
        actions={tab === "risks" && workItems.length > 0 ? <NewRiskPanel people={people} workItems={workItems} /> : tab === "decisions" ? <NewDecisionPanel people={people} workItems={workItems} today={today} /> : tab === "evidence" && evidenceTargets.length > 0 ? <NewEvidencePanel targets={evidenceTargets} today={today} /> : undefined}
      />
      <FilterTabs
        label="Register view"
        tabs={[
          { label: "Risks", href: "/risks-decisions", isCurrent: tab === "risks", count: risks.filter((risk) => !risk.isArchived && risk.status !== "closed").length },
          { label: "Decisions", href: "/risks-decisions?tab=decisions", isCurrent: tab === "decisions", count: decisions.length },
          { label: "Gate history", href: "/risks-decisions?tab=gates", isCurrent: tab === "gates", count: gateDecisions.length },
          { label: "Evidence", href: "/risks-decisions?tab=evidence", isCurrent: tab === "evidence", count: evidence.filter((item) => !item.isArchived).length },
          { label: "Activity", href: "/risks-decisions?tab=activity", isCurrent: tab === "activity" },
        ]}
      />

      <div className={styles.tabBody}>
        {tab === "risks" ? <RisksTab risks={risks} selected={parseRiskCell(firstOf(params.p), firstOf(params.i))} people={people} today={today} settings={settings} /> : null}

        {tab === "decisions" ? (
          <>
            <form method="get" action="/risks-decisions" className={styles.search}>
              <input type="hidden" name="tab" value="decisions" />
              <label>
                Search
                <input type="search" name="q" defaultValue={query} />
              </label>
              <label>
                Type
                <select name="category" defaultValue={filter ?? ""}>
                  <option value="">All decisions</option>
                  <option value="gate">Gate decisions</option>
                  {DECISION_CATEGORIES.map((value) => (
                    <option key={value} value={value}>
                      {DECISION_CATEGORY_LABELS[value]}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit">Apply</button>
              {query !== "" || filter !== null ? <Link href="/risks-decisions?tab=decisions">Clear</Link> : null}
            </form>
            {decisions.length === 0 ? (
              <p className={styles.nothing}>No decisions recorded yet.</p>
            ) : matching.length === 0 ? (
              <p className={styles.nothing}>No decisions match.</p>
            ) : (
              <>
                <p className={styles.note}>
                  {pluralise(matching.length, "decision")}, newest first. Corrected records stay visible.
                </p>
                <ul className={styles.log}>
                  {matching.map((decision) => (
                    <DecisionListItem
                      key={decision.id}
                      decision={decision}
                      showWorkItem
                      actions={decision.kind === "log" && !decision.isCorrected ? <CorrectLogDecisionPanel decision={decision} people={people} workItems={workItems} today={today} /> : undefined}
                    />
                  ))}
                </ul>
              </>
            )}
          </>
        ) : null}

        {tab === "gates" ? (
          gateDecisions.length === 0 ? (
            <p className={styles.nothing}>No gate decisions recorded yet.</p>
          ) : (
            <>
              <p className={styles.note}>Every gate decision in date order, archived work included.</p>
              <ul className={styles.log}>
                {gateDecisions.map((decision) => (
                  <DecisionListItem key={decision.id} decision={decision} showWorkItem />
                ))}
              </ul>
            </>
          )
        ) : null}

        {tab === "evidence" ? <EvidenceTab evidence={evidence} filter={parseEvidenceFilter(params)} targets={evidenceTargets} today={today} settings={settings} /> : null}

        {tab === "activity" ? (
          <FilterTabs
            label="Changes made by"
            tabs={[
              { label: "All", href: activityHref(null), isCurrent: origin === null },
              { label: "People", href: activityHref("person"), isCurrent: origin === "person" },
              { label: "AI", href: activityHref("ai"), isCurrent: origin === "ai" },
            ]}
          />
        ) : null}
        {tab === "activity" ? (
          activity.entries.length === 0 ? (
            <p className={styles.nothing}>{origin === "ai" ? "No changes made by an AI. They come from the optional MCP extension." : origin === "person" ? "No changes made by people yet." : "Nothing has happened yet."}</p>
          ) : (
            <>
              <p className={styles.note}>The newest {pluralise(activity.entries.length, "change")} of {activity.total}.</p>
              <ul className={styles.log}>
                {activity.entries.map((entry) => {
                  const href = entityHref(entry.entityType, entry.entityId);
                  return (
                    <li key={entry.id} className={styles.logItem}>
                      <div>{href ? <Link href={href}>{entry.summary}</Link> : entry.summary}</div>
                      <div className={styles.note}>
                        {entry.isByAi ? <AiBadge /> : null} {formatDateTime(entry.occurredAt)}
                        {entry.workItem ? (
                          <>
                            {", "}
                            <Link href={workItemHref(entry.workItem)}>{entry.workItem.name}</Link>
                          </>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
              {activity.entries.length < activity.total ? (
                <p className={styles.more}>
                  <Link href={`${activityHref(origin)}&show=${activity.entries.length + ACTIVITY_PAGE}`}>Show {ACTIVITY_PAGE} more</Link>
                </p>
              ) : null}
            </>
          )
        ) : null}
      </div>
    </>
  );
}
