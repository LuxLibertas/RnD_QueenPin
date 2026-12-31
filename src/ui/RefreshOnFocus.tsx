"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Two events can report one return to the window. */
const ONCE_WITHIN_MS = 1000;

/** Something the refresh could disturb: an open panel, a drag in progress, or a box being typed in. */
function isBusy(): boolean {
  return document.querySelector("dialog[open], [data-dragging]") !== null || document.activeElement?.matches("input, textarea, select") === true;
}

/**
 * Reloads the page's data when the user comes back to it, in case it changed meanwhile: in another tab, or by an AI
 * through the MCP extension. What's typed or opened on the page stays as it is.
 */
export function RefreshOnFocus() {
  const router = useRouter();
  useEffect(() => {
    let last = 0;
    const refresh = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < ONCE_WITHIN_MS || isBusy()) return;
      last = Date.now();
      router.refresh();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router]);
  return null;
}
