import Link from "next/link";
import { notFound } from "next/navigation";
import { mfteInDisplayUnit, capacityUnitLabel } from "@/app/_panels/person-panels";
import { DiscardScenarioPanel, PromoteScenarioPanel, ScenarioMovePanel, ScenarioPeriodPanel } from "@/app/_panels/scenario-panels";
import { formatCalendarDate } from "@/domain/calendar-date";
import { isCurrentWork } from "@/domain/portfolio";
import { planPromotion, scenarioImpact, type FlagChange, type FlagChangeKind, type PersonImpact, type WorkImpact } from "@/domain/scenario";
import type { ClosedWindow } from "@/domain/utilisation";
import { PRIORITIES, STRATEGIC_IMPORTANCE } from "@/domain/vocabulary";
import { getConnection } from "@/server/db/client";
import { getPageData } from "@/server/queries/page-data";
import { getScenario, type ScenarioLine } from "@/server/queries/scenarios";
import { Badge, type Tone } from "@/ui/Badge";
import { workItemHref } from "@/ui/detail/parts";
import { ActionButton } from "@/ui/forms/ActionButton";
import { formatCapacity, formatDateTime, formatPercent } from "@/ui/format";
import { IMPORTANCE_LABELS, PRIORITY_LABELS, SCENARIO_STATUS_LABELS } from "@/ui/labels";
import { WorkTypeMark } from "@/ui/Marks";
import { PageHeader } from "@/ui/PageHeader";
import { removeScenarioRowAction } from "../actions";
import styles from "../scenarios.module.css";

const KIND_BADGES: Readonly<Record<FlagChangeKind, { tone: Tone; label: string }>> = {
  raised: { tone: "warn", label: "New flag" },
  changed: { tone: "info", label: "Changes" },
  cleared: { tone: "ok", label: "Cleared" },
};

function dates(start: string, end: string | null): string {
  return end === null ? `${formatCalendarDate(start)} onwards` : `${formatCalendarDate(start)} to ${formatCalendarDate(end)}`;
}

function subjectHref(subject: FlagChange["subject"]): string | null {
  if (subject.type === "person") return `/people/${subject.id}`;
  if (subject.type === "workItem") return workItemHref(subject);
  return null;
}

function FlagChanges({ changes }: { changes: readonly FlagChange[] }) {
  if (changes.length === 0) return <p className={styles.nothing}>No flags appear or clear over the horizon.</p>;
  return (
    <ul className={styles.flags}>
      {changes.map((change) => {
        const href = subjectHref(change.subject);
        const badge = KIND_BADGES[change.kind];
        return (
          <li key={`${change.key}:${change.kind}:${change.from}`} className={styles.flag}>
            <div>
              <Badge tone={badge.tone}>{badge.label}</Badge> {href ? <Link href={href}>{change.title}</Link> : change.title} <span className={styles.note}>{dates(change.from, change.to)}</span>
            </div>
            {change.scenarioReasons.map((reason) => (
              <div key={reason}>{reason}</div>
            ))}
            {change.planReasons.map((reason) => (
              <div key={reason} className={styles.note}>
                {change.kind === "cleared" ? "Today's plan: " : "Instead of: "}
                {reason}
              </div>
            ))}
          </li>
        );
      })}
    </ul>
  );
}

function PeriodHeadings({ windows }: { windows: readonly ClosedWindow[] }) {
  return (
    <>
      {windows.map((window) => (
        <th key={window.start} scope="col" className={styles.figure}>
          From {formatCalendarDate(window.start)}
        </th>
      ))}
    </>
  );
}

