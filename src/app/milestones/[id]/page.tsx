import { notFound } from "next/navigation";
import { getPageData } from "@/server/queries/page-data";
import { DetailPending } from "@/ui/DetailPending";

export default async function MilestonePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const milestone = getPageData().snapshot.milestones.find((candidate) => candidate.id === id);
  if (!milestone) notFound();
  return <DetailPending title={milestone.name} kind="milestone" backHref="/milestones-gates" backLabel="milestones and gates" />;
}
