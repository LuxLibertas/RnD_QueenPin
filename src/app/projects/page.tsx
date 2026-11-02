import { NewProjectPanel } from "@/app/_panels/project-panels";
import { buildPortfolioRows } from "@/domain/portfolio";
import { getConnection } from "@/server/db/client";
import { listArchivedWorkItems, listPeopleOptions, listWorkItemRefs } from "@/server/queries/details";
import { getPageData } from "@/server/queries/page-data";
import { PageHeader } from "@/ui/PageHeader";
import { matchesWorkItemFilter, parseWorkItemFilter, WorkItemList } from "@/ui/WorkItemList";

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const filter = parseWorkItemFilter(params.filter);
  const { db } = getConnection();
  const { snapshot, settings, today } = getPageData();
  const { projects } = buildPortfolioRows(snapshot, today, settings, matchesWorkItemFilter(filter));
  return (
    <>
      <PageHeader
        title="Projects"
        intro="Defined development work: scope, dates, deliverables, and how it serves our objectives."
        actions={<NewProjectPanel people={listPeopleOptions(db)} objectives={listWorkItemRefs(db, "objective")} defaultOpen={params.new === "1"} />}
      />
      <WorkItemList
        basePath="/projects"
        noun="projects"
        filter={filter}
        rows={projects}
        archived={filter === "archived" ? listArchivedWorkItems(db, "project") : []}
        capacity={{ unit: settings.capacityDisplay, standardHoursPerWeek: settings.standardHoursPerWeek }}
      />
    </>
  );
}
