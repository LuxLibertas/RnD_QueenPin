import { getConnection } from "@/server/db/client";
import { getPortfolioCounts } from "@/server/queries/overview";
import { SectionPlaceholder } from "@/ui/SectionPlaceholder";

export default function TimelinePage() {
  const counts = getPortfolioCounts(getConnection().db);
  return (
    <SectionPlaceholder
      title="Portfolio Timeline"
      purpose="Objectives, projects, milestones and gates over time, showing dependencies and decision congestion."
      phase={1}
      facts={[
        { label: "Objectives", value: counts.objectives },
        { label: "Projects", value: counts.projects },
        { label: "Milestones", value: counts.milestones },
        { label: "Decision gates", value: counts.gates },
      ]}
    />
  );
}
