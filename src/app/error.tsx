"use client";

import { PageHeader } from "@/ui/PageHeader";

export default function ErrorPage({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <>
      <PageHeader title="Something went wrong" intro="The app hit a problem it couldn't handle. Your data has not been changed by this page." />
      <p role="alert">
        <code>{error.message}</code>
      </p>
      <button type="button" onClick={reset}>
        Try again
      </button>
    </>
  );
}
