import { buildPortfolioRows } from "@/domain/portfolio";
import { getPageData } from "@/server/queries/page-data";
import { PageHeader } from "@/ui/PageHeader";
import { matchesWorkItemFilter, parseWorkItemFilter, WorkItemList } from "@/ui/WorkItemList";

export default async function ObjectivesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const filter = parseWorkItemFilter((await searchParams).filter);
  const { snapshot, settings, today } = getPageData();
  const { objectives } = buildPortfolioRows(snapshot, today, settings, matchesWorkItemFilter(filter));
  return (
    <>
      <PageHeader title="Objectives" intro="Outcomes we are pursuing, whether or not a project serves them yet." />
      <WorkItemList
        basePath="/objectives"
        noun="objectives"
        filter={filter}
        rows={objectives}
        capacity={{ unit: settings.capacityDisplay, standardHoursPerWeek: settings.standardHoursPerWeek }}
      />
    </>
  );
}
