import { NewObjectivePanel } from "@/app/_panels/objective-panels";
import { buildPortfolioRows } from "@/domain/portfolio";
import { getConnection } from "@/server/db/client";
import { listArchivedWorkItems, listPeopleOptions } from "@/server/queries/details";
import { getPageData } from "@/server/queries/page-data";
import { PageHeader } from "@/ui/PageHeader";
import { matchesWorkItemFilter, parseWorkItemFilter, WorkItemList } from "@/ui/WorkItemList";

export default async function ObjectivesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const filter = parseWorkItemFilter(params.filter);
  const { db } = getConnection();
  const { snapshot, settings, today } = getPageData();
  const { objectives } = buildPortfolioRows(snapshot, today, settings, matchesWorkItemFilter(filter));
  return (
    <>
      <PageHeader title="Objectives" intro="Outcomes we are pursuing, whether or not a project serves them yet." actions={<NewObjectivePanel people={listPeopleOptions(db)} defaultOpen={params.new === "1"} />} />
      <WorkItemList
        basePath="/objectives"
        noun="objectives"
        filter={filter}
        rows={objectives}
        archived={filter === "archived" ? listArchivedWorkItems(db, "objective") : []}
        capacity={{ unit: settings.capacityDisplay, standardHoursPerWeek: settings.standardHoursPerWeek }}
      />
    </>
  );
}
