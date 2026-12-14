import Link from "next/link";
import { buildAttention } from "@/domain/attention";
import { getPageData } from "@/server/queries/page-data";
import { AttentionPanel } from "@/ui/AttentionPanel";
import { PageHeader } from "@/ui/PageHeader";
import { EmptyPortfolio } from "@/ui/SectionPlaceholder";

// The dashboard's Needs attention tiles, in full: every flag, with every reason it was raised.
export default function AttentionPage() {
  const { snapshot, settings, today } = getPageData();
  const isEmpty = snapshot.workItems.length === 0 && snapshot.people.length === 0;
  return (
    <>
      <PageHeader title="Needs attention" intro="Everything flagged automatically, worst first, with each reason in full. Thresholds are in Settings." actions={<Link href="/">Executive Dashboard</Link>} />
      {isEmpty ? <EmptyPortfolio /> : <AttentionPanel attention={buildAttention(snapshot, today, settings)} />}
    </>
  );
}
