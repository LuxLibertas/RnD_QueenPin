import Link from "next/link";
import { PageHeader } from "./PageHeader";

/** A real route for a record, until its full page is built, so links from the lists never dead-end. */
export function DetailPending({ title, kind, backHref, backLabel }: { title: string; kind: string; backHref: string; backLabel: string }) {
  return (
    <>
      <PageHeader title={title} intro={`The full ${kind} page arrives in the next part of Phase 1.`} />
      <Link href={backHref}>Back to {backLabel}</Link>
    </>
  );
}
