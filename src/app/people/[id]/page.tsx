import { notFound } from "next/navigation";
import { getPageData } from "@/server/queries/page-data";
import { DetailPending } from "@/ui/DetailPending";

export default async function PersonPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const person = getPageData().snapshot.people.find((candidate) => candidate.id === id);
  if (!person) notFound();
  return <DetailPending title={person.name} kind="person" backHref="/people" backLabel="people" />;
}
