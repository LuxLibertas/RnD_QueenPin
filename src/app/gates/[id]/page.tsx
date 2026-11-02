import { notFound } from "next/navigation";
import { getPageData } from "@/server/queries/page-data";
import { DetailPending } from "@/ui/DetailPending";

export default async function GatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const gate = getPageData().snapshot.gates.find((candidate) => candidate.id === id);
  if (!gate) notFound();
  return <DetailPending title={gate.name} kind="gate" backHref="/milestones-gates" backLabel="milestones and gates" />;
}
