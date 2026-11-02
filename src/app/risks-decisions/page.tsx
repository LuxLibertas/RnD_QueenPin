import { getConnection } from "@/server/db/client";
import { getPortfolioCounts } from "@/server/queries/overview";
import { SectionPlaceholder } from "@/ui/SectionPlaceholder";

export default function RisksDecisionsPage() {
  const counts = getPortfolioCounts(getConnection().db);
  return (
    <SectionPlaceholder
      title="Risks & Decisions"
      purpose="The risk register, the decision log and the history of why things changed course."
      phase={2}
      facts={[
        { label: "Risks", value: counts.risks },
        { label: "Gate decisions", value: counts.gateDecisions },
      ]}
    />
  );
}
