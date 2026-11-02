import Link from "next/link";
import { PageHeader } from "@/ui/PageHeader";

export default function NotFound() {
  return (
    <>
      <PageHeader title="Page not found" intro="This record or page doesn't exist. Records are archived, never deleted, so a link you've used before may need its archived view." />
      <Link href="/">Back to the dashboard</Link>
    </>
  );
}
