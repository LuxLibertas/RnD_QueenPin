import { getConnection } from "@/server/db/client";
import { getPortfolioCounts } from "@/server/queries/overview";
import { SectionPlaceholder } from "@/ui/SectionPlaceholder";

export default function MilestonesGatesPage() {
  const counts = getPortfolioCounts(getConnection().db);
  return (
    <SectionPlaceholder
      title="Milestones & Gates"
      purpose="Deliverables and evidence-based decision points, with baseline, forecast and actual dates kept apart."
      phase={1}
      facts={[
        { label: "Milestones", value: counts.milestones },
        { label: "Decision gates", value: counts.gates },
        { label: "Gate decisions", value: counts.gateDecisions },
      ]}
    />
  );
}
