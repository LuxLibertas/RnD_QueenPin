import { getConnection } from "@/server/db/client";
import { getPortfolioCounts } from "@/server/queries/overview";
import { SectionPlaceholder } from "@/ui/SectionPlaceholder";

export default function DashboardPage() {
  const counts = getPortfolioCounts(getConnection().db);
  return (
    <SectionPlaceholder
      title="Executive Dashboard"
      purpose="What we are working on, whether it is progressing, which decisions are approaching, and what needs your attention."
      phase={1}
      facts={[
        { label: "Objectives", value: counts.objectives },
        { label: "Projects", value: counts.projects },
        { label: "Milestones", value: counts.milestones },
        { label: "Decision gates", value: counts.gates },
        { label: "Gate decisions", value: counts.gateDecisions },
        { label: "People", value: counts.people },
        { label: "Allocations", value: counts.allocations },
        { label: "Risks", value: counts.risks },
      ]}
    />
  );
}
