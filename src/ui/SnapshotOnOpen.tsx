"use client";

import { useEffect } from "react";
import { takeSnapshotIfDueAction } from "@/app/trends/actions";

/**
 * Takes the periodic snapshot when the app is opened. Only rendered when one is due, so it runs about once a week. An
 * action rather than a write during rendering, which a prefetch could trigger, and rather than a timer, which would
 * hold a second connection open across a restore (ADR 0007).
 */
export function SnapshotOnOpen() {
  useEffect(() => {
    takeSnapshotIfDueAction().catch((error: unknown) => {
      console.error("The periodic snapshot failed", error);
    });
  }, []);
  return null;
}
