import { notFound } from "next/navigation";
import { getPageData } from "@/server/queries/page-data";
import { DetailPending } from "@/ui/DetailPending";

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const item = getPageData().snapshot.workItems.find((candidate) => candidate.id === id && candidate.kind === "project");
  if (!item) notFound();
  return <DetailPending title={item.name} kind="project" backHref="/projects" backLabel="projects" />;
}
