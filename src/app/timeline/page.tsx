import Link from "next/link";
import { waitingReasons } from "@/domain/attention";
import { daysBetween } from "@/domain/calendar-date";
import { analyseDependencies, describeLinks, knockOnFor } from "@/domain/dependencies";
import { openEvents } from "@/domain/next-event";
import { buildTimelineRows, findHotspots, NO_FILTERS, parseTimelineFilters } from "@/domain/timeline";
import { getConnection } from "@/server/db/client";
import { getPageData } from "@/server/queries/page-data";
import { Badge } from "@/ui/Badge";
import { FilterTabs } from "@/ui/FilterTabs";
import { formatDate, pluralise } from "@/ui/format";
import { EventMark, WorkTypeMark } from "@/ui/Marks";
import { PageHeader } from "@/ui/PageHeader";
import { EmptyPortfolio } from "@/ui/SectionPlaceholder";
import { DependencyMatrix } from "./DependencyMatrix";
import { isLayerView, parseArrangement, parsePeriodSize, parseTimelineView, timelineHref } from "./href";
import { PortfolioLayers } from "./PortfolioLayers";
import { TimelineChart } from "./TimelineChart";
import { TimelineFilterBar } from "./TimelineFilterBar";
import styles from "./page.module.css";

function firstOf(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function TimelinePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const filters = parseTimelineFilters({ owner: firstOf(params.owner), priority: firstOf(params.priority), kind: firstOf(params.kind), status: firstOf(params.status) });
  const view = parseTimelineView(firstOf(params.view));
  const arrange = parseArrangement(firstOf(params.arrange));
  const period = parsePeriodSize(firstOf(params.period));
  const { snapshot, settings, today } = getPageData();
  const rows = buildTimelineRows(snapshot, today, filters);
  const hasAnyWork = buildTimelineRows(snapshot, today, NO_FILTERS).length > 0;
  // Hotspots and the list count only what's showing, and stopped work has no rows to count.
  const showing = new Set(rows.map((row) => row.id));
  const events = openEvents(snapshot.milestones, snapshot.gates, today).filter((event) => showing.has(event.workItemId));
  const hotspots = findHotspots(events, settings.hotspotMinEvents, settings.hotspotWindowDays);
  const parentOf = (workItemId: string) => snapshot.workItems.find((item) => item.id === workItemId);
  const analysis = analyseDependencies(snapshot, today);
  const links = describeLinks(snapshot, analysis);
  const knockOns = rows.flatMap((row) => [
    { key: row.id, name: row.name, reasons: waitingReasons(knockOnFor(analysis, { kind: "workItem", id: row.id })) },
    ...row.markers.filter((marker) => marker.kind === "milestone").map((marker) => ({ key: marker.id, name: marker.name, reasons: waitingReasons(knockOnFor(analysis, { kind: "milestone", id: marker.id })) })),
  ]).filter((item) => item.reasons.length > 0);

  return (
    <>
      <PageHeader title="Portfolio Timeline" intro="Where objectives, projects, milestones and gates fall, who works on them, what they cost, and where decisions pile up." />
      {!hasAnyWork ? (
        <EmptyPortfolio />
      ) : (
        <>
          <div className={styles.views}>
            <FilterTabs
              label="Timeline view"
              tabs={[
                { label: "Gantt", href: timelineHref(filters, "gantt"), isCurrent: view === "gantt" },
                { label: "People", href: timelineHref(filters, "people", arrange, period), isCurrent: view === "people" },
                { label: "Costs", href: timelineHref(filters, "costs", arrange, period), isCurrent: view === "costs" },
                { label: "Combined", href: timelineHref(filters, "combined", arrange, period), isCurrent: view === "combined" },
                { label: "Dependency matrix", href: timelineHref(filters, "matrix", arrange), isCurrent: view === "matrix" },
              ]}
            />
          </div>
          <TimelineFilterBar filters={filters} view={view} period={period} people={snapshot.people.map((person) => ({ id: person.id, name: person.name }))} />
          {rows.length === 0 ? (
            <p className={styles.nothing}>Nothing matches these filters.</p>
          ) : isLayerView(view) ? (
            <PortfolioLayers db={getConnection().db} rows={rows} view={view} filters={filters} periodSize={period} today={today} settings={settings} />
          ) : view === "matrix" ? (
            <DependencyMatrix arrange={arrange} rows={rows} links={links} graph={{ dependencies: snapshot.dependencies, milestones: snapshot.milestones, workItems: snapshot.workItems }} today={today} canEdit />
          ) : (
            <TimelineChart rows={rows} hotspots={hotspots} today={today} links={links} canDrag />
          )}

          {view === "gantt" ? (
          <ul className={styles.legend} aria-label="Legend">
            <li>
              <WorkTypeMark kind="objective" /> Objective (hollow bar)
            </li>
            <li>
              <WorkTypeMark kind="project" /> Project (solid bar)
            </li>
            <li>
              <EventMark kind="gate" /> Gate
            </li>
            <li>
              <EventMark kind="milestone" /> Milestone
            </li>
            <li>Hollow marker: finished</li>
            <li>Heavy outline: overdue</li>
            <li>Thin grey line: baseline, where it differs</li>
            <li>Hatched band: decision congestion</li>
            <li>Line with an arrow: something waits on something else</li>
            <li>Dashed line: a knock-on, where the wait could push the date</li>
          </ul>
          ) : null}

          {knockOns.length > 0 && !isLayerView(view) ? (
            <section aria-labelledby="knock-on-title" className={styles.section}>
              <h2 id="knock-on-title" className={styles.title}>
                Knock-on effects
              </h2>
              <p className={styles.note}>These only warn. Forecasts stay yours to change.</p>
              <ul className={styles.hotspots}>
                {knockOns.map((item) => (
                  <li key={item.key}>
                    <Badge tone="warn">Knock-on</Badge> <strong className={styles.knockOnName}>{item.name}:</strong> {item.reasons.join(". ")}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {hotspots.length > 0 && !isLayerView(view) ? (
            <section aria-labelledby="hotspots-title" className={styles.section}>
              <h2 id="hotspots-title" className={styles.title}>
                Decision congestion
              </h2>
              <ul className={styles.hotspots}>
                {hotspots.map((hotspot) => (
                  <li key={hotspot.start}>
                    <Badge tone="warn">Hotspot</Badge> {pluralise(hotspot.count, "gate or critical milestone", "gates and critical milestones")} fall between {formatDate(hotspot.start)} and{" "}
                    {formatDate(hotspot.end)}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {isLayerView(view) ? null : (
          <section aria-labelledby="upcoming-title" className={styles.section}>
            <h2 id="upcoming-title" className={styles.title}>
              Upcoming milestones and gates
            </h2>
            {events.length > 0 ? (
              <div className={styles.wrap}>
                <table className={styles.table}>
                  <caption className={styles.visuallyHidden}>Everything still to happen, earliest first</caption>
                  <thead>
                    <tr>
                      <th scope="col">Date</th>
                      <th scope="col">What</th>
                      <th scope="col">Belongs to</th>
                      <th scope="col">When</th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.map((event) => {
                      const parent = parentOf(event.workItemId);
                      const distance = daysBetween(today, event.date);
                      return (
                        <tr key={event.id}>
                          <td className={styles.date}>{formatDate(event.date)}</td>
                          <th scope="row">
                            <span className={styles.what}>
                              <EventMark kind={event.kind} />
                              <Link href={event.kind === "gate" ? `/gates/${event.id}` : `/milestones/${event.id}`}>{event.name}</Link>
                              {event.kind === "milestone" && event.isCritical ? <span className={styles.critical}>Critical</span> : null}
                            </span>
                          </th>
                          <td>
                            {parent ? (
                              <span className={styles.parent}>
                                <WorkTypeMark kind={parent.kind} />
                                <Link href={`/${parent.kind === "objective" ? "objectives" : "projects"}/${parent.id}`}>{parent.name}</Link>
                              </span>
                            ) : null}
                          </td>
                          <td>{event.isOverdue ? <Badge tone="danger">{pluralise(-distance, "day")} overdue</Badge> : distance === 0 ? "Today" : `In ${pluralise(distance, "day")}`}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className={styles.nothing}>Nothing scheduled.</p>
            )}
          </section>
          )}
        </>
      )}
    </>
  );
}
