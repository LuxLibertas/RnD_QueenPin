import Link from "next/link";
import { capacityUnitLabel, mfteInDisplayUnit } from "@/app/_panels/person-panels";
import { allocationTimeline } from "@/domain/allocation-timeline";
import type { CalendarDate } from "@/domain/calendar-date";
import { effectiveCapacityOnDay, isOverCapacity } from "@/domain/utilisation";
import { allocationsOnCurrentWork, isCurrentWork } from "@/domain/portfolio";
import { utilisationPercent } from "@/domain/capacity";
import { getPageData } from "@/server/queries/page-data";
import { FilterTabs } from "@/ui/FilterTabs";
import { PageHeader } from "@/ui/PageHeader";
import { AllocationGrid, type GridColumn, type GridRow } from "./AllocationGrid";
import { OverTime } from "./OverTime";

function covers(range: { start: CalendarDate; end: CalendarDate | null }, day: CalendarDate): boolean {
  return range.start <= day && (range.end === null || range.end >= day);
}

export default async function AllocationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const view = params.view === "time" ? "time" : "today";
  const { snapshot, settings, today } = getPageData();
  const inUnit = (mfte: number) => mfteInDisplayUnit(mfte, settings);

  const items = snapshot.workItems.filter(isCurrentWork).sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
  const columns: GridColumn[] = items.map((item) => {
    const required = snapshot.requirements.filter((row) => row.workItemId === item.id && row.skillId === null && covers(row, today)).reduce((total, row) => total + row.mfte, 0);
    const allocated = snapshot.allocations.filter((row) => row.workItemId === item.id && covers(row, today)).reduce((total, row) => total + row.mfte, 0);
    return { id: item.id, name: item.name, kind: item.kind, total: inUnit(allocated), required: required > 0 ? inUnit(required) : null };
  });

  const counted = allocationsOnCurrentWork(snapshot);
  const rows: GridRow[] = snapshot.people.map((person) => {
    const own = counted.filter((row) => row.personId === person.id && covers(row, today));
    const allocated = own.reduce((total, row) => total + row.mfte, 0);
    const effective = effectiveCapacityOnDay(
      person.capacityMfte,
      snapshot.unavailability.filter((row) => row.personId === person.id),
      today,
    );
    const utilisation = utilisationPercent(allocated, effective);
    return {
      id: person.id,
      name: person.name,
      utilisation,
      isOver: isOverCapacity({ allocatedMfte: allocated, utilisationPercent: utilisation }, settings.overAllocationTolerancePercent),
      cells: Object.fromEntries(items.map((item) => [item.id, inUnit(own.filter((row) => row.workItemId === item.id).reduce((total, row) => total + row.mfte, 0))])),
    };
  });

  return (
    <>
      <PageHeader
        title="Allocations"
        intro={
          view === "today"
            ? `Who spends how much time on what, in ${capacityUnitLabel(settings.capacityDisplay)}. A change applies from today and saves when you leave the box. Earlier values stay on record.`
            : `The plan for the next ${settings.planningHorizonMonths} months, in ${capacityUnitLabel(settings.capacityDisplay)}, averaged over each month's weekdays. A person's own row shows their utilisation. Dates before today stay as the plan stood.`
        }
        actions={<Link href="/people">Back to people</Link>}
      />
      {rows.length === 0 || columns.length === 0 ? (
        <p>
          {rows.length === 0 ? (
            <>
              Allocations need a person first. <Link href="/people?new=1">Add your first person</Link>.
            </>
          ) : (
            <>
              Allocations need something to work on. <Link href="/objectives?new=1">Create your first objective</Link>.
            </>
          )}
        </p>
      ) : (
        <>
          <FilterTabs
            label="Allocation view"
            tabs={[
              { label: "Today", href: "/people/allocations", isCurrent: view === "today" },
              { label: "Over time", href: "/people/allocations?view=time", isCurrent: view === "time" },
            ]}
          />
          {view === "today" ? <AllocationGrid rows={rows} columns={columns} /> : <OverTime timeline={allocationTimeline(snapshot, today, settings)} settings={settings} today={today} />}
        </>
      )}
    </>
  );
}
