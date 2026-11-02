import { getConnection } from "@/server/db/client";
import { getPortfolioCounts } from "@/server/queries/overview";
import { SectionPlaceholder } from "@/ui/SectionPlaceholder";

export default function ObjectivesPage() {
  const counts = getPortfolioCounts(getConnection().db);
  return (
    <SectionPlaceholder
      title="Objectives"
      purpose="Outcomes we are pursuing, with their success criteria, hypotheses and version history."
      phase={1}
      facts={[{ label: "Objectives", value: counts.objectives }]}
    />
  );
}