function PeopleTable({ people, windows, caption }: { people: readonly PersonImpact[]; windows: readonly ClosedWindow[]; caption: string }) {
  return (
    <div className={styles.wrap} tabIndex={0} role="region" aria-label={caption}>
      <table className={styles.table}>
        <caption className={styles.visuallyHidden}>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Person</th>
            <PeriodHeadings windows={windows} />
          </tr>
        </thead>
        <tbody>
          {people.map((person) => (
            <tr key={person.id}>
              <th scope="row" className={styles.name}>
                <Link href={`/people/${person.id}`}>{person.name}</Link>
              </th>
              {person.periods.map((period, index) => {
                const isSame = period.plan.allocatedMfte === period.scenario.allocatedMfte;
                return (
                  <td key={windows[index]?.start} className={styles.figure}>
                    {isSame ? formatPercent(period.scenario.utilisationPercent) : <strong>{`${formatPercent(period.plan.utilisationPercent)} to ${formatPercent(period.scenario.utilisationPercent)}`}</strong>} {period.isScenarioOver ? <Badge tone="warn">Over</Badge> : null}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function WorkTable({ work, windows, inUnit, caption }: { work: readonly WorkImpact[]; windows: readonly ClosedWindow[]; inUnit: (mfte: number) => number; caption: string }) {
  return (
    <div className={styles.wrap} tabIndex={0} role="region" aria-label={caption}>
      <table className={styles.table}>
        <caption className={styles.visuallyHidden}>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Work</th>
            <PeriodHeadings windows={windows} />
          </tr>
        </thead>
        <tbody>
          {work.map((item) => (
            <tr key={item.id}>
              <th scope="row" className={styles.name}>
                <WorkTypeMark kind={item.kind} /> <Link href={workItemHref(item)}>{item.name}</Link>
              </th>
              {item.periods.map((period, index) => {
                const isSame = period.plan.allocatedMfte === period.scenario.allocatedMfte;
                const required = period.scenario.requiredMfte === null ? "not set" : inUnit(period.scenario.requiredMfte);
                return (
                  <td key={windows[index]?.start} className={styles.figure}>
                    {isSame ? inUnit(period.scenario.allocatedMfte) : <strong>{`${inUnit(period.plan.allocatedMfte)} to ${inUnit(period.scenario.allocatedMfte)}`}</strong>} of {required} {period.scenario.isUnderResourced ? <Badge tone="warn">Short</Badge> : null}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LineList({ lines, display, notApplicable, past }: { lines: readonly ScenarioLine[]; display: (mfte: number) => string; notApplicable: readonly ScenarioLine[]; past: readonly ScenarioLine[] }) {
  const note = (line: ScenarioLine) => (notApplicable.includes(line) ? "Won't apply: archived or stopped" : past.includes(line) ? "Won't apply: already over" : null);
  return lines.map((line) => (
    <div key={line.id}>
      {line.personName} on {line.workItemName}: {display(line.mfte)}, {dates(line.startDate, line.endDate)} {note(line) ? <span>({note(line)})</span> : null}
    </div>
  ));
}

export default async function ScenarioPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { db } = getConnection();
  const found = getScenario(db, id);
  if (!found) notFound();

  const { snapshot, settings, today } = getPageData();
  const display = (mfte: number) => formatCapacity(mfte, settings.capacityDisplay, settings.standardHoursPerWeek);
  const inUnit = (mfte: number) => Number(mfteInDisplayUnit(mfte, settings).toFixed(1));
  const isOpen = found.status === "open";

  const header = (actions?: React.ReactNode) => <PageHeader title={found.name} intro={found.description || undefined} actions={actions} />;
  const back = <Link href="/people/scenarios">All scenarios</Link>;

  if (!isOpen) {
    return (
      <>
        {header(back)}
        <p className={styles.note}>
          {SCENARIO_STATUS_LABELS[found.status]} on {found.resolvedAt ? formatDateTime(found.resolvedAt) : "an unknown date"}. This is the record of what it proposed; the plan has moved on since, so there&apos;s no comparison to show.
          {found.status === "promoted" ? (
            <>
              {" "}
              The reasons are in the <Link href="/risks-decisions?tab=decisions">decision log</Link>.
            </>
          ) : null}
        </p>
        <div className={styles.record}>
          <LineList lines={found.lines} display={display} notApplicable={[]} past={[]} />
        </div>
      </>
    );
  }

  const peopleOptions = snapshot.people.map((person) => ({ value: person.id, label: person.name }));
  const workOptions = snapshot.workItems.filter(isCurrentWork).map((item) => ({ value: item.id, label: item.name })).sort((a, b) => a.label.localeCompare(b.label));
  const plan = planPromotion(snapshot, found.lines, today);
  const impact = scenarioImpact(snapshot, found.lines, today, settings);
  const changing = plan.steps.filter((step) => step.isChange);
  const changeWords = changing.map((step) => `${step.row.personName} on ${step.row.workItemName}: ${display(step.mfte)}, ${dates(step.startDate, step.endDate)}`);

  const changedPeople = impact.people.filter((person) => person.isChanged);
  const otherPeople = impact.people.filter((person) => !person.isChanged);
  const changedWork = impact.work.filter((item) => item.isChanged);
  const otherWork = impact.work.filter((item) => !item.isChanged);

  return (
    <>
      {header(
        <>
          {back}
          <ScenarioMovePanel scenarioId={found.id} people={peopleOptions} work={workOptions} today={today} settings={settings} />
          <ScenarioPeriodPanel scenarioId={found.id} people={peopleOptions} work={workOptions} today={today} settings={settings} />
          {changeWords.length > 0 ? <PromoteScenarioPanel scenarioId={found.id} people={peopleOptions} changes={changeWords} /> : null}
          <DiscardScenarioPanel scenarioId={found.id} />
        </>,
      )}

      <section aria-labelledby="changes-title" className={styles.section}>
        <h2 id="changes-title" className={styles.sectionTitle}>
          What changes
        </h2>
        {found.lines.length === 0 ? (
          <p className={styles.nothing}>Nothing yet. Add a move to see what it does.</p>
        ) : (
          <div className={styles.wrap} tabIndex={0} role="region" aria-label="What this scenario changes">
            <table className={styles.table}>
              <caption className={styles.visuallyHidden}>Each change this scenario makes to the plan</caption>
              <thead>
                <tr>
                  <th scope="col">Person</th>
                  <th scope="col">Work</th>
                  <th scope="col">Dates</th>
                  <th scope="col">Plan today</th>
                  <th scope="col">This scenario</th>
                  <th scope="col">
                    <span className={styles.visuallyHidden}>Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {found.lines.map((line) => {
                  const step = plan.steps.find((candidate) => candidate.row === line);
                  return (
                    <tr key={line.id}>
                      <th scope="row" className={styles.name}>
                        {line.personName}
                      </th>
                      <td>
                        <WorkTypeMark kind={line.workItemKind} /> {line.workItemName}
                      </td>
                      <td>{dates(line.startDate, line.endDate)}</td>
                      <td>{step ? step.current.map((segment) => display(segment.mfte)).join(", then ") : "Doesn't apply"}</td>
                      <td>
                        {line.mfte === 0 ? "Removed" : display(line.mfte)}
                        {plan.past.includes(line) ? <div className={styles.note}>Already over, so it won&apos;t apply.</div> : null}
                        {plan.notApplicable.includes(line) ? <div className={styles.note}>The person is archived, or the work is archived or stopped, so it won&apos;t apply.</div> : null}
                        {step?.isClipped ? <div className={styles.note}>Began in the past, so it applies from today.</div> : null}
                      </td>
                      <td>
                        <ActionButton label="Remove" ariaLabel={`Remove ${line.personName} on ${line.workItemName} from this scenario`} variant="quiet" action={removeScenarioRowAction} values={{ scenarioId: found.id, rowId: line.id }} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="impact-title" className={styles.section}>
        <h2 id="impact-title" className={styles.sectionTitle}>
          Impact on flags
        </h2>
        <p className={styles.note}>Over the next {settings.planningHorizonMonths} months. This shows load, shortfalls and who depends on whom. It can&apos;t show what happens to delivery dates, because nothing in the app links time spent to when work lands.</p>
        <FlagChanges changes={impact.flagChanges} />
      </section>

      <section aria-labelledby="people-title" className={styles.section}>
        <h2 id="people-title" className={styles.sectionTitle}>
          People: utilisation
        </h2>
        <p className={styles.note}>Averages over each {settings.utilisationWindowDays}-day period. Where two figures appear, the first is today&apos;s plan and the second this scenario.</p>
        {changedPeople.length > 0 ? <PeopleTable people={changedPeople} windows={impact.windows} caption="People this scenario changes" /> : <p className={styles.nothing}>Nobody&apos;s load changes over the horizon.</p>}
        {otherPeople.length > 0 ? (
          <details className={styles.details}>
            <summary>Everyone else ({otherPeople.length})</summary>
            <PeopleTable people={otherPeople} windows={impact.windows} caption="People this scenario leaves unchanged" />
          </details>
        ) : null}
      </section>

      <section aria-labelledby="work-title" className={styles.section}>
        <h2 id="work-title" className={styles.sectionTitle}>
          Work: allocated against required
        </h2>
        <p className={styles.note}>In {capacityUnitLabel(settings.capacityDisplay)}.</p>
        {changedWork.length > 0 ? <WorkTable work={changedWork} windows={impact.windows} inUnit={inUnit} caption="Work this scenario changes" /> : <p className={styles.nothing}>No work changes over the horizon.</p>}
        {otherWork.length > 0 ? (
          <details className={styles.details}>
            <summary>All other work ({otherWork.length})</summary>
            <WorkTable work={otherWork} windows={impact.windows} inUnit={inUnit} caption="Work this scenario leaves unchanged" />
          </details>
        ) : null}
      </section>

      <section aria-labelledby="mix-title" className={styles.section}>
        <h2 id="mix-title" className={styles.sectionTitle}>
          Where capacity goes
        </h2>
        <p className={styles.note}>Allocated capacity by priority and strategic importance, in {capacityUnitLabel(settings.capacityDisplay)}.</p>
        <div className={styles.wrap} tabIndex={0} role="region" aria-label="Capacity by priority and importance">
          <table className={styles.table}>
            <caption className={styles.visuallyHidden}>Allocated capacity by priority and strategic importance, today&apos;s plan against this scenario</caption>
            <thead>
              <tr>
                <th scope="col">Share of work</th>
                <PeriodHeadings windows={impact.windows} />
              </tr>
            </thead>
            <tbody>
              {PRIORITIES.map((priority) => (
                <tr key={priority}>
                  <th scope="row" className={styles.name}>
                    {PRIORITY_LABELS[priority]} priority
                  </th>
                  {impact.mix.map((mix, index) => (
                    <td key={impact.windows[index]?.start} className={styles.figure}>
                      {mix.plan.byPriority[priority] === mix.scenario.byPriority[priority] ? inUnit(mix.scenario.byPriority[priority]) : <strong>{`${inUnit(mix.plan.byPriority[priority])} to ${inUnit(mix.scenario.byPriority[priority])}`}</strong>}
                    </td>
                  ))}
                </tr>
              ))}
              {STRATEGIC_IMPORTANCE.map((importance) => (
                <tr key={importance}>
                  <th scope="row" className={styles.name}>
                    {IMPORTANCE_LABELS[importance]} importance
                  </th>
                  {impact.mix.map((mix, index) => (
                    <td key={impact.windows[index]?.start} className={styles.figure}>
                      {mix.plan.byImportance[importance] === mix.scenario.byImportance[importance] ? inUnit(mix.scenario.byImportance[importance]) : <strong>{`${inUnit(mix.plan.byImportance[importance])} to ${inUnit(mix.scenario.byImportance[importance])}`}</strong>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
