import { getConnection } from "@/server/db/client";
import { getPortfolioCounts } from "@/server/queries/overview";
import { SectionPlaceholder } from "@/ui/SectionPlaceholder";

export default function ProjectsPage() {
  const counts = getPortfolioCounts(getConnection().db);
  return (
    <SectionPlaceholder
      title="Projects"
      purpose="Defined development work: scope, dates, deliverables, and how it serves our objectives."
      phase={1}
      facts={[{ label: "Projects", value: counts.projects }]}
    />
  );
}
