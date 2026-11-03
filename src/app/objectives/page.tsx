import { NewObjectivePanel } from "@/app/_panels/objective-panels";
import { buildPortfolioRows } from "@/domain/portfolio";
import { getConnection } from "@/server/db/client";
import { listArchivedWorkItems, listPeopleOptions } from "@/server/queries/details";
import { getPageData } from "@/server/queries/page-data";
import { ApproachesView } from "@/ui/ApproachesView";
import { FilterTabs } from "@/ui/FilterTabs";
import { PageHeader } from "@/ui/PageHeader";
import { matchesWorkItemFilter, parseWorkItemFilter, WorkItemList, workItemTabs } from "@/ui/WorkItemList";

export default async function ObjectivesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const filter = parseWorkItemFilter(params.filter);
  const { db } = getConnection();
  const { snapshot, settings, today } = getPageData();
  const { objectives } = buildPortfolioRows(snapshot, today, settings, matchesWorkItemFilter(filter));
  const isApproaches = params.view === "approaches";
  const approachesTab = { label: "Approaches and evidence", href: "/objectives?view=approaches", isCurrent: isApproaches };
  return (
    <>
      <PageHeader title="Objectives" intro="Outcomes we are pursuing, whether or not a project serves them yet." actions={<NewObjectivePanel people={listPeopleOptions(db)} defaultOpen={params.new === "1"} />} />
      {isApproaches ? (
        <>
          <FilterTabs label="Filter objectives" tabs={[...workItemTabs("/objectives", null), approachesTab]} />
          <ApproachesView snapshot={snapshot} />
        </>
      ) : (
        <WorkItemList
          basePath="/objectives"
          noun="objectives"
          filter={filter}
          rows={objectives}
          archived={filter === "archived" ? listArchivedWorkItems(db, "objective") : []}
          capacity={{ unit: settings.capacityDisplay, standardHoursPerWeek: settings.standardHoursPerWeek }}
          extraTabs={[approachesTab]}
        />
      )}
    </>
  );
}
