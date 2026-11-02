import { getConnection } from "@/server/db/client";
import { getPortfolioCounts } from "@/server/queries/overview";
import { SectionPlaceholder } from "@/ui/SectionPlaceholder";

export default function PeoplePage() {
  const counts = getPortfolioCounts(getConnection().db);
  return (
    <SectionPlaceholder
      title="People & Resources"
      purpose="Who is working on what, seen by person and by work item, from a single set of allocation records."
      phase={1}
      facts={[
        { label: "People", value: counts.people },
        { label: "Allocations", value: counts.allocations },
      ]}
    />
  );
}
