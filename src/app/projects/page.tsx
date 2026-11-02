import { buildPortfolioRows } from "@/domain/portfolio";
import { getPageData } from "@/server/queries/page-data";
import { PageHeader } from "@/ui/PageHeader";
import { matchesWorkItemFilter, parseWorkItemFilter, WorkItemList } from "@/ui/WorkItemList";

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const filter = parseWorkItemFilter((await searchParams).filter);
  const { snapshot, settings, today } = getPageData();
  const { projects } = buildPortfolioRows(snapshot, today, settings, matchesWorkItemFilter(filter));
  return (
    <>
      <PageHeader title="Projects" intro="Defined development work: scope, dates, deliverables, and how it serves our objectives." />
      <WorkItemList
        basePath="/projects"
        noun="projects"
        filter={filter}
        rows={projects}
        capacity={{ unit: settings.capacityDisplay, standardHoursPerWeek: settings.standardHoursPerWeek }}
      />
    </>
  );
}
